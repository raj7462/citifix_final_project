import Complaint from '../models/Complaint.js';
import User from '../models/User.js';
import { env } from '../config/env.js';
import { OPEN_STATUSES } from '../constants.js';
import { resolveHigherAuthorityTarget } from './routingEngine.js';
import { sendHigherAuthorityEscalationEmail } from './brevoEmail.js';
import { auditEntry, expireResolutionTimer, expireReviewTimer } from './lifecycle.js';
import { notify, responsibleAuthorities } from './notify.js';
import { WARNING_HOURS } from '../constants.js';

const MAX_EMAIL_ATTEMPTS = 3;
const RETRY_AFTER_MS = 10 * 60 * 1000;
const HOUR = 60 * 60 * 1000;

/** Deliver (or retry) the higher authority email for an already-forwarded complaint. */
const deliverEmail = async (complaintId) => {
  const staleBefore = new Date(Date.now() - RETRY_AFTER_MS);
  // Atomic claim so two runs never send the same email twice.
  const complaint = await Complaint.findOneAndUpdate(
    {
      _id: complaintId,
      forwardedToHigherAuthority: true,
      status: { $ne: 'verified' },
      emailAttempts: { $lt: MAX_EMAIL_ATTEMPTS },
      $or: [
        { emailDelivery: '' },
        { emailDelivery: 'failed', emailLastAttemptAt: { $lte: staleBefore } },
        { emailDelivery: 'not_configured' },
      ],
    },
    { $set: { emailDelivery: 'sending', emailLastAttemptAt: new Date() }, $inc: { emailAttempts: 1 } },
    { new: true }
  );
  if (!complaint) return null;

  const target = resolveHigherAuthorityTarget(complaint);
  const set = { forwardedToName: target.name };
  let note;

  if (!target.email || !env.brevoKey) {
    set.emailDelivery = 'not_configured';
    set.emailAttempts = 0;
    note = '';
  } else {
    try {
      const citizen = await User.findById(complaint.createdBy).select('username email phone');
      const result = await sendHigherAuthorityEscalationEmail({
        complaint,
        higherAuthorityName: target.name,
        higherAuthorityEmail: target.email,
        citizenUser: citizen,
      });
      set.emailDelivery = 'sent';
      set.forwardedToEmail = target.email;
      set.forwardEmailMessageId = result?.messageId || '';
      note = `Escalation email sent to ${target.name}.`;
    } catch (err) {
      console.error(`[HigherAuthorityEmail] Delivery failed for ${complaintId}:`, err.message);
      set.emailDelivery = 'failed';
      note = complaint.emailAttempts >= MAX_EMAIL_ATTEMPTS
        ? `The escalation email to ${target.name} could not be delivered after ${MAX_EMAIL_ATTEMPTS} attempts.`
        : '';
    }
  }

  const update = { $set: set };
  if (note) update.$push = { audit: auditEntry('email', note) };
  return Complaint.findByIdAndUpdate(complaintId, update, { new: true });
};

/**
 * Move one escalated complaint to the higher authority stage. With `timed`, the claim only
 * succeeds if the Escalation Box timer has really expired at the moment of writing.
 */
export const forwardToHigherAuthority = async (complaintId, { timed = true, user = null } = {}) => {
  const now = new Date();
  const claimed = await Complaint.findOneAndUpdate(
    {
      _id: complaintId, isEscalated: true, forwardedToHigherAuthority: { $ne: true }, status: { $in: OPEN_STATUSES },
      ...(timed ? { higherAuthorityDeadline: { $ne: null, $lte: now } } : {}),
    },
    {
      $set: { priority: 'high', forwardedToHigherAuthority: true, forwardedAt: now, emailDelivery: '', emailAttempts: 0 },
      $push: {
        audit: auditEntry(
          'forwarded',
          'URGENT HIGHER AUTHORITY: no resolution within the Escalation Box window. Forwarded for higher authority action.',
          user, now
        ),
      },
      $inc: { __v: 1 },
    },
    { new: true }
  );
  if (!claimed) return null;
  return (await deliverEmail(claimed._id)) || claimed;
};

/** Warn the responsible authority once at 10, 8, 4 and 2 hours remaining. */
const sendWarnings = async (now) => {
  const horizon = new Date(now.getTime() + Math.max(...WARNING_HOURS) * HOUR);
  const window = { $gt: now, $lte: horizon };
  const stages = [
    ['desk_warning', 'escalationDeadline', { isEscalated: false, escalationDeadline: window },
      'Resolution deadline', 'moves to the Escalation Box'],
    ['box_warning', 'higherAuthorityDeadline', { isEscalated: true, forwardedToHigherAuthority: { $ne: true }, higherAuthorityDeadline: window },
      'Higher authority forwarding', 'is emailed to the higher authority'],
  ];
  let sent = 0;
  for (const [type, field, query, heading, outcome] of stages) {
    const due = await Complaint.find({ ...query, status: { $in: OPEN_STATUSES } })
      .select(`title locality coordinates routedDepartment owner createdAt ${field}`);
    for (const c of due) {
      const deadline = c[field].getTime();
      // Only the closest mark already reached, so a delayed run never sends a burst.
      const mark = WARNING_HOURS.find((h) => deadline - now.getTime() <= h * HOUR);
      sent += await notify(await responsibleAuthorities(c), c, {
        key: `${c._id}:${type === 'desk_warning' ? 'desk' : 'box'}:${deadline}:${mark}`,
        type,
        title: `${heading}: under ${mark} hours`,
        text: `${c.title} (${c.locality}) ${outcome} in under ${mark} hours without a resolution.`,
      });
    }
  }
  return sent;
};

/** Give complaints accepted before ownership existed their accepting officer as owner. */
export const backfillOwners = async () => {
  const rows = await Complaint.find({
    owner: null, isEscalated: false, status: { $in: ['accepted', 'in_progress'] }, 'authorityResponse.decision': 'accepted',
  }).select('thread authorityResponse routedDepartment');
  let updated = 0;
  for (const c of rows) {
    const entry = [...c.thread].reverse().find((t) => t.authorRole === 'authority' && t.author && /^Authority ACCEPTED/.test(t.message));
    const officer = entry && (await User.findById(entry.author));
    if (!officer || officer.role !== 'authority') continue;
    const acceptedAt = c.authorityResponse.respondedAt || entry.createdAt;
    const result = await Complaint.updateOne(
      { _id: c._id, owner: null },
      {
        $set: { owner: { user: officer._id, name: officer.username, role: 'authority', kind: 'Authority', department: c.routedDepartment, acceptedAt } },
        $inc: { __v: 1 },
      }
    );
    updated += result.modifiedCount;
  }
  return updated;
};

const runCheck = async () => {
  const now = new Date();
  const higherMs = env.higherAuthorityHours * HOUR;
  const summary = { escalated: 0, forwarded: 0, autoClosed: 0, warnings: 0 };

  // Timer 1 expired -> Escalation Box
  const stalled = await Complaint.find({ isEscalated: false, status: { $in: OPEN_STATUSES }, escalationDeadline: { $lte: now } }).select('_id');
  for (const { _id } of stalled) {
    if (await expireResolutionTimer(_id, now)) summary.escalated += 1;
  }

  // Backfill deadlines on older escalated records
  const missing = await Complaint.find({ isEscalated: true, forwardedToHigherAuthority: { $ne: true }, higherAuthorityDeadline: null, status: { $in: OPEN_STATUSES } });
  for (const c of missing) {
    const base = c.escalatedAt ? c.escalatedAt.getTime() : now.getTime();
    await Complaint.updateOne({ _id: c._id, higherAuthorityDeadline: null }, { $set: { higherAuthorityDeadline: new Date(base + higherMs) } });
  }

  // Timer 3 expired -> higher authority
  const overdue = await Complaint.find({ isEscalated: true, forwardedToHigherAuthority: { $ne: true }, status: { $in: OPEN_STATUSES }, higherAuthorityDeadline: { $ne: null, $lte: now } }).select('_id');
  for (const { _id } of overdue) {
    if (await forwardToHigherAuthority(_id)) summary.forwarded += 1;
  }

  // Retry failed or previously unconfigured deliveries
  const retry = await Complaint.find({
    forwardedToHigherAuthority: true,
    status: { $in: OPEN_STATUSES },
    emailDelivery: { $in: env.brevoKey ? ['', 'failed', 'not_configured'] : [] },
    emailAttempts: { $lt: MAX_EMAIL_ATTEMPTS },
  }).select('_id category tags routedDepartment').limit(25);
  for (const c of retry) {
    if (resolveHigherAuthorityTarget(c).email) await deliverEmail(c._id);
  }

  // Timer 2 expired -> close automatically
  const expired = await Complaint.find({ status: 'fix_submitted', reviewDeadline: { $ne: null, $lte: now } }).select('_id');
  for (const { _id } of expired) {
    if (await expireReviewTimer(_id, now)) summary.autoClosed += 1;
  }

  summary.warnings = await sendWarnings(now);
  return summary;
};

/** Apply any timer that is already due before a person acts on a complaint. */
export const advanceComplaint = async (id) => {
  const now = new Date();
  await expireReviewTimer(id, now);
  await expireResolutionTimer(id, now);
  await forwardToHigherAuthority(id);
};

let running = null;
export const runEscalationCheck = () => {
  if (!running) running = runCheck().finally(() => { running = null; });
  return running;
};

export const startEscalationScheduler = () => {
  const tick = () => runEscalationCheck().catch((err) => console.error('[EscalationJob]', err.message));
  backfillOwners().catch((err) => console.error('[EscalationJob] owner backfill:', err.message)).finally(tick);
  return setInterval(tick, 30 * 1000);
};
