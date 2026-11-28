export const HOUR = 3600000;

export function getInitials(name = 'CF') {
  return String(name)
    .replace(/[()&/]/g, ' ')
    .split(/\s+/)
    .filter((w) => w && w.toLowerCase() !== 'and')
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase() || 'CF';
}

export function formatExactTime(value) {
  if (!value) return 'Date not recorded';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return 'Date not recorded';
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

export function formatClock(msLeft) {
  const sec = Math.floor(Math.max(0, msLeft) / 1000);
  const p = (n) => String(n).padStart(2, '0');
  return `${p(Math.floor(sec / 3600))}h ${p(Math.floor((sec % 3600) / 60))}m ${p(sec % 60)}s`;
}

export function formatComplaintCode(c) {
  if (!c) return 'CMP-0000';
  const locPrefix = String(c.locality || 'CF')
    .replace(/[^a-zA-Z0-9]/g, '')
    .slice(0, 3)
    .toUpperCase();
  const d = new Date(c.createdAt || Date.now());
  const ym = `${String(d.getFullYear()).slice(-2)}${String(d.getMonth() + 1).padStart(2, '0')}`;
  const tail = String(c._id || '0000').slice(-4).toUpperCase();
  return `CMP-${locPrefix}-${ym}-${tail}`;
}

/** Status and tags come from the server (`complaint.lifecycle`), so every dashboard agrees. */
export const STAGES = {
  open: { label: 'Open', badgeClass: 'b-open' },
  in_progress: { label: 'In Progress', badgeClass: 'b-prog' },
  resolved: { label: 'Resolved', badgeClass: 'b-review' },
  rejected: { label: 'Rejected', badgeClass: 'b-bad' },
  urgent_higher: { label: 'Urgent Higher Authority', badgeClass: 'b-urgent' },
  fully_resolved: { label: 'Fully Resolved', badgeClass: 'b-ok' },
};

export const TAGS = {
  pending: { label: 'Pending', badgeClass: 'b-pend' },
  urgent: { label: 'Urgent', badgeClass: 'b-soon' },
  authority_accepted: { label: 'Authority Accepted', badgeClass: 'b-acc' },
  volunteer_accepted: { label: 'Volunteer Accepted', badgeClass: 'b-help' },
};

/** Fallback for a copy saved on the device before the server sent lifecycle data. */
const lifecycleOf = (c) =>
  c.lifecycle || {
    stage: c.status === 'verified' ? 'fully_resolved'
      : c.status === 'fix_submitted' ? 'resolved'
      : c.forwardedToHigherAuthority ? 'urgent_higher'
      : c.status === 'reopened' ? 'rejected'
      : ['accepted', 'in_progress'].includes(c.status) ? 'in_progress' : 'open',
    inBox: Boolean(c.isEscalated) && c.status !== 'verified',
    tags: [],
  };

export function getUiState(c, role) {
  const life = lifecycleOf(c);
  const stage = STAGES[life.stage] || STAGES.open;
  // Responders see the Escalation Box wording for a citizen rejection.
  const label = life.stage === 'rejected' && role && role !== 'citizen' ? 'Rejected Resolution' : stage.label;
  const tags = (life.tags || []).filter((t) => TAGS[t]).map((t) => ({ key: t, ...TAGS[t] }));
  if (life.declined) tags.push({ key: 'declined', label: 'Declined by Authority', badgeClass: 'b-neutral' });
  if (life.autoClosed) tags.push({ key: 'auto', label: 'Closed automatically', badgeClass: 'b-neutral' });
  return { key: life.stage, label, badgeClass: stage.badgeClass, tags, inBox: life.inBox };
}

export const matchesFilter = (c, key) => {
  if (key === 'all') return true;
  const ui = getUiState(c);
  return ui.key === key || ui.tags.some((t) => t.key === key);
};

export const idOf = (value) => String(value?._id || value || '');
export const isOwner = (c, user) => Boolean(c?.owner?.user && user && idOf(c.owner.user) === String(user.id));

/** Mirrors the server rule; the server always makes the final decision. */
export function inAuthorityArea(c, user) {
  const polygon = user?.serviceArea?.length >= 3 ? user.serviceArea : null;
  if (polygon && c.coordinates?.lat != null && c.coordinates?.lng != null) return insidePolygon(c.coordinates, polygon);
  const here = String(c.locality || '').trim().toLowerCase();
  return (user?.permittedLocalities || [user?.primaryLocality]).some((l) => String(l || '').trim().toLowerCase() === here);
}

export const isOpenForWork = (c) => !['verified', 'fix_submitted'].includes(c.status);

export function canActOn(c, user) {
  if (!user || ['pending', 'rejected'].includes(user.approvalStatus)) return false;
  if (user.role === 'authority') return c.routedDepartment === user.authorityDepartment && inAuthorityArea(c, user);
  return user.role === 'volunteer';
}

export const canAccept = (c, user) => isOpenForWork(c) && !c.owner?.user && canActOn(c, user);

export const ownerLine = (c) =>
  c.owner?.name
    ? `Accepted by ${c.owner.name} · ${c.owner.role === 'authority' ? 'Authority' : `Volunteer${c.owner.kind && c.owner.kind !== 'Volunteer' ? ` (${c.owner.kind})` : ''}`}`
    : '';

export const RESOLUTION_CATEGORIES = [
  ['accepted', 'Accepted', 'Accepted, resolution not yet submitted'],
  ['resolved', 'Resolved', 'Submitted, awaiting citizen feedback'],
  ['rejected', 'Rejected', 'Resolution rejected by the citizen'],
  ['fully_resolved', 'Fully Resolved', 'Resolution accepted'],
  ['urgent_higher', 'Urgent Higher Authority', 'Timer expired, forwarded'],
];

/** Which Resolution Dashboard category a complaint is in for this responder (or '' for none). */
export function resolutionCategory(c, user) {
  const uid = String(user?.id || '');
  const mine = (c.resolutions || []).filter((r) => idOf(r.by) === uid);
  const last = mine[mine.length - 1];
  const submitted = idOf(c.resolvedBy) === uid;
  const held = isOwner(c, user) || mine.length > 0 || submitted ||
    (c.history || []).some((h) => h.type === 'accepted' && idOf(h.actor) === uid);
  if (c.status === 'verified') return submitted || (last && last.outcome !== 'rejected') ? 'fully_resolved' : '';
  if (c.status === 'fix_submitted') return submitted ? 'resolved' : '';
  if (c.forwardedToHigherAuthority) return held || (user.role === 'authority' && canActOn(c, user)) ? 'urgent_higher' : '';
  if (isOwner(c, user)) return 'accepted';
  return last?.outcome === 'rejected' ? 'rejected' : '';
}

/** The timestamps worth showing on a tile, oldest first. */
export function milestones(c) {
  const last = (type) => [...(c.history || [])].reverse().find((h) => h.type === type)?.at;
  const resolution = c.resolutions?.[c.resolutions.length - 1];
  return [
    ['Accepted', c.owner?.acceptedAt],
    ['Escalated', c.isEscalated ? c.escalatedAt : null],
    ['Resolution sent', resolution?.submittedAt || (c.status === 'fix_submitted' ? last('resolution_submitted') : null)],
    ['Rejected', resolution?.outcome === 'rejected' ? resolution.decidedAt : null],
    ['Forwarded', c.forwardedToHigherAuthority ? c.forwardedAt : null],
    ['Closed', c.status === 'verified' ? c.verifiedAt : null],
  ].filter(([, at]) => at);
}

export function getTimerInfo(c, nowMs) {
  const st = getUiState(c);
  if (st.key === 'fully_resolved') {
    return {
      tone: 'done',
      title: c.autoClosed ? 'Closed · review window ended' : 'Closed · accepted',
      detail: formatExactTime(c.verifiedAt || c.updatedAt),
      live: false,
    };
  }
  if (st.key === 'resolved') {
    const deadline = new Date(c.reviewDeadline || new Date(c.updatedAt).getTime() + 24 * HOUR).getTime();
    return {
      tone: 'run',
      label: 'Citizen review closes in · 24h limit',
      clockText: formatClock(deadline - nowMs),
      live: true,
    };
  }
  if (c.forwardedToHigherAuthority) {
    return {
      tone: 'overdue',
      title: c.emailDelivery === 'sent' ? 'Forwarded via Email · Higher Authority' : 'With Higher Authority',
      detail: `${c.forwardedToName || 'Higher Authority'} · ${formatExactTime(c.forwardedAt)}`,
      live: false,
    };
  }
  if (c.isEscalated) {
    const haDeadline = new Date(
      c.higherAuthorityDeadline ||
        new Date(c.escalatedAt || c.escalationDeadline || c.createdAt).getTime() + 72 * HOUR
    ).getTime();
    const left = haDeadline - nowMs;
    if (left <= 0) {
      return {
        tone: 'overdue',
        title: 'Escalation timer ended · Forwarding',
        detail: `Escalation window ended ${formatExactTime(haDeadline)}`,
        live: false,
      };
    }
    return {
      tone: 'run',
      label: 'Auto-forwards to Higher Authority in',
      clockText: formatClock(left),
      live: true,
    };
  }

  const deadline = new Date(c.escalationDeadline || new Date(c.createdAt).getTime() + 72 * HOUR).getTime();
  const left = deadline - nowMs;
  if (left <= 0) {
    return {
      tone: 'overdue',
      title: 'Resolution time ended · Moving to Escalation Box',
      detail: formatExactTime(deadline),
      live: false,
    };
  }
  return {
    tone: 'run',
    label: 'Resolution due in · 72h limit',
    clockText: formatClock(left),
    live: true,
  };
}

export function isCreatorOf(c, user) {
  if (!c || !user) return false;
  const uid = String(user.id || user._id || '');
  const cid = String(c.createdBy?._id || c.createdBy || '');
  return Boolean(uid && cid && uid === cid);
}

export function isParticipantOf(c, user) {
  if (!c || !user) return false;
  if (isCreatorOf(c, user)) return true;
  const uid = String(user.id || user._id || '');
  const supported = (c.supporters || []).some((s) => String(s?._id || s) === uid);
  const inThread = (c.thread || []).some((t) => String(t.author?._id || t.author || '') === uid);
  return supported || inThread;
}

const SERVER_ALERTS = {
  desk_warning: { cat: 'escalation', icon: 'clock' },
  box_warning: { cat: 'escalation', icon: 'alert' },
  resolution_rejected: { cat: 'resolution', icon: 'alert' },
  thread_message: { cat: 'mention', icon: 'people' },
};

export function buildNotifications(complaints, user, serverAlerts = []) {
  const out = serverAlerts.map((n) => ({
    key: n.key,
    complaintId: n.complaint,
    ...SERVER_ALERTS[n.type],
    title: n.title,
    text: n.text,
    time: n.createdAt,
  }));
  const alerted = new Set(serverAlerts.filter((n) => n.type === 'thread_message').map((n) => n.complaint));
  // Authorities receive only the targeted alerts created by the server.
  (user.role === 'authority' ? [] : complaints).forEach((c) => {
    const code = formatComplaintCode(c);
    if (user.role === 'citizen' && !isParticipantOf(c, user)) return;
    // Volunteers hear about escalated complaints and ones they are involved in.
    if (user.role === 'volunteer' && !c.isEscalated && !isOwner(c, user) && !isParticipantOf(c, user) && idOf(c.resolvedBy) !== String(user.id)) return;

    if (c.forwardedToHigherAuthority) {
      out.push({
        key: `${c._id}-forwarded-ha`,
        complaintId: c._id,
        cat: 'escalation',
        icon: 'mega',
        title: `Forwarded to Higher Authority · ${code}`,
        text: `${c.title} was escalated to ${c.forwardedToName || 'the higher authority'} after it was not resolved in time.`,
        time: c.forwardedAt || c.updatedAt,
      });
    }
    if (c.status === 'fix_submitted') {
      out.push({
        key: `${c._id}-review`,
        complaintId: c._id,
        cat: 'resolution',
        icon: 'check',
        title: isCreatorOf(c, user)
          ? `Review required · ${code}`
          : `Resolution submitted · ${code}`,
        text: `${c.title}. Submitted by ${c.resolvedByName || c.routedDepartment}.`,
        time: c.updatedAt,
      });
    }
    if (c.isEscalated && c.status !== 'verified') {
      out.push({
        key: `${c._id}-esc`,
        complaintId: c._id,
        cat: 'escalation',
        icon: 'alert',
        title: `Escalated to High Priority · ${code}`,
        text: `${c.title} (${c.locality}) is open in the Escalation Box.`,
        time: c.escalatedAt || c.updatedAt,
      });
    }
    if (c.status === 'verified') {
      out.push({
        key: `${c._id}-verified`,
        complaintId: c._id,
        cat: 'resolution',
        icon: 'check',
        title: `Fully Resolved · ${code}`,
        text: `${c.title} was closed as fixed.`,
        time: c.verifiedAt || c.updatedAt,
      });
    }
    const lastEntry = c.thread?.[c.thread.length - 1];
    if (!alerted.has(c._id) && lastEntry && lastEntry.authorRole !== 'system' && String(lastEntry.author || '') !== String(user.id)) {
      out.push({
        key: `${c._id}-thread-${c.thread.length}`,
        complaintId: c._id,
        cat: 'mention',
        icon: 'people',
        title: `Thread update · ${code}`,
        text: `${lastEntry.authorName}: ${lastEntry.message}`,
        time: lastEntry.createdAt || c.updatedAt,
      });
    }
  });
  const prefs = user.preferences || {};
  const wanted = { escalation: prefs.notifyEscalation, resolution: prefs.notifyResolution, mention: prefs.notifyMention };
  return out
    .filter((n) => wanted[n.cat] !== false)
    .sort((a, b) => new Date(b.time || 0) - new Date(a.time || 0));
}

export function downloadCsvReport(filename, complaints, title) {
  // Prefix formula characters so spreadsheet apps treat user text as text.
  const cell = (v) => {
    let text = String(v == null ? '' : v);
    if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
    return `"${text.replace(/"/g, '""')}"`;
  };
  const rows = [
    ['City Fix Report', title],
    ['Exported', formatExactTime(new Date())],
    [],
    [
      'Complaint ID',
      'Title',
      'Category',
      'Locality',
      'Department',
      'Status',
      'Escalated',
      'Forwarded to Higher Authority',
      'Higher Authority Email',
      'Supporters',
      'Accepted By',
      'Resolved By',
      'Registered',
    ],
    ...complaints.map((c) => [
      formatComplaintCode(c),
      c.title,
      c.category,
      c.locality,
      c.routedDepartment,
      getUiState(c).label,
      c.isEscalated ? 'Yes' : 'No',
      c.forwardedToHigherAuthority ? `Yes (${formatExactTime(c.forwardedAt)})` : 'No',
      c.forwardedToEmail || '',
      c.supporters?.length || 1,
      ownerLine(c).replace('Accepted by ', ''),
      c.resolvedByName || '',
      formatExactTime(c.createdAt),
    ]),
  ];
  const csv = rows.map((r) => r.map(cell).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export function distanceKm(a, b) {
  const rad = (d) => (d * Math.PI) / 180;
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

export function insidePolygon(point, polygon) {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i];
    const b = polygon[j];
    if (a.lat > point.lat !== b.lat > point.lat &&
        point.lng < ((b.lng - a.lng) * (point.lat - a.lat)) / (b.lat - a.lat) + a.lng) {
      inside = !inside;
    }
  }
  return inside;
}
