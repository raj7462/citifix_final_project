import crypto from 'crypto';
import Complaint from '../models/Complaint.js';
import Broadcast from '../models/Broadcast.js';
import Notification from '../models/Notification.js';
import { asyncHandler } from '../middleware/errorHandler.js';

const latest = async (Model, filter = {}, field = 'updatedAt') => {
  const [count, row] = await Promise.all([
    Model.countDocuments(filter),
    Model.findOne(filter).sort({ [field]: -1 }).select(field).lean(),
  ]);
  return `${count}:${row?.[field] ? new Date(row[field]).getTime() : 0}`;
};

/**
 * GET /api/sync — a small change stamp the dashboards poll. They reload data only when it
 * changes. serverTime lets countdowns follow the server clock instead of the device clock.
 */
export const getSync = asyncHandler(async (req, res) => {
  const parts = await Promise.all([
    latest(Complaint), latest(Broadcast), latest(Notification, { user: req.user._id }, 'createdAt'),
  ]);
  parts.push(String(new Date(req.user.updatedAt || 0).getTime()));
  res.json({
    success: true,
    serverTime: Date.now(),
    version: crypto.createHash('sha1').update(parts.join('|')).digest('hex'),
  });
});

// GET /api/notifications — the signed-in user's own server alerts
export const getNotifications = asyncHandler(async (req, res) => {
  const notifications = await Notification.find({ user: req.user._id }).sort({ createdAt: -1 }).limit(100).lean();
  res.json({ success: true, notifications: notifications.map(({ user, __v, ...n }) => n) });
});
