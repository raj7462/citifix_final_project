import mongoose from 'mongoose';

const broadcastSchema = new mongoose.Schema(
  {
    locality: {
      type: String,
      required: [true, 'Target locality is required'],
      trim: true,
      index: true,
    },
    type: {
      type: String,
      enum: ['Outage', 'Alert', 'Update', 'Notice', 'Event'],
      default: 'Update',
      required: true,
    },
    department: {
      type: String,
      required: [true, 'Department name is required'],
      trim: true,
    },
    title: {
      type: String,
      required: [true, 'Broadcast title is required'],
      trim: true,
      maxlength: 140,
    },
    message: {
      type: String,
      required: [true, 'Broadcast message is required'],
      trim: true,
      maxlength: 1000,
    },
    pinned: { type: Boolean, default: false },
    postedByName: { type: String, default: '' },
    postedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
  },
  { timestamps: true }
);

export default mongoose.model('Broadcast', broadcastSchema);
