import mongoose from 'mongoose';

const photoSchema = new mongoose.Schema(
  {
    url: { type: String, required: true },
    caption: { type: String, default: '' },
    uploadedByName: { type: String, default: 'Citizen' },
    uploadedByRole: { type: String, default: 'citizen' },
    uploadedAt: { type: Date, default: Date.now },
  },
  { _id: true }
);

const threadEntrySchema = new mongoose.Schema(
  {
    author: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    authorName: { type: String, required: true },
    authorRole: {
      type: String,
      enum: ['citizen', 'authority', 'volunteer', 'system'],
      default: 'citizen',
    },
    message: { type: String, required: true, trim: true },
    photoUrl: { type: String, default: '' },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: true }
);

// The single account currently responsible for the complaint.
const ownerSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    name: { type: String, required: true },
    role: { type: String, enum: ['authority', 'volunteer'], required: true },
    kind: { type: String, enum: ['Authority', 'Volunteer', 'NGO', 'Brand'], required: true },
    department: { type: String, default: '' },
    acceptedAt: { type: Date, required: true },
  },
  { _id: false }
);

// Append-only history. Entries are only ever added with $push and can never be edited.
const frozen = (type, extra = {}) => ({ type, immutable: true, ...extra });
const auditSchema = new mongoose.Schema(
  {
    type: frozen(String, { required: true }),
    message: frozen(String, { required: true }),
    actor: frozen(mongoose.Schema.Types.ObjectId, { ref: 'User', default: null }),
    actorName: frozen(String, { default: 'System' }),
    actorRole: frozen(String, { default: 'system' }),
    actorKind: frozen(String, { default: '' }),
    at: frozen(Date, { default: Date.now }),
  },
  { _id: true }
);

const resolutionSchema = new mongoose.Schema(
  {
    by: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    name: { type: String, default: '' },
    role: { type: String, default: '' },
    kind: { type: String, default: '' },
    notes: { type: String, default: '' },
    photoUrl: { type: String, default: '' },
    submittedAt: { type: Date, default: Date.now },
    outcome: { type: String, enum: ['pending', 'accepted', 'auto_closed', 'rejected'], default: 'pending' },
    decidedAt: { type: Date, default: null },
    feedback: { type: String, default: '' },
    rating: { type: Number, default: null },
  },
  { _id: true }
);

const complaintSchema = new mongoose.Schema(
  {
    title: {
      type: String,
      required: [true, 'Complaint title is required'],
      trim: true,
      maxlength: 160,
    },
    description: {
      type: String,
      required: [true, 'Description is required'],
      trim: true,
      maxlength: 2000,
    },
    category: {
      type: String,
      required: [true, 'Issue category is required'],
      enum: [
        'Damaged roads and potholes',
        'Garbage dumping and poor sanitation',
        'Waterlogging and drainage problems',
        'Overflowing sewers and blocked drains',
        'Broken or uncovered manholes',
        'Illegal construction and encroachment',
      ],
    },
    tags: [{ type: String, trim: true }],
    locality: {
      type: String,
      required: [true, 'Complaint locality is required'],
      trim: true,
      index: true,
    },
    landmark: {
      type: String,
      trim: true,
      default: '',
    },
    coordinates: {
      lat: { type: Number, default: null },
      lng: { type: Number, default: null },
    },
    capturedAt: {
      type: Date,
      default: Date.now,
    },
    routedDepartment: {
      type: String,
      required: true,
      trim: true,
    },
    status: {
      type: String,
      enum: [
        'reported',
        'accepted',
        'rejected',
        'in_progress',
        'fix_submitted',
        'verified',
        'reopened',
      ],
      default: 'reported',
      index: true,
    },
    priority: {
      type: String,
      enum: ['normal', 'high'],
      default: 'normal',
    },
    isEscalated: {
      type: Boolean,
      default: false,
      index: true,
    },
    escalationDeadline: {
      type: Date,
      required: true,
    },
    escalatedAt: {
      type: Date,
      default: null,
    },
    // Stage 2 -> Stage 3 Automated Higher Authority Email Escalation fields
    higherAuthorityDeadline: {
      type: Date,
      default: null,
    },
    forwardedToHigherAuthority: {
      type: Boolean,
      default: false,
      index: true,
    },
    forwardedAt: {
      type: Date,
      default: null,
    },
    forwardedToName: {
      type: String,
      default: '',
    },
    forwardedToEmail: {
      type: String,
      default: '',
    },
    forwardEmailMessageId: {
      type: String,
      default: '',
    },
    emailDelivery: { type: String, enum: ['', 'sending', 'sent', 'failed', 'not_configured'], default: '' },
    emailAttempts: { type: Number, default: 0 },
    emailLastAttemptAt: { type: Date, default: null },
    autoClosed: { type: Boolean, default: false },
    resolvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    // Community feedback on whether a submitted fix really worked
    resolutionVotes: [
      {
        _id: false,
        user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
        works: { type: Boolean, required: true },
      },
    ],
    // Idempotency key so a report queued offline is never filed twice
    clientRequestId: { type: String },
    reviewDeadline: {
      type: Date,
      default: null,
    },
    rejectionReason: {
      type: String,
      default: '',
    },
    rating: {
      stars: { type: Number, min: 1, max: 5, default: null },
      comment: { type: String, default: '' },
      ratedAt: { type: Date, default: null },
    },
    beforePhotos: [photoSchema],
    afterPhotos: [photoSchema],
    authorityResponse: {
      decision: { type: String, enum: ['', 'accepted', 'rejected'], default: '' },
      message: { type: String, default: '' },
      department: { type: String, default: '' },
      respondedByName: { type: String, default: '' },
      respondedAt: { type: Date, default: null },
    },
    resolvedByType: {
      type: String,
      enum: ['', 'authority', 'volunteer'],
      default: '',
    },
    resolvedByName: {
      type: String,
      default: '',
    },
    verifiedAt: {
      type: Date,
      default: null,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    supporters: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
      },
    ],
    thread: [threadEntrySchema],
    owner: { type: ownerSchema, default: null },
    audit: [auditSchema],
    resolutions: [resolutionSchema],
    escalationReason: { type: String, enum: ['', 'timeout', 'rejected', 'manual'], default: '' },
  },
  { timestamps: true, optimisticConcurrency: true }
);

complaintSchema.index(
  { createdBy: 1, clientRequestId: 1 },
  { unique: true, partialFilterExpression: { clientRequestId: { $type: 'string' } } }
);
complaintSchema.index({ createdAt: -1 });
complaintSchema.index({ status: 1, escalationDeadline: 1 });
complaintSchema.index({ title: 'text', description: 'text', tags: 'text', locality: 'text' });

complaintSchema.index({ 'owner.user': 1 });
complaintSchema.index({ updatedAt: -1 });
complaintSchema.index({ isEscalated: 1, higherAuthorityDeadline: 1 });

const HISTORY_ERROR = 'Complaint history is append-only and cannot be changed.';
const touchesAudit = (key) => key === 'audit' || key.startsWith('audit.');

complaintSchema.pre(['updateOne', 'updateMany', 'findOneAndUpdate', 'replaceOne', 'findOneAndReplace'], function guardHistory(next) {
  const update = this.getUpdate() || {};
  if (Array.isArray(update)) return next(new Error(HISTORY_ERROR));
  for (const [op, body] of Object.entries(update)) {
    if (!op.startsWith('$')) {
      if (touchesAudit(op)) return next(new Error(HISTORY_ERROR));
    } else if (op !== '$push' && Object.keys(body || {}).some(touchesAudit)) {
      return next(new Error(HISTORY_ERROR));
    } else if (op === '$push' && Object.entries(body || {}).some(([k, v]) => touchesAudit(k) && (k !== 'audit' || v?.$position !== undefined || v?.$slice !== undefined || v?.$sort !== undefined))) {
      return next(new Error(HISTORY_ERROR));
    }
  }
  next();
});

complaintSchema.pre('save', function guardHistoryOnSave(next) {
  if (!this.isNew && this.modifiedPaths().some(touchesAudit)) return next(new Error(HISTORY_ERROR));
  next();
});

export default mongoose.model('Complaint', complaintSchema);
