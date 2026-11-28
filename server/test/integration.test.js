// End-to-end API tests against a real MongoDB.
// Set MONGO_URI_TEST to a DISPOSABLE database whose name ends in "_test". It is wiped.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import mongoose from 'mongoose';

const uri = process.env.MONGO_URI_TEST || '';
const skip = uri ? false : 'MONGO_URI_TEST is not set';

Object.assign(process.env, {
  NODE_ENV: 'test', JWT_SECRET: 'integration-secret-integration-secret-1234', MONGO_URI: uri,
  CLOUDINARY_CLOUD_NAME: '', BREVO_API_KEY: '', DEMO_MODE: 'false',
});

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)]);
const PASS = 'Passw0rd123';
let api; let User; let Complaint; let runEscalationCheck;
const codes = {};

before(async () => {
  if (skip) return;
  assert.match(new URL(uri.replace('mongodb+srv', 'http').replace('mongodb', 'http')).pathname, /_test$/, 'database name must end in _test');
  const log = console.log;
  console.log = (line, ...rest) => {
    const m = String(line).match(/\[Email:dev\] \w+ code for (\S+): (\d{6})/);
    if (m) codes[m[1]] = m[2]; else log(line, ...rest);
  };
  await mongoose.connect(uri);
  await mongoose.connection.db.dropDatabase();
  ({ default: User } = await import('../src/models/User.js'));
  ({ default: Complaint } = await import('../src/models/Complaint.js'));
  await Promise.all([User.init(), Complaint.init()]);
  ({ runEscalationCheck } = await import('../src/utils/escalationJob.js'));
  api = request((await import('../src/app.js')).createApp());
});

after(async () => {
  if (skip) return;
  await mongoose.connection.db.dropDatabase();
  await mongoose.disconnect();
});

const bearer = (token) => ({ Authorization: `Bearer ${token}` });

const signUp = async (name, extra = {}, file = false) => {
  const email = `${name}@example.com`;
  const fields = { username: name, email, phone: '9876543210', password: PASS, primaryLocality: 'Rohini', ...extra };
  const req = api.post('/api/auth/register');
  for (const [k, v] of Object.entries(fields)) req.field(k, v);
  if (file) req.attach('credential', PNG, 'id.png');
  const created = await req;
  assert.equal(created.status, 201, created.body.message);
  const verified = await api.post('/api/auth/verify-otp').send({ email, otp: codes[email] });
  assert.equal(verified.status, 200, verified.body.message);
  return { email, token: verified.body.token, id: verified.body.user.id };
};

test('full complaint lifecycle with approvals and permissions', { skip }, async () => {
  const citizen = await signUp('asha');
  const other = await signUp('ravi');
  const officer = await signUp('officer', { role: 'authority', authorityDepartment: 'Public Works Department (PWD)', badgeId: 'P1' });
  const ngo = await signUp('helpers', { role: 'volunteer', volunteerType: 'NGO' }, true);
  await User.create({ username: 'root', email: 'root@example.com', phone: '9876543210', password: PASS, role: 'admin', primaryLocality: 'Rohini', approvalStatus: 'approved' });
  const admin = (await api.post('/api/auth/login').send({ email: 'root@example.com', password: PASS })).body.token;

  // Report with a photo; replaying the same offline id does not duplicate it
  const file = () => api.post('/api/complaints').set(bearer(citizen.token))
    .field('title', 'Pothole near school').field('description', 'Deep pothole').field('category', 'Damaged roads and potholes')
    .field('locality', 'Rohini').field('lat', '28.70').field('lng', '77.10').field('clientRequestId', 'offline-1').attach('photo', PNG, 'a.png');
  const first = await file();
  assert.equal(first.status, 201, first.body.message);
  const id = first.body.complaint._id;
  assert.equal(first.body.complaint.routedDepartment, 'Public Works Department (PWD)');
  assert.equal((await file()).body.complaint._id, id);
  assert.equal(await Complaint.countDocuments(), 1);

  // Pending authority cannot act until approved
  const decide = () => api.patch(`/api/complaints/${id}/decision`).set(bearer(officer.token)).send({ decision: 'accepted' });
  assert.equal((await decide()).status, 403);
  assert.equal((await api.patch(`/api/admin/applications/${officer.id}`).set(bearer(citizen.token)).send({ status: 'approved' })).status, 403);
  assert.equal((await api.patch(`/api/admin/applications/${officer.id}`).set(bearer(admin)).send({ status: 'approved' })).status, 200);
  await api.patch(`/api/admin/applications/${ngo.id}`).set(bearer(admin)).send({ status: 'approved' });
  assert.equal((await decide()).status, 200);

  // Support, thread, escalation permissions
  assert.equal((await api.patch(`/api/complaints/${id}/support`).set(bearer(other.token))).body.complaint.supporters.length, 2);
  assert.equal((await api.post(`/api/complaints/${id}/thread`).set(bearer(other.token)).field('message', 'Still there')).status, 200);
  assert.equal((await api.post(`/api/complaints/${id}/thread`).set(bearer(ngo.token)).field('message', 'hi')).status, 403);
  assert.equal((await api.post(`/api/complaints/${id}/escalate`).set(bearer(citizen.token))).status, 400);

  // Timer expiry -> Escalation Box -> higher authority (no recipient configured: no email)
  await Complaint.updateOne({ _id: id }, { escalationDeadline: new Date(Date.now() - 1000) });
  assert.equal((await runEscalationCheck()).escalated, 1);
  await Complaint.updateOne({ _id: id }, { higherAuthorityDeadline: new Date(Date.now() - 1000) });
  assert.equal((await runEscalationCheck()).forwarded, 1);
  assert.equal((await Complaint.findById(id)).emailDelivery, 'not_configured');

  // Resolution needs ownership and proof; only the creator verifies; rejection reopens
  const accept = () => api.post(`/api/complaints/${id}/accept`).set(bearer(ngo.token));
  assert.equal((await accept()).status, 200);
  const resolve = () => api.post(`/api/complaints/${id}/resolution`).set(bearer(ngo.token));
  assert.equal((await resolve().field('notes', 'done')).status, 400);
  assert.equal((await resolve().attach('photo', PNG, 'b.png')).status, 200);
  const verify = (token, body) => api.patch(`/api/complaints/${id}/verify`).set(bearer(token)).send(body);
  assert.equal((await verify(other.token, { accepted: true })).status, 403);
  assert.equal((await verify(citizen.token, { accepted: false, feedback: 'no' })).status, 400);
  assert.equal((await verify(citizen.token, { accepted: false, feedback: 'The problem still exists' })).body.complaint.status, 'reopened');
  assert.equal((await accept()).status, 200); // the rejection released the earlier claim
  assert.equal((await resolve().attach('photo', PNG, 'c.png')).status, 200);
  assert.equal((await api.put(`/api/complaints/${id}/resolution-vote`).set(bearer(other.token)).send({ works: true })).body.complaint.votes.works, 1);
  const closed = await verify(citizen.token, { accepted: true, ratingStars: 5, feedback: 'Great' });
  assert.equal(closed.body.complaint.status, 'verified');
  assert.equal((await verify(citizen.token, { accepted: false, feedback: 'changed my mind now' })).status, 400);

  // Analytics reflect real data only
  assert.deepEqual((await api.get('/api/analytics/leaderboard')).body.leaderboard, [{ locality: 'Rohini', resolvedCount: 1 }]);
  assert.equal((await api.get('/api/analytics/resolvers')).body.resolvers[0].rating, 5);
  assert.equal((await api.get('/api/analytics/partners')).body.partners.length, 1);
  assert.equal((await api.get('/api/analytics/departments')).body.departments[0].resolved, 1);

  // Public view hides ids; credential visible to admin only
  const pub = await api.get(`/api/complaints/${id}`);
  assert.ok(!JSON.stringify(pub.body).includes(citizen.id));
  assert.equal((await api.get(`/api/admin/applications/${ngo.id}/credential`).set(bearer(admin))).status, 200);
  assert.equal((await api.get(`/api/admin/applications/${ngo.id}/credential`).set(bearer(ngo.token))).status, 403);

  // Synced preferences, bookmarks, notification state, service area
  assert.equal((await api.put(`/api/users/me/bookmarks/${id}`).set(bearer(citizen.token)).send({ saved: true })).status, 200);
  await api.post('/api/users/me/notifications/read').set(bearer(citizen.token)).send({ keys: ['k1'] });
  await api.patch('/api/users/me/preferences').set(bearer(citizen.token)).send({ compactCards: false });
  const me = (await api.get('/api/auth/me').set(bearer(citizen.token))).body.user;
  assert.deepEqual([me.bookmarks, me.readNotifications, me.preferences.compactCards], [[id], ['k1'], false]);
  const area = [{ lat: 28.6, lng: 77 }, { lat: 28.8, lng: 77 }, { lat: 28.7, lng: 77.2 }];
  assert.equal((await api.put('/api/users/me/service-area').set(bearer(officer.token)).send({ points: area })).body.user.serviceArea.length, 3);

  // Broadcasts
  const bc = await api.post('/api/broadcasts').set(bearer(officer.token)).send({ locality: 'Rohini', type: 'Alert', title: 'Work', message: 'Road work', pinned: true });
  assert.equal(bc.status, 201);
  assert.equal((await api.get('/api/broadcasts').set(bearer(citizen.token))).body.broadcasts.length, 1);
  assert.equal((await api.delete(`/api/broadcasts/${bc.body.broadcast._id}`).set(bearer(officer.token))).status, 200);

  // Password reset revokes old sessions
  assert.equal((await api.post('/api/auth/forgot-password').send({ email: citizen.email })).status, 200);
  const reset = await api.post('/api/auth/reset-password').send({ email: citizen.email, otp: codes[citizen.email], password: 'Another123' });
  assert.equal(reset.status, 200, reset.body.message);
  assert.equal((await api.get('/api/auth/me').set(bearer(citizen.token))).status, 401);

  // Review window expiry closes automatically
  const second = await api.post('/api/complaints').set(bearer(other.token)).field('title', 'Garbage').field('description', 'Pile')
    .field('category', 'Garbage dumping and poor sanitation').field('locality', 'Rohini');
  await Complaint.updateOne({ _id: second.body.complaint._id }, { status: 'fix_submitted', reviewDeadline: new Date(Date.now() - 1000) });
  assert.equal((await runEscalationCheck()).autoClosed, 1);
});

test('admin login, overview, account management and suspension', { skip }, async () => {
  const member = await signUp('meera');
  const partner = await signUp('crew', { role: 'volunteer', volunteerType: 'NGO' }, true);
  const boss = await User.create({ username: 'boss', email: 'boss@example.com', phone: '9876543210', password: PASS, role: 'admin', primaryLocality: 'Rohini', approvalStatus: 'approved' });
  const adminLogin = (email, password = PASS) => api.post('/api/auth/admin/login').send({ email, password });

  // Only administrators can use the admin sign-in, with one message for every failure
  const wrongRole = await adminLogin(member.email);
  const wrongPass = await adminLogin('boss@example.com', 'Wrong-pass-1');
  assert.equal(wrongRole.status, 401);
  assert.equal(wrongPass.status, 401);
  assert.equal(wrongRole.body.message, wrongPass.body.message);
  assert.equal((await adminLogin({ $ne: null })).status, 400);
  const signedIn = await adminLogin('boss@example.com');
  assert.equal(signedIn.status, 200, signedIn.body.message);
  const admin = bearer(signedIn.body.token);

  // New endpoints are closed to everyone else
  for (const path of ['/api/admin/overview', '/api/admin/accounts']) {
    assert.equal((await api.get(path)).status, 401);
    assert.equal((await api.get(path).set(bearer(member.token))).status, 403);
  }
  assert.equal((await api.patch(`/api/admin/accounts/${member.id}`).set(bearer(partner.token)).send({ suspended: true })).status, 403);

  const overview = (await api.get('/api/admin/overview').set(admin)).body;
  assert.ok(overview.applications.pending >= 1);
  assert.equal(overview.accounts.total, await User.countDocuments());
  assert.ok(overview.recentApplications.some((u) => u._id === partner.id));

  // Search and filters; secrets never leave the server; regex input is treated as text
  const found = (await api.get('/api/admin/accounts?q=meera').set(admin)).body;
  assert.equal(found.total, 1);
  for (const key of ['password', 'tokenVersion', 'credentialRef', 'emailOtpHash']) assert.equal(found.accounts[0][key], undefined);
  assert.equal((await api.get('/api/admin/accounts?q=.*').set(admin)).body.total, 0);
  const volunteers = (await api.get('/api/admin/accounts?role=volunteer').set(admin)).body.accounts;
  assert.ok(volunteers.length && volunteers.every((u) => u.role === 'volunteer'));
  assert.equal((await api.get('/api/admin/accounts?role=root').set(admin)).status, 400);

  // Suspension ends the session and blocks sign-in; restoring reverses it
  const setAccess = (id, suspended) => api.patch(`/api/admin/accounts/${id}`).set(admin).send({ suspended });
  assert.equal((await setAccess(member.id, 'yes')).status, 400);
  assert.equal((await setAccess(String(boss._id), true)).status, 404);
  assert.equal((await setAccess(member.id, true)).body.account.isSuspended, true);
  assert.equal((await api.get('/api/auth/me').set(bearer(member.token))).status, 401);
  const login = () => api.post('/api/auth/login').send({ email: member.email, password: PASS });
  assert.equal((await login()).status, 403);
  assert.equal((await api.get('/api/admin/accounts?state=suspended').set(admin)).body.total, 1);
  assert.equal((await setAccess(member.id, false)).status, 200);
  assert.equal((await login()).status, 200);
  assert.equal((await api.get('/api/auth/me').set(bearer(member.token))).status, 200);

  // A suspended partner disappears from the public list
  await api.patch(`/api/admin/applications/${partner.id}`).set(admin).send({ status: 'approved' });
  const listed = async () => (await api.get('/api/analytics/partners')).body.partners.some((p) => p._id === partner.id);
  assert.equal(await listed(), true);
  await setAccess(partner.id, true);
  assert.equal(await listed(), false);
});
