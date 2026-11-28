import Complaint from '../models/Complaint.js';
import { routeComplaint } from '../utils/routingEngine.js';
import { forwardToHigherAuthority, advanceComplaint } from '../utils/escalationJob.js';
import { actorKind, actorName, auditEntry, describeLifecycle, enterEscalationBox, sameId } from '../utils/lifecycle.js';
import { inArea } from '../utils/area.js';
import { notifyRejection, notifyThreadMessage } from '../utils/notify.js';
import { asyncHandler } from '../middleware/errorHandler.js';
import { env } from '../config/env.js';
import { CATEGORIES, OPEN_STATUSES, REVIEW_WINDOW_MS, RESOLUTION_WINDOW_MS } from '../constants.js';
import { saveFile, removeFile } from '../services/storage.js';
import { formatComplaint } from '../utils/serialize.js';
import { ApiError, str, coordinate, escapeRegex, exactInsensitive } from '../utils/validate.js';

const CREATOR_FIELDS = 'username primaryLocality';
const MAX_THREAD = 500;

const load = async (id) => {
  const complaint = await Complaint.findById(id).populate('createdBy', CREATOR_FIELDS);
  if (!complaint) throw new ApiError(404, 'Complaint not found.');
  return complaint;
};

const send = (res, complaint, viewer, status = 200, extra = {}) =>
  res.status(status).json({ success: true, complaint: formatComplaint(complaint, viewer), ...extra });

const isParticipant = (c, user) =>
  sameId(c.createdBy, user._id) || c.supporters.some((s) => sameId(s, user._id));

/** Authorities act only on their own department's complaints inside their area. */
const assertAuthority = (complaint, user) => {
  if (complaint.routedDepartment !== user.authorityDepartment) {
    throw new ApiError(403, `This complaint is routed to ${complaint.routedDepartment}. Only that department can act on it.`);
  }
  if (!inArea(user, complaint)) {
    throw new ApiError(403, 'This complaint is outside your assigned area.');
  }
};

const ownedBy = (complaint) => `${complaint.owner.name} (${complaint.owner.kind})`;

/** Apply due timers first, then read the up-to-date record. */
const loadCurrent = async (id) => {
  await load(id);
  await advanceComplaint(id);
  return load(id);
};

/** Take single ownership. The database condition lets exactly one concurrent request win. */
const claim = async (id, user, note = '') => {
  const complaint = await loadCurrent(id);
  if (user.role === 'authority') assertAuthority(complaint, user);
  if (!OPEN_STATUSES.includes(complaint.status)) {
    throw new ApiError(409, 'This complaint is awaiting citizen review or already closed.');
  }
  if (sameId(complaint.owner?.user, user._id)) return complaint;
  if (complaint.owner?.user) throw new ApiError(409, `Already accepted by ${ownedBy(complaint)}.`);

  const now = new Date();
  const kind = actorKind(user);
  const owner = {
    user: user._id, name: actorName(user), role: user.role, kind,
    department: user.role === 'authority' ? user.authorityDepartment : '', acceptedAt: now,
  };
  const set = { owner };
  // A citizen-rejected complaint keeps its "Rejected" status until a new resolution arrives.
  if (['reported', 'rejected'].includes(complaint.status)) set.status = 'accepted';
  const push = {
    audit: auditEntry('accepted', `Accepted by ${owner.name} (${user.role === 'authority' ? 'Authority' : `Volunteer · ${kind}`}).`, user, now),
  };
  if (user.role === 'authority') {
    const message = note || `Accepted by ${owner.department}. Field team scheduled for inspection and repair.`;
    set.authorityResponse = { decision: 'accepted', message, department: owner.department, respondedByName: user.username, respondedAt: now };
    if (note) push.thread = { author: user._id, authorName: owner.name, authorRole: 'authority', message: note, createdAt: now };
  }
  const result = await Complaint.updateOne(
    { _id: complaint._id, 'owner.user': null, status: complaint.status, isEscalated: complaint.isEscalated },
    { $set: set, $push: push, $inc: { __v: 1 } }
  );
  const fresh = await load(id);
  if (!result.modifiedCount) {
    throw new ApiError(409, fresh.owner?.user
      ? `Already accepted by ${ownedBy(fresh)}.`
      : 'This complaint changed while you were accepting it. Try again.');
  }
  return fresh;
};

// POST /api/complaints/:id/accept
export const acceptComplaint = asyncHandler(async (req, res) => {
  const note = str(req.body?.message, { name: 'Response', max: 1000 });
  send(res, await claim(req.params.id, req.user, note), req.user);
});

// GET /api/complaints
export const getComplaints = asyncHandler(async (req, res) => {
  const q = (key) => str(req.query[key], { name: key, max: 120 });
  const locality = q('locality');
  const category = q('category');
  const status = q('status');
  const search = q('search');
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(200, Math.max(1, parseInt(req.query.limit, 10) || 100));
  const query = {};
  const and = [];

  const mine = req.user && q('mine') === 'true';
  if (mine) {
    and.push({ $or: [{ 'owner.user': req.user._id }, { 'resolutions.by': req.user._id }, { resolvedBy: req.user._id }] });
  } else if (req.user?.role === 'volunteer') {
    // Volunteers/NGOs/Brands see open and escalated complaints plus ones they filed, joined, held or resolved.
    and.push({
      $or: [
        { isEscalated: true }, { status: { $in: OPEN_STATUSES } }, { 'owner.user': req.user._id }, { 'resolutions.by': req.user._id },
        { 'thread.author': req.user._id }, { resolvedBy: req.user._id }, { createdBy: req.user._id },
      ],
    });
  }
  if (q('escalated') === 'true') query.isEscalated = true;
  if (locality && locality !== 'All') query.locality = exactInsensitive(locality);
  if (category && category !== 'All') query.category = category;
  if (status && status !== 'All') {
    query.status = status === 'pending' ? { $in: ['reported', 'accepted', 'in_progress', 'reopened'] } : status;
  }
  if (search) {
    const rx = new RegExp(escapeRegex(search), 'i');
    and.push({ $or: [{ title: rx }, { description: rx }, { locality: rx }, { routedDepartment: rx }] });
  }
  if (and.length) query.$and = and;
  if (!mine && req.user?.role === 'authority' && q('area') === 'true') {
    const candidates = await Complaint.find(query).select('locality coordinates').lean();
    query._id = { $in: candidates.filter((c) => inArea(req.user, c)).map((c) => c._id) };
  }

  const [complaints, total] = await Promise.all([
    Complaint.find(query)
      .populate('createdBy', CREATOR_FIELDS)
      .sort({ isEscalated: -1, createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit),
    Complaint.countDocuments(query),
  ]);

  res.json({
    success: true,
    count: complaints.length,
    total,
    page,
    pages: Math.max(1, Math.ceil(total / limit)),
    complaints: complaints.map((c) => formatComplaint(c, req.user)),
  });
});

// GET /api/complaints/:id
export const getComplaint = asyncHandler(async (req, res) => {
  send(res, await load(req.params.id), req.user);
});

// GET /api/complaints/similar
export const getSimilarComplaints = asyncHandler(async (req, res) => {
  const locality = str(req.query.locality, { max: 80 });
  const category = str(req.query.category, { max: 120 });
  const text = str(req.query.q, { max: 160 });
  const conditions = [];
  if (locality) conditions.push({ locality: exactInsensitive(locality) });
  if (category) conditions.push({ category });
  const words = text.split(/\s+/).filter((w) => w.length > 2).slice(0, 4).map(escapeRegex);
  if (words.length) conditions.push({ title: new RegExp(words.join('|'), 'i') });
  if (!conditions.length) return res.json({ success: true, similar: [] });

  const [similar, compared] = await Promise.all([
    Complaint.find({ status: { $nin: ['verified', 'rejected'] }, $and: conditions })
      .select('title category locality status supporters createdAt routedDepartment isEscalated forwardedToHigherAuthority higherAuthorityDeadline owner.role owner.user')
      .sort({ createdAt: -1 })
      .limit(5)
      .lean(),
    locality ? Complaint.countDocuments({ locality: exactInsensitive(locality) }) : Complaint.countDocuments(),
  ]);
  res.json({
    success: true,
    compared,
    similar: similar.map(({ supporters, owner, isEscalated, forwardedToHigherAuthority, higherAuthorityDeadline, ...c }) => ({
      ...c,
      supporterCount: supporters?.length || 1,
      lifecycle: describeLifecycle({ ...c, owner, isEscalated, forwardedToHigherAuthority, higherAuthorityDeadline }),
    })),
  });
});

// POST /api/complaints
export const createComplaint = asyncHandler(async (req, res) => {
  const body = req.body || {};
  const title = str(body.title, { name: 'Complaint title', required: true, max: 160 });
  const description = str(body.description, { name: 'Description', required: true, max: 2000 });
  const category = str(body.category, { name: 'Issue category', required: true });
  if (!CATEGORIES.includes(category)) throw new ApiError(400, 'Choose a valid issue category.');
  const locality = str(body.locality, { name: 'Complaint locality', required: true, max: 80 });
  const landmark = str(body.landmark, { name: 'Landmark', max: 200 });
  const tags = str(body.tags, { name: 'Tags', max: 300 })
    .split(',').map((t) => t.trim().slice(0, 40)).filter(Boolean).slice(0, 10);
  const lat = coordinate(body.lat, 90);
  const lng = coordinate(body.lng, 180);
  const clientRequestId = str(body.clientRequestId, { max: 80 }) || undefined;

  if (clientRequestId) {
    const existing = await Complaint.findOne({ createdBy: req.user._id, clientRequestId }).populate('createdBy', CREATOR_FIELDS);
    if (existing) return send(res, existing, req.user, 200, { duplicate: true });
  }

  // Offline reports keep their capture time; future or implausible times are replaced.
  const now = Date.now();
  let capturedAt = new Date(str(body.capturedAt, { max: 40 }) || now);
  if (Number.isNaN(capturedAt.getTime()) || capturedAt.getTime() > now + 300000 || capturedAt.getTime() < now - 30 * 864e5) {
    capturedAt = new Date(now);
  }

  const routing = routeComplaint(category, tags);
  const files = [...(req.files?.photo || []), ...(req.files?.photos || [])].slice(0, 4);
  const saved = [];
  try {
    for (const file of files) saved.push(await saveFile(file, { folder: 'complaints' }));
    const complaint = await Complaint.create({
      title, description, category,
      tags: tags.length ? tags : [routing.shortTag],
      locality, landmark,
      coordinates: { lat, lng },
      capturedAt,
      routedDepartment: routing.department,
      escalationDeadline: new Date(now + RESOLUTION_WINDOW_MS),
      audit: [auditEntry('registered', `Complaint registered in ${locality} and routed to ${routing.department}. 72-hour resolution timer started.`, req.user, new Date(now))],
      beforePhotos: saved.map((f) => ({
        url: f.url, caption: title, uploadedByName: req.user.username, uploadedByRole: 'citizen', uploadedAt: capturedAt,
      })),
      createdBy: req.user._id,
      clientRequestId,
      supporters: [req.user._id],
      thread: [{
        author: req.user._id,
        authorName: req.user.username,
        authorRole: 'citizen',
        message: `Reported issue in ${locality}. Auto-routed to ${routing.department}.`,
        photoUrl: saved[0]?.url || '',
      }],
    });
    await complaint.populate('createdBy', CREATOR_FIELDS);
    send(res, complaint, req.user, 201);
  } catch (err) {
    await Promise.all(saved.map((f) => removeFile(f.ref)));
    if (err.code === 11000 && clientRequestId) {
      const existing = await Complaint.findOne({ createdBy: req.user._id, clientRequestId }).populate('createdBy', CREATOR_FIELDS);
      if (existing) return send(res, existing, req.user, 200, { duplicate: true });
    }
    throw err;
  }
});

// PATCH /api/complaints/:id/support
export const toggleSupport = asyncHandler(async (req, res) => {
  const complaint = await load(req.params.id);
  if (sameId(complaint.createdBy, req.user._id)) {
    throw new ApiError(400, 'You filed this complaint, so you are already counted.');
  }
  const supported = complaint.supporters.some((s) => sameId(s, req.user._id));
  await Complaint.updateOne(
    { _id: complaint._id },
    { ...(supported ? { $pull: { supporters: req.user._id } } : { $addToSet: { supporters: req.user._id } }), $inc: { __v: 1 } }
  );
  send(res, await load(req.params.id), req.user);
});

// POST /api/complaints/:id/thread
export const addToThread = asyncHandler(async (req, res) => {
  const message = str(req.body.message, { name: 'Message', required: true, max: 1000 });
  const complaint = await loadCurrent(req.params.id);
  const { user } = req;
  if (complaint.status === 'verified') throw new ApiError(400, 'This complaint is closed.');
  const holder = sameId(complaint.owner?.user, user._id);
  if (user.role === 'authority' && !holder) assertAuthority(complaint, user);
  if (user.role === 'volunteer' && !holder && !complaint.isEscalated) {
    throw new ApiError(403, 'Volunteers, NGOs, and Brands can post on escalated complaints or ones they have accepted.');
  }
  if (complaint.thread.length >= MAX_THREAD) throw new ApiError(400, 'This thread is full.');

  const saved = req.file ? await saveFile(req.file, { folder: 'threads' }) : null;
  try {
    if (saved && user.role === 'citizen' && complaint.beforePhotos.length < 40) {
      complaint.beforePhotos.push({ url: saved.url, caption: message.slice(0, 200), uploadedByName: user.username, uploadedByRole: 'citizen' });
    }
    if (user.role === 'citizen') complaint.supporters.addToSet(user._id);
    complaint.thread.push({
      author: user._id, authorName: user.role === 'admin' ? user.username : actorName(user),
      authorRole: user.role === 'admin' ? 'system' : user.role,
      message, photoUrl: saved?.url || '',
    });
    await complaint.save();
  } catch (err) {
    if (saved) await removeFile(saved.ref);
    throw err;
  }
  await notifyThreadMessage(complaint, complaint.thread[complaint.thread.length - 1])
    .catch((err) => console.error('[Notify] thread:', err.message));
  send(res, complaint, user);
});

// PATCH /api/complaints/:id/decision
export const authorityDecision = asyncHandler(async (req, res) => {
  const decision = str(req.body.decision);
  if (!['accepted', 'rejected'].includes(decision)) throw new ApiError(400, 'Decision must be accepted or rejected.');
  const note = str(req.body.message, { name: 'Response', max: 1000 });
  if (decision === 'accepted') return send(res, await claim(req.params.id, req.user, note), req.user);

  const complaint = await loadCurrent(req.params.id);
  assertAuthority(complaint, req.user);
  if (!OPEN_STATUSES.includes(complaint.status)) throw new ApiError(400, 'A decision cannot be recorded at this stage.');
  if (complaint.owner?.user && !sameId(complaint.owner.user, req.user._id)) {
    throw new ApiError(403, `Accepted by ${ownedBy(complaint)}. Only the owner can decline it.`);
  }
  const now = new Date();
  const dept = req.user.authorityDepartment;
  const response = note || `Declined by ${dept}. Please verify jurisdiction or attach clearer location details.`;
  const set = {
    owner: null,
    authorityResponse: { decision, message: response, department: dept, respondedByName: req.user.username, respondedAt: now },
  };
  if (complaint.status !== 'reopened') set.status = 'rejected';
  const result = await Complaint.updateOne(
    { _id: complaint._id, status: complaint.status, 'owner.user': complaint.owner?.user || null },
    {
      $set: set,
      $push: {
        audit: auditEntry('declined', `Declined by ${req.user.username} (Authority): ${response}`, req.user, now),
        thread: { author: req.user._id, authorName: req.user.username, authorRole: 'authority', message: response, createdAt: now },
      },
      $inc: { __v: 1 },
    }
  );
  if (!result.modifiedCount) throw new ApiError(409, 'This complaint changed while you were responding. Try again.');
  send(res, await load(req.params.id), req.user);
});

// POST /api/complaints/:id/resolution
export const submitResolution = asyncHandler(async (req, res) => {
  const notes = str(req.body.notes, { name: 'Notes', max: 1000 }) || 'Repair completed. After photo uploaded for citizen verification.';
  const complaint = await loadCurrent(req.params.id);
  const { user } = req;
  if (!OPEN_STATUSES.includes(complaint.status)) {
    throw new ApiError(400, 'A resolution has already been submitted or the complaint is closed.');
  }
  if (!sameId(complaint.owner?.user, user._id)) {
    throw new ApiError(403, complaint.owner?.user
      ? `Only ${ownedBy(complaint)}, who accepted this complaint, can submit its resolution.`
      : 'Accept this complaint before submitting its resolution.');
  }
  if (user.role === 'authority') assertAuthority(complaint, user);
  if (!req.file) throw new ApiError(400, 'Attach an after photo as proof of the fix.');

  const saved = await saveFile(req.file, { folder: 'resolutions' });
  try {
    const now = new Date();
    const name = user.role === 'volunteer' ? `${actorName(user)} (${actorKind(user)})` : user.authorityDepartment;
    // The submission only counts if ownership and the running timer are unchanged.
    const timer = !complaint.isEscalated
      ? { escalationDeadline: { $gt: now } }
      : complaint.forwardedToHigherAuthority ? {} : { higherAuthorityDeadline: { $gt: now } };
    const result = await Complaint.updateOne(
      {
        _id: complaint._id, status: complaint.status, 'owner.user': user._id,
        isEscalated: complaint.isEscalated, forwardedToHigherAuthority: complaint.forwardedToHigherAuthority, ...timer,
      },
      {
        $set: {
          status: 'fix_submitted', reviewDeadline: new Date(now.getTime() + REVIEW_WINDOW_MS),
          resolvedByType: user.role, resolvedByName: name, resolvedBy: user._id, resolutionVotes: [],
        },
        $push: {
          afterPhotos: { url: saved.url, caption: notes.slice(0, 200), uploadedByName: actorName(user), uploadedByRole: user.role, uploadedAt: now },
          resolutions: { by: user._id, name, role: user.role, kind: actorKind(user), notes, photoUrl: saved.url, submittedAt: now },
          thread: { author: user._id, authorName: name, authorRole: user.role, message: `Fix submitted for citizen review: ${notes}`, photoUrl: saved.url, createdAt: now },
          audit: auditEntry('resolution_submitted', `Resolution submitted by ${name}. 24-hour citizen review started.`, user, now),
        },
        $inc: { __v: 1 },
      }
    );
    if (!result.modifiedCount) throw new ApiError(409, 'This complaint changed while you were submitting. Refresh and try again.');
  } catch (err) {
    await removeFile(saved.ref);
    throw err;
  }
  send(res, await load(req.params.id), user);
});

// PATCH /api/complaints/:id/verify
export const verifyResolution = asyncHandler(async (req, res) => {
  const { accepted } = req.body;
  if (typeof accepted !== 'boolean') throw new ApiError(400, 'Choose whether to accept or reject the fix.');
  const feedback = str(req.body.feedback, { name: 'Feedback', max: 500 });
  const stars = req.body.ratingStars === undefined ? null : Number(req.body.ratingStars);
  if (stars !== null && !(Number.isInteger(stars) && stars >= 1 && stars <= 5)) {
    throw new ApiError(400, 'Rating must be from 1 to 5 stars.');
  }
  const complaint = await loadCurrent(req.params.id);
  if (!sameId(complaint.createdBy, req.user._id)) {
    throw new ApiError(403, 'Only the citizen who filed this complaint can verify and close it.');
  }
  if (complaint.status !== 'fix_submitted') throw new ApiError(400, 'There is no submitted fix awaiting your review.');
  if (!accepted && feedback.length < 10) {
    throw new ApiError(400, 'Please give a reason of at least 10 characters for rejecting.');
  }

  const now = new Date();
  const pending = (complaint.resolutions || []).find((r) => r.outcome === 'pending');
  const set = {};
  const history = [];
  let message;
  if (accepted) {
    Object.assign(set, { status: 'verified', isEscalated: false, verifiedAt: now });
    if (stars) set.rating = { stars, comment: feedback, ratedAt: now };
    message = feedback
      ? `Citizen VERIFIED the fix: "${feedback}". Complaint closed.`
      : 'Citizen VERIFIED the after photo. Complaint officially closed.';
    history.push(auditEntry('resolution_accepted', 'Resolution accepted by the citizen. Complaint fully resolved.', req.user, now));
  } else {
    const window = new Date(now.getTime() + env.higherAuthorityHours * 3600000);
    Object.assign(set, {
      status: 'reopened', isEscalated: true, priority: 'high', escalatedAt: now, escalationReason: 'rejected', owner: null,
      escalationDeadline: window, higherAuthorityDeadline: window,
      forwardedToHigherAuthority: false, forwardedAt: null, forwardedToName: '', forwardedToEmail: '',
      emailDelivery: '', emailAttempts: 0, reviewDeadline: null, rejectionReason: feedback,
      resolvedByType: '', resolvedByName: '', resolvedBy: null,
    });
    message = `Citizen REJECTED the fix: "${feedback}". Complaint reopened at High Priority.`;
    history.push(
      auditEntry('resolution_rejected', `Resolution rejected by the citizen: "${feedback}"`, req.user, now),
      auditEntry('escalated', 'Moved directly to the Escalation Box. A new escalation timer started.', null, now)
    );
  }

  const decided = { outcome: accepted ? 'accepted' : 'rejected', decidedAt: now, feedback, rating: accepted ? stars : null };
  const push = { audit: { $each: history }, thread: { author: req.user._id, authorName: req.user.username, authorRole: 'citizen', message, createdAt: now } };
  const filter = { _id: complaint._id, status: 'fix_submitted', reviewDeadline: complaint.reviewDeadline };
  let record = pending;
  if (pending) {
    filter['resolutions.outcome'] = 'pending';
    for (const [key, value] of Object.entries(decided)) set[`resolutions.$.${key}`] = value;
  } else {
    // Submitted before resolution history existed: record it now with its outcome.
    record = {
      by: complaint.resolvedBy, name: complaint.resolvedByName, role: complaint.resolvedByType,
      kind: complaint.resolvedByType === 'authority' ? 'Authority' : 'Volunteer',
      submittedAt: complaint.afterPhotos.at(-1)?.uploadedAt || complaint.updatedAt, ...decided,
    };
    push.resolutions = record;
  }
  const result = await Complaint.updateOne(filter, { $set: set, $push: push, $inc: { __v: 1 } });
  if (!result.modifiedCount) throw new ApiError(409, 'This complaint changed while you were reviewing it. Refresh and try again.');
  const fresh = await load(req.params.id);
  if (!accepted) {
    await notifyRejection(fresh, record).catch((err) => console.error('[Notify] rejection:', err.message));
  }
  send(res, fresh, req.user);
});

// PUT /api/complaints/:id/resolution-vote   { works: boolean | null }
export const voteResolution = asyncHandler(async (req, res) => {
  const { works } = req.body;
  if (works !== null && typeof works !== 'boolean') throw new ApiError(400, 'Vote is invalid.');
  const complaint = await load(req.params.id);
  if (!['fix_submitted', 'verified'].includes(complaint.status)) throw new ApiError(400, 'There is no submitted fix to vote on.');
  if (sameId(complaint.resolvedBy, req.user._id)) throw new ApiError(403, 'You cannot vote on your own resolution.');
  await Complaint.updateOne({ _id: complaint._id }, { $pull: { resolutionVotes: { user: req.user._id } } });
  if (works !== null) {
    await Complaint.updateOne(
      { _id: complaint._id, 'resolutionVotes.user': { $ne: req.user._id } },
      { $push: { resolutionVotes: { user: req.user._id, works } } }
    );
  }
  send(res, await load(req.params.id), req.user);
});

// POST /api/complaints/:id/escalate
export const escalateComplaint = asyncHandler(async (req, res) => {
  const complaint = await load(req.params.id);
  if (!OPEN_STATUSES.includes(complaint.status)) throw new ApiError(400, 'Only open complaints can be escalated.');
  if (complaint.isEscalated) throw new ApiError(400, 'This complaint is already in the Escalation Box.');
  const admin = req.user.role === 'admin';
  if (!admin && !env.demoMode) {
    if (!isParticipant(complaint, req.user)) throw new ApiError(403, 'Only residents affected by this complaint can escalate it.');
    if (complaint.escalationDeadline > new Date()) throw new ApiError(400, 'The resolution timer is still running.');
  }
  const updated = await enterEscalationBox(complaint._id, {
    reason: 'manual', user: req.user,
    message: 'Escalated to High Priority and opened to verified Volunteers, NGOs, and Brands. It moves to the higher authority stage if unresolved when the escalation timer ends.',
  });
  if (!updated) throw new ApiError(409, 'This complaint changed. Refresh and try again.');
  send(res, await load(req.params.id), req.user);
});

// POST /api/complaints/:id/forward-higher
export const forwardHigherAuthority = asyncHandler(async (req, res) => {
  const complaint = await load(req.params.id);
  if (!OPEN_STATUSES.includes(complaint.status)) throw new ApiError(400, 'Only open complaints can be forwarded.');
  if (!complaint.isEscalated) throw new ApiError(400, 'Escalate the complaint first.');
  if (complaint.forwardedToHigherAuthority) throw new ApiError(400, 'Already forwarded to the higher authority.');
  const forced = req.user.role === 'admin' || env.demoMode;
  if (!forced) {
    if (!isParticipant(complaint, req.user)) throw new ApiError(403, 'Only residents affected by this complaint can forward it.');
    if (!complaint.higherAuthorityDeadline || complaint.higherAuthorityDeadline > new Date()) {
      throw new ApiError(400, 'The escalation timer is still running.');
    }
  }
  await forwardToHigherAuthority(complaint._id, { timed: !forced, user: req.user });
  const fresh = await load(req.params.id);
  const message = fresh.emailDelivery === 'sent'
    ? `Escalation email sent to ${fresh.forwardedToName}.`
    : fresh.emailDelivery === 'failed'
      ? 'Marked for higher authority. The email failed and will be retried.'
      : 'Marked for higher authority. No recipient email is configured yet, so no email was sent.';
  send(res, fresh, req.user, 200, { message });
});
