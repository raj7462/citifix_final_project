import { describeLifecycle } from './lifecycle.js';
import { permittedLocalities } from './area.js';

/** Shape sent to the signed-in user about their own account. */
export const formatUser = (user) => ({
  id: user._id,
  username: user.username,
  email: user.email,
  phone: user.phone,
  role: user.role,
  primaryLocality: user.primaryLocality,
  localityChangesUsed: user.localityChangesUsed,
  maxLocalityChanges: user.maxLocalityChanges,
  authorityDepartment: user.authorityDepartment,
  badgeId: user.badgeId,
  volunteerType: user.volunteerType,
  organizationName: user.organizationName,
  hasCredential: user.hasCredential,
  approvalStatus: user.role === 'citizen' || user.role === 'admin' ? 'approved' : user.approvalStatus,
  isVerifiedPartner: user.role === 'volunteer' && user.approvalStatus === 'approved',
  isEmailVerified: user.isEmailVerified !== false,
  bookmarks: (user.bookmarks || []).map(String),
  readNotifications: user.readNotifications || [],
  preferences: user.preferences,
  serviceArea: user.serviceArea || [],
  permittedLocalities: user.role === 'authority' ? permittedLocalities(user) : [],
});

/**
 * Chronological history. Records created before the audit log existed get their earlier
 * events reconstructed (read only) from the stored complaint and its old system messages.
 */
export const buildHistory = (c) => {
  const stored = c.audit || [];
  const earlier = [];
  if (!stored.some((e) => e.type === 'registered')) {
    if (c.createdAt) {
      earlier.push({ type: 'registered', message: 'Complaint registered.', actorName: c.createdBy?.username || 'Resident', actorRole: 'citizen', at: c.createdAt });
    }
    const response = c.authorityResponse;
    if (response?.decision && response.respondedAt && !stored.some((e) => ['accepted', 'declined'].includes(e.type))) {
      earlier.push({
        type: response.decision === 'accepted' ? 'accepted' : 'declined',
        message: `${response.decision === 'accepted' ? 'Accepted' : 'Declined'} by ${response.department}.`,
        actorName: response.respondedByName || response.department, actorRole: 'authority', actorKind: 'Authority', at: response.respondedAt,
      });
    }
  }
  for (const t of c.thread || []) {
    if (t.authorRole === 'system') {
      earlier.push({ type: 'system', message: t.message, actorName: t.authorName, actorRole: 'system', at: t.createdAt });
    }
  }
  return [...earlier, ...stored].sort((a, b) => new Date(a.at) - new Date(b.at));
};

/**
 * Remove internal fields. Contact addresses and other people's ids are not exposed
 * to visitors who are not signed in.
 */
export const formatComplaint = (doc, viewer) => {
  const c = doc.toObject ? doc.toObject() : { ...doc };
  const uid = viewer ? String(viewer._id) : '';
  const votes = c.resolutionVotes || [];
  delete c.resolutionVotes;
  delete c.clientRequestId;
  delete c.forwardEmailMessageId;
  delete c.emailAttempts;
  delete c.emailLastAttemptAt;
  delete c.__v;
  c.lifecycle = describeLifecycle(c);
  c.history = buildHistory(c);
  delete c.audit;
  // Old system messages are shown in the history, so the thread holds conversation and updates only.
  c.thread = (c.thread || [])
    .filter((t) => t.authorRole !== 'system')
    .sort((a, b) => new Date(a.createdAt || 0) - new Date(b.createdAt || 0));
  c.votes = {
    works: votes.filter((v) => v.works).length,
    notWorks: votes.filter((v) => !v.works).length,
    mine: votes.find((v) => String(v.user) === uid)?.works ?? null,
  };
  if (!viewer) {
    const count = (c.supporters || []).length;
    c.supporters = Array.from({ length: count }, (_, i) => `anonymous-${i}`);
    c.thread = c.thread.map(({ author, ...entry }) => entry);
    c.history = c.history.map(({ actor, ...entry }) => entry);
    c.resolutions = (c.resolutions || []).map(({ by, ...entry }) => entry);
    if (c.owner) {
      const { user, ...owner } = c.owner;
      c.owner = owner;
    }
    delete c.forwardedToEmail;
    delete c.resolvedBy;
    if (c.createdBy) c.createdBy = { username: c.createdBy.username };
  }
  return c;
};
