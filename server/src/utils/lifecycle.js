/**
 * The single source of truth for the complaint lifecycle: how a stored record maps to a
 * status and tags, and every timed transition. Each transition is one conditional database
 * update, so the API and the scheduler can run it any number of times without duplicates.
 */
import mongoose from 'mongoose';
import Complaint from '../models/Complaint.js';
import { env } from '../config/env.js';
import { OPEN_STATUSES } from '../constants.js';

export const HOUR = 60 * 60 * 1000;
const URGENT_MS = 10 * HOUR;

export const sameId = (a, b) => Boolean(a && b) && String(a?._id || a) === String(b?._id || b);

export const actorKind = (user) =>
  user.role === 'volunteer' ? user.volunteerType || 'Volunteer' : user.role === 'authority' ? 'Authority' : '';

/** Name shown on tiles and in history: the person (authority) or organisation (community). */
export const actorName = (user) =>
  user.role === 'volunteer' ? user.organizationName || user.username : user.username;

export const auditEntry = (type, message, user = null, at = new Date()) => ({
  _id: new mongoose.Types.ObjectId(),
  type,
  message,
  at,
  actor: user?._id || null,
  actorName: user ? actorName(user) : 'Accountability Timer',
  actorRole: user ? user.role : 'system',
  actorKind: user ? actorKind(user) : '',
});

/**
 * stage: open | in_progress | resolved | rejected | urgent_higher | fully_resolved
 * tags:  secondary Escalation Box and ownership tags
 */
export const describeLifecycle = (c, now = Date.now()) => {
  const closed = c.status === 'verified';
  const review = c.status === 'fix_submitted';
  const open = !closed && !review;
  const inBox = Boolean(c.isEscalated) && !closed;
  const forwarded = Boolean(c.forwardedToHigherAuthority);

  let stage = 'open';
  if (closed) stage = 'fully_resolved';
  else if (review) stage = 'resolved';
  else if (forwarded) stage = 'urgent_higher';
  else if (c.status === 'reopened') stage = 'rejected';
  else if (c.owner?.user || ['accepted', 'in_progress'].includes(c.status)) stage = 'in_progress';

  const tags = [];
  if (inBox && open && !forwarded) {
    if (c.status !== 'reopened') tags.push('pending');
    const deadline = c.higherAuthorityDeadline ? new Date(c.higherAuthorityDeadline).getTime() : null;
    if (deadline && deadline - now <= URGENT_MS) tags.push('urgent');
  }
  if (!closed && c.owner?.role === 'authority') tags.push('authority_accepted');
  if (!closed && c.owner?.role === 'volunteer') tags.push('volunteer_accepted');

  return {
    stage,
    inBox,
    tags,
    declined: c.status === 'rejected',
    autoClosed: closed && Boolean(c.autoClosed),
  };
};

/**
 * Put one complaint in the Escalation Box and release any claim so eligible responders can
 * take it up. `filter` states the condition that must still hold at the moment of writing.
 */
export const enterEscalationBox = async (id, { filter = {}, reason, message, user = null, now = new Date() }) => {
  // Retry if the owner changes between reading and writing.
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const where = { _id: id, isEscalated: false, status: { $in: OPEN_STATUSES }, ...filter };
    const current = await Complaint.findOne(where).select('owner status').lean();
    if (!current) return null;
    const history = [auditEntry('escalated', message, user, now)];
    if (current.owner?.user) {
      history.push(auditEntry(
        'claim_released',
        `Claim by ${current.owner.name} (${current.owner.kind}) ended because the complaint moved to the Escalation Box.`,
        null, now
      ));
    }
    const set = {
      isEscalated: true, priority: 'high', escalatedAt: now, escalationReason: reason, owner: null,
      higherAuthorityDeadline: new Date(now.getTime() + env.higherAuthorityHours * HOUR),
    };
    if (['accepted', 'in_progress'].includes(current.status)) set.status = 'reported';
    const updated = await Complaint.findOneAndUpdate(
      { ...where, 'owner.user': current.owner?.user || null, status: current.status },
      { $set: set, $push: { audit: { $each: history } }, $inc: { __v: 1 } },
      { new: true }
    );
    if (updated) return updated;
  }
  return null;
};

/** Timer 1 expired. */
export const expireResolutionTimer = (id, now = new Date()) =>
  enterEscalationBox(id, {
    filter: { escalationDeadline: { $lte: now } },
    reason: 'timeout',
    message: 'No resolution was submitted before the resolution deadline. Moved to the Escalation Box and opened to eligible responders.',
    now,
  });

/** Timer 2 expired: close automatically. */
export const expireReviewTimer = async (id, now = new Date()) => {
  const where = { _id: id, status: 'fix_submitted', reviewDeadline: { $ne: null, $lte: now } };
  const set = { status: 'verified', autoClosed: true, isEscalated: false, verifiedAt: now };
  const message = 'Closed automatically: no citizen review within 24 hours.';
  const push = { audit: auditEntry('auto_closed', message, null, now) };
  const withRecord = await Complaint.updateOne(
    { ...where, 'resolutions.outcome': 'pending' },
    { $set: { ...set, 'resolutions.$.outcome': 'auto_closed', 'resolutions.$.decidedAt': now }, $push: push, $inc: { __v: 1 } }
  );
  if (withRecord.modifiedCount) return true;
  // Records submitted before resolution history existed.
  const legacy = await Complaint.updateOne(where, { $set: set, $push: push, $inc: { __v: 1 } });
  return Boolean(legacy.modifiedCount);
};
