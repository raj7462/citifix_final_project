import mongoose from 'mongoose';

/** Server-generated alerts. The unique (user, key) pair makes every alert one-time only. */
const notificationSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    complaint: { type: mongoose.Schema.Types.ObjectId, ref: 'Complaint', required: true },
    key: { type: String, required: true, maxlength: 100 },
    type: { type: String, enum: ['desk_warning', 'box_warning', 'resolution_rejected', 'thread_message'], required: true },
    title: { type: String, required: true },
    text: { type: String, default: '' },
  },
  // Alerts never change, so re-checking one must not touch it.
  { timestamps: { createdAt: true, updatedAt: false } }
);

notificationSchema.index({ user: 1, key: 1 }, { unique: true });
notificationSchema.index({ user: 1, createdAt: -1 });

export default mongoose.model('Notification', notificationSchema);
