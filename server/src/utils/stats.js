/** Dashboard statistics, calculated from stored complaint records. Days follow Indian Standard Time. */
import { describeLifecycle, sameId, HOUR } from './lifecycle.js';

const DAY = 24 * HOUR;
const IST = 5.5 * HOUR;
const KINDS = ['Authority', 'Volunteer', 'NGO', 'Brand'];

const dayKey = (value) => new Date(new Date(value).getTime() + IST).toISOString().slice(0, 10);
const average = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : null);
const percent = (part, whole) => (whole ? Math.round((part / whole) * 100) : 0);
const round1 = (n) => (n === null ? null : Math.round(n * 10) / 10);

const daily = (dates, now, days = 14) => {
  const rows = Array.from({ length: days }, (_, i) => ({ date: dayKey(now - (days - 1 - i) * DAY), count: 0 }));
  const byKey = new Map(rows.map((r) => [r.date, r]));
  dates.forEach((d) => { const row = byKey.get(dayKey(d)); if (row) row.count += 1; });
  return rows;
};

/** Stored resolutions, plus the one implied by records that predate resolution history. */
const resolutionsOf = (c) => {
  if (c.resolutions?.length) return c.resolutions;
  if (!c.resolvedByType) return [];
  return [{
    by: c.resolvedBy, name: c.resolvedByName, role: c.resolvedByType,
    kind: c.resolvedByType === 'authority' ? 'Authority' : /\((NGO|Brand)\)/.exec(c.resolvedByName || '')?.[1] || 'Volunteer',
    submittedAt: c.afterPhotos?.at(-1)?.uploadedAt || c.verifiedAt || c.updatedAt,
    outcome: c.status === 'verified' ? (c.autoClosed ? 'auto_closed' : 'accepted') : 'pending',
    decidedAt: c.verifiedAt || null, rating: c.rating?.stars || null,
  }];
};

const counts = (items) => {
  const out = {
    total: items.length, open: 0, inProgress: 0, resolved: 0, rejected: 0, urgentHigher: 0, fullyResolved: 0,
    escalated: 0, deskActive: 0, deskReview: 0, boxPending: 0, boxRejected: 0, acceptedByCitizen: 0, autoClosed: 0,
  };
  const names = { open: 'open', in_progress: 'inProgress', resolved: 'resolved', rejected: 'rejected', urgent_higher: 'urgentHigher', fully_resolved: 'fullyResolved' };
  for (const { c, life } of items) {
    out[names[life.stage]] += 1;
    if (life.inBox) out.escalated += 1;
    if (life.stage === 'fully_resolved') out[c.autoClosed ? 'autoClosed' : 'acceptedByCitizen'] += 1;
    else if (!life.inBox) out[life.stage === 'resolved' ? 'deskReview' : 'deskActive'] += 1;
    else if (life.stage === 'rejected') out.boxRejected += 1;
    else if (['open', 'in_progress'].includes(life.stage)) out.boxPending += 1;
  }
  out.boxReview = out.escalated - out.boxPending - out.boxRejected - out.urgentHigher;
  return out;
};

const breakdown = (items, keyOf) => {
  const groups = new Map();
  for (const item of items) {
    const key = keyOf(item.c);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }
  return [...groups.entries()].map(([name, list]) => {
    const n = counts(list);
    return {
      name, ...n,
      desk: n.deskActive + n.deskReview,
      resolvedPct: percent(n.fullyResolved, n.total),
    };
  }).sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
};

/** One row per person who ever accepted or resolved one of these complaints. */
const contributions = (items) => {
  const people = new Map();
  const person = (id, name, kind) => {
    const key = id ? String(id) : `name:${name}`;
    if (!people.has(key)) {
      people.set(key, { id: key, name, kind: KINDS.includes(kind) ? kind : 'Volunteer', taken: new Set(), submitted: 0, resolved: 0, inReview: 0, rejected: 0, days: [], ratings: [] });
    }
    return people.get(key);
  };
  for (const { c } of items) {
    const code = String(c._id);
    for (const e of c.audit || []) if (e.type === 'accepted') person(e.actor, e.actorName, e.actorKind).taken.add(code);
    if (c.owner?.user) person(c.owner.user, c.owner.name, c.owner.kind).taken.add(code);
    for (const r of resolutionsOf(c)) {
      const p = person(r.by, r.name, r.kind);
      p.taken.add(code);
      p.submitted += 1;
      if (r.outcome === 'rejected') p.rejected += 1;
      else if (r.outcome === 'pending') p.inReview += 1;
      else {
        p.resolved += 1;
        p.days.push((new Date(r.decidedAt || c.verifiedAt) - new Date(c.createdAt)) / DAY);
        const stars = r.rating || c.rating?.stars;
        if (stars) p.ratings.push(stars);
      }
    }
  }
  return [...people.values()].map(({ taken, ...p }) => ({ ...p, takenUp: taken.size }));
};

const groupSummary = (people) => {
  const totalResolved = people.reduce((a, p) => a + p.resolved, 0);
  return KINDS.map((kind) => {
    const members = people.filter((p) => p.kind === kind);
    const sum = (key) => members.reduce((a, p) => a + p[key], 0);
    return {
      kind, contributors: members.length, takenUp: sum('takenUp'), submitted: sum('submitted'), resolved: sum('resolved'),
      inReview: sum('inReview'), rejected: sum('rejected'), share: percent(sum('resolved'), totalResolved),
      avgDays: round1(average(members.flatMap((p) => p.days))), rating: round1(average(members.flatMap((p) => p.ratings))),
    };
  });
};

const publicPeople = (people, viewerId) =>
  people
    .map(({ days, ratings, id, ...p }) => ({ ...p, you: id === viewerId, rating: round1(average(ratings)) }))
    .sort((a, b) => b.resolved - a.resolved || b.submitted - a.submitted || b.takenUp - a.takenUp)
    .slice(0, 15);

const holders = (items) => {
  const box = items.filter((i) => i.life.inBox);
  const rows = [...KINDS, 'Awaiting'].map((kind) => ({
    kind, count: box.filter(({ c }) => (c.owner?.kind || (c.status === 'fix_submitted' ? resolutionsOf(c).at(-1)?.kind : null) || 'Awaiting') === kind).length,
  }));
  return { total: box.length, rows: rows.map((r) => ({ ...r, share: percent(r.count, box.length) })) };
};

const outcomes = (list) => {
  const accepted = list.filter((r) => ['accepted', 'auto_closed'].includes(r.outcome)).length;
  const rejected = list.filter((r) => r.outcome === 'rejected').length;
  return percent(accepted, accepted + rejected);
};

/** Statistics for a set of complaints (a locality, an authority's area or the city). */
export const areaStats = (complaints, viewer, now = Date.now()) => {
  const items = complaints.map((c) => ({ c, life: describeLifecycle(c, now) }));
  const n = counts(items);
  const people = contributions(items);
  const closed = complaints.filter((c) => c.status === 'verified' && c.verifiedAt);
  const stars = complaints.map((c) => c.rating?.stars).filter(Boolean);
  const mine = people.find((p) => p.id === String(viewer?._id));
  // Authority rating: ratings on fixes from the viewer's own department.
  const departmentStars = viewer?.role === 'authority'
    ? complaints.filter((c) => c.routedDepartment === viewer.authorityDepartment && c.resolvedByType === 'authority').map((c) => c.rating?.stars).filter(Boolean)
    : [];
  const sameLocality = new Set(complaints.map((c) => String(c.locality).toLowerCase())).size <= 1;
  return {
    counts: n,
    resolutionPct: percent(n.fullyResolved, n.total),
    stillOpen: n.total - n.fullyResolved,
    last24h: complaints.filter((c) => now - new Date(c.createdAt) <= DAY).length,
    last7d: complaints.filter((c) => now - new Date(c.createdAt) <= 7 * DAY).length,
    avgResolutionDays: round1(average(closed.map((c) => (new Date(c.verifiedAt) - new Date(c.createdAt)) / DAY))),
    acceptedPct: outcomes(complaints.flatMap(resolutionsOf)),
    satisfactionPct: stars.length ? Math.round((average(stars) / 5) * 100) : null,
    yourRating: round1(average(departmentStars.length ? departmentStars : mine?.ratings || [])),
    daily: daily(complaints.map((c) => c.createdAt), now),
    categories: breakdown(items, (c) => c.category),
    // Within one locality, break down by landmark so the panel stays informative.
    places: breakdown(items, (c) => (sameLocality ? c.landmark?.trim() || c.locality : c.locality)).slice(0, 10),
    departments: breakdown(items, (c) => c.routedDepartment),
    groups: groupSummary(people),
    contributors: publicPeople(people, String(viewer?._id)),
    holders: holders(items),
  };
};

/** "My Statistics" for a volunteer, NGO or Brand: complaints they have taken up. */
export const personalStats = (complaints, viewer, now = Date.now()) => {
  const uid = String(viewer._id);
  const rows = complaints.map((c) => {
    const submissions = resolutionsOf(c).filter((r) => sameId(r.by, uid));
    const holding = sameId(c.owner?.user, uid);
    const taken = (c.audit || []).find((e) => e.type === 'accepted' && sameId(e.actor, uid));
    if (!holding && !submissions.length && !taken) return null;
    const life = describeLifecycle(c, now);
    const last = submissions.at(-1);
    let state = 'released';
    if (c.status === 'verified' && last && last.outcome !== 'rejected') state = c.autoClosed ? 'closedAuto' : 'closedAccepted';
    else if (c.status === 'fix_submitted' && last?.outcome === 'pending') state = 'review';
    else if (c.status !== 'verified' && c.forwardedToHigherAuthority) state = 'urgent';
    else if (c.status !== 'verified' && last?.outcome === 'rejected') state = 'rejected';
    else if (holding) state = 'inProgress';
    return { c, life, submissions, state, takenAt: taken?.at || c.owner?.acceptedAt || last?.submittedAt, last };
  }).filter(Boolean);

  const submissions = rows.flatMap((r) => r.submissions);
  const closed = rows.filter((r) => r.state.startsWith('closed'));
  const states = ['inProgress', 'review', 'rejected', 'urgent', 'closedAccepted', 'closedAuto', 'released'];
  const stateCounts = Object.fromEntries(states.map((s) => [s, rows.filter((r) => r.state === s).length]));
  const categories = new Map();
  for (const r of rows) {
    const row = categories.get(r.c.category) || { name: r.c.category, total: 0, closed: 0 };
    row.total += 1;
    if (r.state.startsWith('closed')) row.closed += 1;
    categories.set(r.c.category, row);
  }
  const people = contributions(complaints.map((c) => ({ c })));
  const me = people.find((p) => p.id === uid);
  return {
    takenUp: rows.length,
    closureRate: percent(closed.length, rows.length),
    closed: closed.length,
    states: stateCounts,
    avgResolutionDays: round1(average(me?.days || [])),
    acceptedPct: outcomes(submissions),
    rating: round1(average(me?.ratings || [])),
    daily: daily(submissions.map((r) => r.submittedAt), now),
    categories: [...categories.values()].sort((a, b) => b.total - a.total),
    holders: holders(complaints.map((c) => ({ c, life: describeLifecycle(c, now) }))),
    record: rows
      .sort((a, b) => new Date(b.takenAt || 0) - new Date(a.takenAt || 0))
      .slice(0, 100)
      .map((r) => ({
        _id: r.c._id, title: r.c.title, locality: r.c.locality, createdAt: r.c.createdAt, state: r.state, lifecycle: r.life,
        takenAt: r.takenAt, submittedAt: r.last?.submittedAt || null, rating: r.last?.rating || (r.state.startsWith('closed') ? r.c.rating?.stars : null) || null,
      })),
  };
};
