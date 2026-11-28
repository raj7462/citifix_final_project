import Notification from '../models/Notification.js';
import User from '../models/User.js';
import { inArea } from './area.js';
import { complaintCode } from './code.js';
import { sameId } from './lifecycle.js';

/** Approved authorities of the routed department whose area contains the complaint. */
export const areaAuthorities = async (complaint) => {
  const users = await User.find({
    role: 'authority', approvalStatus: 'approved', isSuspended: { $ne: true },
    authorityDepartment: complaint.routedDepartment,
  }).select('primaryLocality serviceArea');
  return users.filter((u) => inArea(u, complaint)).map((u) => u._id);
};

/** The authority holding the complaint, otherwise the authorities responsible for its area. */
export const responsibleAuthorities = async (complaint) =>
  complaint.owner?.role === 'authority' ? [complaint.owner.user] : areaAuthorities(complaint);

/** Create each alert at most once per recipient. Returns how many were new. */
export const notify = async (recipients, complaint, { key, type, title, text }) => {
  let created = 0;
  const unique = [...new Map(recipients.filter(Boolean).map((r) => [String(r), r])).values()];
  for (const user of unique) {
    try {
      const result = await Notification.updateOne(
        { user, key },
        { $setOnInsert: { user, key, type, title: `${title} · ${complaintCode(complaint)}`, text, complaint: complaint._id } },
        { upsert: true }
      );
      created += result.upsertedCount || 0;
    } catch (err) {
      if (err.code !== 11000) throw err; // another run inserted it first
    }
  }
  return created;
};

export const notifyRejection = async (complaint, rejected) => {
  const recipients = await areaAuthorities(complaint);
  if (rejected?.role === 'authority') recipients.push(rejected.by);
  return notify(recipients, complaint, {
    key: `${complaint._id}:rejected:${rejected?._id || new Date(complaint.escalatedAt).getTime()}`,
    type: 'resolution_rejected',
    title: 'Resolution rejected by citizen',
    text: `${complaint.title}. Reason: ${complaint.rejectionReason}`,
  });
};

/** A new message on an accepted complaint. The sender is never notified. */
export const notifyThreadMessage = async (complaint, entry) => {
  if (!complaint.owner?.user) return 0;
  const recipients = await responsibleAuthorities(complaint);
  if (complaint.owner.role === 'volunteer') recipients.push(complaint.owner.user);
  return notify(recipients.filter((r) => !sameId(r, entry.author)), complaint, {
    key: `${complaint._id}:msg:${entry._id}`,
    type: 'thread_message',
    title: 'New thread message',
    text: `${entry.authorName}: ${entry.message}`.slice(0, 300),
  });
};
