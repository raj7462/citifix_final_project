// Ownership, timers, history, notifications, locality permissions and statistics.
// Needs MONGO_URI_TEST (a DISPOSABLE database whose name ends in "_test"). It is wiped.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import mongoose from 'mongoose';

const uri = process.env.MONGO_URI_TEST || '';
const skip = uri ? false : 'MONGO_URI_TEST is not set';

Object.assign(process.env, {
  NODE_ENV: 'test', JWT_SECRET: 'lifecycle-secret-lifecycle-secret-1234567', MONGO_URI: uri,
  CLOUDINARY_CLOUD_NAME: '', BREVO_API_KEY: '', DEMO_MODE: 'false', HIGHER_AUTHORITY_SLA_HOURS: '72',
  HIGHER_AUTHORITY_EMAIL: '', HIGHER_AUTHORITY_EMAILS: '', CRON_SECRET: '',
});

const HOUR = 3600000;
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)]);
const PASS = 'Passw0rd123';
let api; let User; let Complaint; let Notification; let job; let signToken;

before(async () => {
  if (skip) return;
  assert.match(new URL(uri.replace('mongodb+srv', 'http').replace('mongodb', 'http')).pathname, /_test$/, 'database name must end in _test');
  await mongoose.connect(uri);
  await mongoose.connection.db.dropDatabase();
  ({ default: User } = await import('../src/models/User.js'));
  ({ default: Complaint } = await import('../src/models/Complaint.js'));
  ({ default: Notification } = await import('../src/models/Notification.js'));
  await Promise.all([User.init(), Complaint.init(), Notification.init()]);
  job = await import('../src/utils/escalationJob.js');
  ({ signToken } = await import('../src/middleware/auth.js'));
  api = request((await import('../src/app.js')).createApp());
});

after(async () => {
  if (skip) return;
  await mongoose.connection.db.dropDatabase();
  await mongoose.disconnect();
});

const account = async (username, extra = {}) => {
  const user = await User.create({
    username, email: `${username}@example.com`, phone: '9876543210', password: PASS,
    primaryLocality: 'Rohini', approvalStatus: 'approved', ...extra,
  });
  const auth = { Authorization: `Bearer ${signToken(user)}` };
  return { id: String(user._id), auth, user };
};

let people;
const setup = async () => {
  if (people) return people;
  const pwd = { role: 'authority', authorityDepartment: 'Public Works Department (PWD)', badgeId: 'x' };
  people = {
    citizen: await account('cit'),
    neighbour: await account('neighbour'),
    officer: await account('officer_a', pwd),
    colleague: await account('officer_b', pwd),
    faraway: await account('officer_far', { ...pwd, primaryLocality: 'Saket' }),
    water: await account('water', { role: 'authority', authorityDepartment: 'Delhi Jal Board', badgeId: 'y' }),
    ngo: await account('ngo_one', { role: 'volunteer', volunteerType: 'NGO', organizationName: 'Clean Lanes' }),
    brand: await account('brand_one', { role: 'volunteer', volunteerType: 'Brand', organizationName: 'FreshCo' }),
    pending: await account('pending_vol', { role: 'volunteer', volunteerType: 'Volunteer', approvalStatus: 'pending' }),
  };
  return people;
};

const file = async (title, extra = {}) => {
  const { citizen } = await setup();
  const req = api.post('/api/complaints').set(citizen.auth);
  const fields = { title, description: 'Details', category: 'Damaged roads and potholes', locality: 'Rohini', ...extra };
  for (const [k, v] of Object.entries(fields)) req.field(k, v);
  const res = await req;
  assert.equal(res.status, 201, res.body.message);
  return res.body.complaint;
};
const accept = (who, id) => api.post(`/api/complaints/${id}/accept`).set(who.auth);
const resolve = (who, id) => api.post(`/api/complaints/${id}/resolution`).set(who.auth).field('notes', 'Fixed').attach('photo', PNG, 'f.png');
const verify = (who, id, body) => api.patch(`/api/complaints/${id}/verify`).set(who.auth).send(body);
const message = (who, id, text) => api.post(`/api/complaints/${id}/thread`).set(who.auth).field('message', text);
const view = async (who, id) => (await api.get(`/api/complaints/${id}`).set(who.auth)).body.complaint;
const alerts = async (who, type) =>
  (await api.get('/api/notifications').set(who.auth)).body.notifications.filter((n) => !type || n.type === type);
const types = (c) => c.history.map((h) => h.type);

test('registration starts a 72-hour timer and does not notify authorities', { skip }, async () => {
  const { officer } = await setup();
  const c = await file('Timer start');
  assert.ok(Math.abs(new Date(c.escalationDeadline) - new Date(c.createdAt) - 72 * HOUR) < 5000);
  assert.deepEqual([c.lifecycle.stage, c.lifecycle.inBox, types(c)], ['open', false, ['registered']]);
  await job.runEscalationCheck();
  await job.runEscalationCheck();
  assert.equal((await alerts(officer)).length, 0);
});

test('only one responder can hold a complaint, even under simultaneous requests', { skip }, async () => {
  const p = await setup();
  const c = await file('Race');
  const results = await Promise.all([p.officer, p.colleague, p.ngo, p.brand].map((who) => accept(who, c._id)));
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409, 409, 409]);
  const stored = await Complaint.findById(c._id);
  assert.equal(stored.audit.filter((a) => a.type === 'accepted').length, 1);
  assert.equal(new Date(stored.escalationDeadline).getTime(), new Date(c.escalationDeadline).getTime(), 'acceptance must not move Timer 1');
  const shown = await view(p.citizen, c._id);
  assert.ok(shown.owner.name && shown.owner.role);
  assert.equal(shown.lifecycle.stage, 'in_progress');
});

test('volunteers can accept in the first 72 hours; only the owner submits', { skip }, async () => {
  const p = await setup();
  const c = await file('Volunteer claim');
  assert.equal((await resolve(p.officer, c._id)).status, 403, 'must accept first');
  assert.equal((await accept(p.pending, c._id)).status, 403);
  assert.equal((await accept(p.citizen, c._id)).status, 403);
  const taken = await accept(p.ngo, c._id);
  assert.equal(taken.status, 200, taken.body.message);
  assert.deepEqual([taken.body.complaint.owner.name, taken.body.complaint.owner.kind], ['Clean Lanes', 'NGO']);
  assert.ok(taken.body.complaint.lifecycle.tags.includes('volunteer_accepted'));
  assert.equal((await accept(p.ngo, c._id)).status, 200, 'repeat accept is harmless');
  assert.equal((await resolve(p.officer, c._id)).status, 403);
  assert.equal((await resolve(p.brand, c._id)).status, 403);
  assert.equal((await api.patch(`/api/complaints/${c._id}/decision`).set(p.officer.auth).send({ decision: 'rejected' })).status, 403);
  const done = await resolve(p.ngo, c._id);
  assert.equal(done.status, 200, done.body.message);
  assert.equal(done.body.complaint.lifecycle.stage, 'resolved');
  assert.ok(Math.abs(new Date(done.body.complaint.reviewDeadline) - Date.now() - 24 * HOUR) < 5000);
  assert.equal((await resolve(p.ngo, c._id)).status, 400, 'no overwrite');
});

test('authority permissions follow department and assigned area', { skip }, async () => {
  const p = await setup();
  const c = await file('Area check');
  assert.equal((await accept(p.faraway, c._id)).status, 403);
  assert.equal((await accept(p.water, c._id)).status, 403);
  assert.equal((await message(p.faraway, c._id, 'hello')).status, 403);
  const area = (await api.get('/api/complaints?area=true&limit=200').set(p.faraway.auth)).body;
  assert.equal(area.total, 0);
  assert.equal((await api.get('/api/analytics/dashboard').set(p.faraway.auth)).body.stats.counts.total, 0);
  assert.equal((await api.get('/api/analytics/dashboard?locality=Rohini').set(p.faraway.auth)).status, 403);
});

test('rejection goes straight to the Escalation Box; acceptance closes', { skip }, async () => {
  const p = await setup();
  const c = await file('Reject path');
  await accept(p.officer, c._id);
  await resolve(p.officer, c._id);
  const rejected = await verify(p.citizen, c._id, { accepted: false, feedback: 'Still broken in the same place' });
  assert.equal(rejected.status, 200, rejected.body.message);
  const r = rejected.body.complaint;
  assert.deepEqual([r.lifecycle.stage, r.lifecycle.inBox, r.owner, r.resolutions[0].outcome], ['rejected', true, null, 'rejected']);
  assert.ok(Math.abs(new Date(r.higherAuthorityDeadline) - Date.now() - 72 * HOUR) < 5000);
  for (const type of ['registered', 'accepted', 'resolution_submitted', 'resolution_rejected', 'escalated']) assert.ok(types(r).includes(type), type);
  assert.equal((await alerts(p.officer, 'resolution_rejected')).length, 1);
  assert.equal((await alerts(p.faraway, 'resolution_rejected')).length, 0);
  assert.equal((await alerts(p.water, 'resolution_rejected')).length, 0);
  // Still "Rejected" while a new responder works on it.
  const again = await accept(p.brand, c._id);
  assert.equal(again.body.complaint.lifecycle.stage, 'rejected');
  await resolve(p.brand, c._id);
  const closed = await verify(p.citizen, c._id, { accepted: true, ratingStars: 4 });
  assert.equal(closed.body.complaint.lifecycle.stage, 'fully_resolved');
  assert.deepEqual(closed.body.complaint.resolutions.map((x) => x.outcome), ['rejected', 'accepted']);
  assert.ok(types(closed.body.complaint).includes('resolution_accepted'));
});

test('simultaneous accept and reject of one resolution: only one wins', { skip }, async () => {
  const p = await setup();
  const c = await file('Double verify');
  await accept(p.officer, c._id);
  await resolve(p.officer, c._id);
  const results = await Promise.all([
    verify(p.citizen, c._id, { accepted: true }),
    verify(p.citizen, c._id, { accepted: false, feedback: 'Not fixed at all, sorry' }),
  ]);
  assert.equal(results.filter((r) => r.status === 200).length, 1);
});

test('timers escalate then forward exactly once, with no early forwarding', { skip }, async () => {
  const p = await setup();
  await job.runEscalationCheck();
  const c = await file('Timer chain');
  await accept(p.officer, c._id);
  assert.equal((await job.runEscalationCheck()).escalated, 0);
  await Complaint.updateOne({ _id: c._id }, { $set: { escalationDeadline: new Date(Date.now() - 1000) } });
  const [a, b] = await Promise.all([job.runEscalationCheck(), job.runEscalationCheck()]);
  assert.equal(a.escalated, 1);
  assert.deepEqual(a, b);
  let now = await view(p.citizen, c._id);
  assert.deepEqual([now.lifecycle.inBox, now.owner, now.lifecycle.tags], [true, null, ['pending']]);
  assert.ok(Math.abs(new Date(now.higherAuthorityDeadline) - Date.now() - 72 * HOUR) < 5000);
  assert.equal((await job.runEscalationCheck()).forwarded, 0);

  await Complaint.updateOne({ _id: c._id }, { $set: { higherAuthorityDeadline: new Date(Date.now() + 60000) } });
  assert.equal((await job.runEscalationCheck()).forwarded, 0, 'not before the deadline');
  await accept(p.ngo, c._id);
  await Complaint.updateOne({ _id: c._id }, { $set: { higherAuthorityDeadline: new Date(Date.now() - 1000) } });
  const claims = await Promise.all([job.forwardToHigherAuthority(c._id), job.forwardToHigherAuthority(c._id)]);
  assert.equal(claims.filter(Boolean).length, 1);
  await job.runEscalationCheck();
  now = await view(p.citizen, c._id);
  assert.equal(now.lifecycle.stage, 'urgent_higher');
  assert.equal(now.owner.name, 'Clean Lanes', 'forwarding keeps the current owner');
  assert.equal(types(now).filter((t) => t === 'forwarded').length, 1);
  assert.equal(types(now).filter((t) => t === 'escalated').length, 1);
});

test('a late submission is refused even before the scheduler runs', { skip }, async () => {
  const p = await setup();
  const c = await file('Late');
  await accept(p.officer, c._id);
  await Complaint.updateOne({ _id: c._id }, { $set: { escalationDeadline: new Date(Date.now() - 1000) } });
  assert.equal((await resolve(p.officer, c._id)).status, 403);
  assert.equal((await view(p.citizen, c._id)).lifecycle.inBox, true);
});

test('review window expiry closes automatically and records it', { skip }, async () => {
  const p = await setup();
  const c = await file('Auto close');
  await accept(p.officer, c._id);
  await resolve(p.officer, c._id);
  await Complaint.updateOne({ _id: c._id }, { $set: { reviewDeadline: new Date(Date.now() - 1000) } });
  await job.runEscalationCheck();
  const done = await view(p.citizen, c._id);
  assert.deepEqual([done.lifecycle.stage, done.autoClosed, done.resolutions[0].outcome], ['fully_resolved', true, 'auto_closed']);
});

test('warnings at 10, 8, 4 and 2 hours, once each, to the responsible authority', { skip }, async () => {
  const p = await setup();
  await Notification.deleteMany({});
  await Complaint.updateMany({}, { $set: { status: 'verified' } });
  for (const [field, type, extra] of [
    ['escalationDeadline', 'desk_warning', {}],
    ['higherAuthorityDeadline', 'box_warning', { isEscalated: true }],
  ]) {
    const c = await file(`Warn ${type}`);
    const base = Date.now();
    const at = async (hoursLeft) => {
      await Complaint.updateOne({ _id: c._id }, { $set: { ...extra, [field]: new Date(base + hoursLeft * HOUR) } });
      await job.runEscalationCheck();
      await job.runEscalationCheck();
      return (await alerts(p.officer, type)).filter((n) => n.complaint === c._id).length;
    };
    assert.equal(await at(10.5), 0);
    // Each distinct deadline has its own marks; repeated runs add nothing.
    for (const hours of [9.9, 7.9, 3.9, 1.9]) {
      const before = (await alerts(p.officer, type)).length;
      await at(hours);
      assert.equal((await alerts(p.officer, type)).length, before + 1, `${type} ${hours}`);
    }
    assert.equal((await alerts(p.faraway, type)).length, 0);
    assert.equal((await alerts(p.water, type)).length, 0);
    await Complaint.updateOne({ _id: c._id }, { $set: { status: 'verified' } });
  }
});

test('one deadline produces four warnings as time passes', { skip }, async (t) => {
  const p = await setup();
  await Notification.deleteMany({});
  const c = await file('Clock walk');
  const start = Date.now();
  await Complaint.updateOne({ _id: c._id }, { $set: { escalationDeadline: new Date(start + 11 * HOUR) } });
  t.mock.timers.enable({ apis: ['Date'], now: start });
  const seen = [];
  for (const elapsed of [0.5, 1.5, 2, 3.5, 5, 7.5, 8, 9.5, 10]) {
    t.mock.timers.setTime(start + elapsed * HOUR);
    await job.runEscalationCheck();
    seen.push(await Notification.countDocuments({ user: p.officer.id, complaint: c._id }));
  }
  t.mock.timers.reset();
  assert.deepEqual(seen, [0, 1, 1, 2, 2, 3, 3, 4, 4]);
});

test('thread messages are ordered, attributed and notify the owner once', { skip }, async () => {
  const p = await setup();
  await Notification.deleteMany({});
  const c = await file('Chat');
  await message(p.neighbour, c._id, 'Before anyone accepted');
  assert.equal((await alerts(p.officer, 'thread_message')).length, 0);
  await accept(p.officer, c._id);
  assert.equal((await message(p.ngo, c._id, 'not mine, not escalated')).status, 403);
  await message(p.citizen, c._id, 'Any update?');
  assert.equal((await alerts(p.officer, 'thread_message')).length, 1);
  assert.equal((await alerts(p.colleague, 'thread_message')).length, 0);
  await message(p.officer, c._id, 'Tomorrow');
  assert.equal((await alerts(p.officer, 'thread_message')).length, 1, 'no alert for own message');
  const shown = await view(p.citizen, c._id);
  assert.ok(shown.thread.every((m) => m.authorName && m.authorRole && m.createdAt && m.authorRole !== 'system'));
  assert.deepEqual(shown.thread.slice(-2).map((m) => m.message), ['Any update?', 'Tomorrow']);
});

test('history cannot be edited or removed', { skip }, async () => {
  const c = await file('Immutable');
  const attempts = [
    () => Complaint.updateOne({ _id: c._id }, { $set: { audit: [] } }),
    () => Complaint.updateOne({ _id: c._id }, { $set: { 'audit.0.message': 'changed' } }),
    () => Complaint.updateOne({ _id: c._id }, { $pull: { audit: { type: 'registered' } } }),
    () => Complaint.findOneAndUpdate({ _id: c._id }, { audit: [] }),
    async () => { const doc = await Complaint.findById(c._id); doc.audit.pull(doc.audit[0]._id); return doc.save(); },
  ];
  for (const attempt of attempts) await assert.rejects(async () => attempt(), /append-only/);
  assert.equal((await Complaint.findById(c._id)).audit[0].message.startsWith('Complaint registered'), true);
});

test('records from before this change still display and can be acted on', { skip }, async () => {
  const p = await setup();
  const legacy = await Complaint.create({
    title: 'Legacy', description: 'old', category: 'Damaged roads and potholes', locality: 'Rohini',
    routedDepartment: 'Public Works Department (PWD)', createdBy: p.citizen.id, status: 'accepted',
    escalationDeadline: new Date(Date.now() + 90 * HOUR),
    authorityResponse: { decision: 'accepted', message: 'ok', department: 'Public Works Department (PWD)', respondedByName: 'officer_a', respondedAt: new Date() },
    thread: [
      { authorName: 'Accountability Timer', authorRole: 'system', message: 'Old system note' },
      { author: p.officer.id, authorName: 'officer_a', authorRole: 'authority', message: 'Authority ACCEPTED: ok' },
    ],
  });
  assert.equal(await job.backfillOwners(), 1);
  assert.equal(await job.backfillOwners(), 0);
  const shown = await view(p.citizen, String(legacy._id));
  assert.equal(shown.owner.name, 'officer_a');
  assert.ok(types(shown).includes('registered') && types(shown).includes('system'));
  assert.equal(shown.thread.length, 1);
  await Complaint.updateOne({ _id: legacy._id }, { $set: { status: 'fix_submitted', reviewDeadline: new Date(Date.now() + HOUR), resolvedBy: p.officer.id, resolvedByType: 'authority', resolvedByName: 'PWD' } });
  const closed = await verify(p.citizen, String(legacy._id), { accepted: true });
  await Complaint.collection.updateOne({ _id: legacy._id }, { $unset: { audit: 1, owner: 1, resolutions: 1 }, $set: { status: 'reported' } });
  const posted = await message(p.neighbour, String(legacy._id), 'Posting on a record without the new fields');
  assert.equal(posted.status, 200, posted.body.message);
  assert.equal(closed.status, 200, closed.body.message);
  assert.equal(closed.body.complaint.resolutions[0].outcome, 'accepted');
});

test('voting is limited to the citizen dashboard', { skip }, async () => {
  const p = await setup();
  const c = await file('Votes');
  for (const who of [p.officer, p.ngo, p.brand]) {
    assert.equal((await api.patch(`/api/complaints/${c._id}/support`).set(who.auth)).status, 403);
    assert.equal((await api.put(`/api/complaints/${c._id}/resolution-vote`).set(who.auth).send({ works: true })).status, 403);
  }
  assert.equal((await api.patch(`/api/complaints/${c._id}/support`).set(p.neighbour.auth)).status, 200);
});

test('broadcasts stay inside the permitted area and reach that locality', { skip }, async () => {
  const p = await setup();
  const post = (who, locality) => api.post('/api/broadcasts').set(who.auth).send({ locality, type: 'Notice', title: 'Hello', message: 'Message' });
  assert.equal((await post(p.officer, 'Saket')).status, 403);
  assert.equal((await post(p.officer, 'Nowhere typed by hand')).status, 403);
  assert.equal((await post(p.citizen, 'Rohini')).status, 403);
  assert.equal((await post(p.ngo, 'Rohini')).status, 403);
  const ok = await post(p.officer, '  rohini ');
  assert.equal(ok.status, 201, ok.body.message);
  assert.deepEqual([ok.body.broadcast.locality, ok.body.broadcast.postedByName], ['Rohini', 'officer_a']);
  assert.ok(ok.body.broadcast.createdAt);
  assert.equal((await api.get('/api/broadcasts').set(p.citizen.auth)).body.broadcasts.length, 1);
  const other = await account('saket_citizen', { primaryLocality: 'Saket' });
  assert.equal((await api.get('/api/broadcasts').set(other.auth)).body.broadcasts.length, 0);
  assert.equal((await api.put(`/api/broadcasts/${ok.body.broadcast._id}`).set(p.officer.auth).send({ locality: 'Saket', title: 'x', message: 'y' })).status, 403);
  // A demarcated polygon around Dwarka adds it to the permitted list.
  const polygon = [{ lat: 28.57, lng: 77.02 }, { lat: 28.61, lng: 77.02 }, { lat: 28.61, lng: 77.07 }, { lat: 28.57, lng: 77.07 }];
  const saved = await api.put('/api/users/me/service-area').set(p.colleague.auth).send({ points: polygon });
  assert.deepEqual(saved.body.user.permittedLocalities, ['Rohini', 'Dwarka']);
  assert.equal((await post(p.colleague, 'Dwarka')).status, 201);
});

test('statistics are calculated from stored records and partition correctly', { skip }, async () => {
  const p = await setup();
  await Complaint.deleteMany({});
  const make = (t) => file(t);
  await make('open one');
  const progress = await make('progress'); await accept(p.officer, progress._id);
  const review = await make('review'); await accept(p.ngo, review._id); await resolve(p.ngo, review._id);
  const bad = await make('rejected'); await accept(p.officer, bad._id); await resolve(p.officer, bad._id);
  await verify(p.citizen, bad._id, { accepted: false, feedback: 'Still broken, please redo' });
  const urgent = await make('urgent');
  await Complaint.updateOne({ _id: urgent._id }, { $set: { isEscalated: true, higherAuthorityDeadline: new Date(Date.now() - 1) } });
  await job.runEscalationCheck();
  const done = await make('done'); await accept(p.officer, done._id); await resolve(p.officer, done._id);
  await verify(p.citizen, done._id, { accepted: true, ratingStars: 5 });
  await file('elsewhere', { locality: 'Saket' });

  const area = (await api.get('/api/analytics/dashboard').set(p.officer.auth)).body.stats;
  const n = area.counts;
  assert.deepEqual(
    [n.total, n.open, n.inProgress, n.resolved, n.rejected, n.urgentHigher, n.fullyResolved, n.escalated],
    [6, 1, 1, 1, 1, 1, 1, 2]
  );
  assert.equal(n.deskActive + n.deskReview + n.boxPending + n.boxRejected + n.boxReview + n.urgentHigher + n.fullyResolved, n.total);
  assert.equal(area.yourRating, 5);
  const officerRow = area.groups.find((g) => g.kind === 'Authority');
  assert.deepEqual([officerRow.takenUp, officerRow.resolved, officerRow.rejected], [3, 1, 1]);
  const city = (await api.get('/api/analytics/dashboard?locality=All').set(p.citizen.auth)).body.stats;
  assert.equal(city.counts.total, 7);
  const mine = (await api.get('/api/analytics/dashboard').set(p.ngo.auth)).body.stats;
  assert.deepEqual([mine.takenUp, mine.states.review], [1, 1]);
  assert.equal((await api.get('/api/analytics/dashboard')).status, 401);
});

test('sync stamp changes only when data changes', { skip }, async () => {
  const p = await setup();
  await job.runEscalationCheck();
  const stamp = async () => (await api.get('/api/sync').set(p.citizen.auth)).body.version;
  const first = await stamp();
  await job.runEscalationCheck();
  assert.equal(await stamp(), first, 'an idle scheduler run must not trigger reloads');
  await new Promise((r) => setTimeout(r, 5));
  await file('Change');
  assert.notEqual(await stamp(), first);
  assert.equal((await api.get('/api/sync')).status, 401);
  assert.equal((await api.get('/api/notifications')).status, 401);
});
