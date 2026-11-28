import React from 'react';
import DashIcon from './DashboardIcons';
import { formatComplaintCode, formatExactTime, getUiState } from './dashboardUtils';

/* Statistics views. Every figure comes from GET /api/analytics/dashboard (stored records). */

const SHORT = {
  'Damaged roads and potholes': 'Roads',
  'Garbage dumping and poor sanitation': 'Sanitation',
  'Waterlogging and drainage problems': 'Waterlogging',
  'Overflowing sewers and blocked drains': 'Sewers & drains',
  'Broken or uncovered manholes': 'Manholes',
  'Illegal construction and encroachment': 'Encroachment',
};
const short = (name) => SHORT[name] || name;
const initials = (name) => String(name).replace(/\(.*?\)/g, '').split(/\s+/).filter((w) => /^[A-Za-z]/.test(w) && w.toLowerCase() !== 'and').slice(0, 2).map((w) => w[0]).join('').toUpperCase();
const pct = (part, whole) => (whole ? Math.round((part / whole) * 100) : 0);
const days = (v) => (v === null || v === undefined ? '–' : `${v.toFixed(1)} days`);
const stars = (v) => (v ? `★ ${v.toFixed(1)}` : '–');
const dateLabel = (iso) => new Date(`${iso}T00:00:00`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });

const C = {
  open: '#D8BE82', progress: '#1E4A3B', pending: '#C4622D', rejected: '#8E9A93',
  urgent: '#7A2E12', review: '#E39A72', resolved: '#2E7D4F', auto: '#B9A25F', desk: '#133029', escalated: '#A34E1F',
};

export const pipeline = (n) => [
  { label: 'Open / in progress', group: 'Locality Complaint Desk', value: n.deskActive, color: C.desk },
  { label: 'Citizen review (24h)', group: 'Locality Complaint Desk', value: n.deskReview, color: C.review },
  { label: 'Pending (no resolution in 72h)', group: 'Escalation Box', value: n.boxPending, color: C.pending },
  { label: 'Rejected resolution', group: 'Escalation Box', value: n.boxRejected, color: C.rejected },
  { label: 'Citizen review (24h)', group: 'Escalation Box', value: n.boxReview, color: C.open },
  { label: 'Urgent Higher Authority', group: 'Escalation Box', value: n.urgentHigher, color: C.urgent },
  { label: 'Accepted by citizen', group: 'Closed', value: n.acceptedByCitizen, color: C.resolved },
  { label: 'Closed automatically', group: 'Closed', value: n.autoClosed, color: C.auto },
];

function Donut({ segments, total, caption }) {
  let at = 0;
  const stops = segments.filter((s) => s.value > 0).map((s) => {
    const from = at;
    at += (s.value / Math.max(1, total)) * 100;
    return `${s.color} ${from}% ${at}%`;
  });
  return (
    <div className="donut" style={{ background: `conic-gradient(${[...stops, `var(--green-soft) ${at}% 100%`].join(', ')})` }}>
      <div><b>{total}</b><span>{caption}</span></div>
    </div>
  );
}

function RateDonut({ value, caption }) {
  return (
    <div className="donut" style={{ background: `conic-gradient(#F2A77A ${value}%, rgba(255,255,255,0.16) 0)` }}>
      <div><b>{value}%</b><span>{caption}</span></div>
    </div>
  );
}

const Panel = ({ title, hint, children, className = '' }) => (
  <section className={`box pad stat-panel ${className}`}>
    <h2>{title}</h2>
    {hint && <p className="hint">{hint}</p>}
    {children}
  </section>
);

function Kpis({ items, className = '' }) {
  return (
    <div className={`stats-kpis ${className}`}>
      {items.map(([icon, value, label, tone]) => (
        <div key={label} className={`stat-card ${tone === 'alert' ? 'alert' : ''}`}>
          <span className={`s-ic ${tone ? 'o' : ''}`}><DashIcon name={icon} /></span>
          <div><b>{value}</b><span>{label}</span></div>
        </div>
      ))}
    </div>
  );
}

/** The seven lifecycle totals, identical wording on every dashboard. */
export function StatusTotals({ counts, compact = false, onSelect }) {
  const items = [
    ['total', 'Total'], ['open', 'Open'], ['inProgress', 'In Progress'], ['resolved', 'Resolved'],
    ['rejected', 'Rejected'], ['escalated', 'Escalated'], ['urgentHigher', 'Urgent Higher Authority'], ['fullyResolved', 'Fully Resolved'],
  ];
  return (
    <div className={`status-totals ${compact ? 'compact' : ''}`}>
      {items.map(([key, label]) => (
        <button key={key} type="button" className={`st-${key}`} disabled={!onSelect} onClick={() => onSelect?.(key)}>
          <b>{counts ? counts[key] : '–'}</b>
          <span>{label}</span>
        </button>
      ))}
    </div>
  );
}

function DonutPanel({ title, hint, rows, total, caption }) {
  return (
    <Panel title={title} hint={hint}>
      <div className="mix">
        <Donut segments={rows} total={total} caption={caption} />
        <ul className="mix-list">
          {rows.map((r) => (
            <li key={`${r.group || ''}${r.label}`}>
              <i style={{ background: r.color }} />
              <span>{r.group && <small>{r.group}</small>}{r.label}</span>
              <b>{r.value}</b>
              <em>{pct(r.value, total)}%</em>
            </li>
          ))}
        </ul>
      </div>
    </Panel>
  );
}

function PerDay({ title, hint, rows }) {
  const max = Math.max(1, ...rows.map((r) => r.count));
  return (
    <Panel title={title} hint={hint}>
      <div className="trend" role="img" aria-label={rows.map((r) => `${dateLabel(r.date)}: ${r.count}`).join(', ')}>
        {rows.map((r) => (
          <div key={r.date} title={`${dateLabel(r.date)}: ${r.count}`}>
            <small>{r.count}</small>
            <i style={{ height: `${(r.count / max) * 100}%` }} />
            <span>{dateLabel(r.date)}</span>
          </div>
        ))}
      </div>
    </Panel>
  );
}

const Stack = ({ parts, total }) => (
  <span className="stack">
    {parts.filter((p) => p.value > 0).map((p) => (
      <i key={p.label} title={`${p.label}: ${p.value}`} style={{ width: `${(p.value / Math.max(1, total)) * 100}%`, background: p.color }} />
    ))}
  </span>
);

const Chips = ({ parts }) => (
  <span className="chips">
    {parts.map((p) => (
      <span key={p.label}><i style={{ background: p.color }} />{p.label} <b>{p.value}</b></span>
    ))}
  </span>
);

const boxParts = (r) => [
  { label: 'In Desk', value: r.desk, color: C.desk },
  { label: 'Escalated', value: r.escalated, color: C.escalated },
  { label: 'Fully Resolved', value: r.fullyResolved, color: C.resolved },
];
const stageParts = (r) => [
  { label: 'Open', value: r.open, color: C.open },
  { label: 'In Progress', value: r.inProgress, color: C.progress },
  { label: 'Resolved', value: r.resolved, color: C.review },
  { label: 'Rejected', value: r.rejected, color: C.rejected },
  { label: 'Urgent Higher Authority', value: r.urgentHigher, color: C.urgent },
  { label: 'Fully Resolved', value: r.fullyResolved, color: C.resolved },
];

function BoxBreakdown({ title, rows, label = short }) {
  return (
    <Panel title={title} hint="In Desk · Escalated · Fully Resolved">
      {rows.length === 0 && <p className="hint">No complaints recorded yet.</p>}
      {rows.map((r) => (
        <div className="brow" key={r.name}>
          <div><strong>{label(r.name)}</strong><span className="hint">{r.total} total</span></div>
          <Stack parts={boxParts(r)} total={rows[0].total} />
          <Chips parts={boxParts(r)} />
        </div>
      ))}
    </Panel>
  );
}

function Departments({ rows, you, parts = stageParts }) {
  return (
    <Panel title="Department Performance" hint="Where each department’s complaints stand">
      {rows.length === 0 && <p className="hint">No complaints recorded yet.</p>}
      <div className="dept-grid">
        {rows.map((r) => (
          <article key={r.name} className={`dept ${you === r.name ? 'you' : ''}`}>
            <header>
              <span className="av-btn dept-av">{initials(r.name)}</span>
              <strong>{r.name} {you === r.name && <span className="badge b-ok">You</span>}</strong>
              <span className="n"><b>{r.total}</b><small>reports</small></span>
            </header>
            <Stack parts={parts(r)} total={r.total} />
            <Chips parts={parts(r).filter((p) => p.value > 0)} />
            <footer><span>Fully resolved rate</span><span className="badge b-soft">{r.resolvedPct}%</span></footer>
          </article>
        ))}
      </div>
    </Panel>
  );
}

const KIND_META = {
  Authority: ['bldg', 'Authorities'], Volunteer: ['user', 'Volunteers'], NGO: ['people', 'NGOs'], Brand: ['shield', 'Brands'],
};

function Contributors({ rows }) {
  if (!rows.length) return <p className="hint">No complaints have been taken up yet.</p>;
  return (
    <div className="table-wrap">
      <table className="stat-table">
        <thead><tr><th>Name</th><th>Type</th><th>Taken up</th><th>Submitted</th><th>Resolved</th><th>In review</th><th>Rejected</th><th>Avg. rating here</th></tr></thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={`${r.name}-${i}`}>
              <td><span className="rank">{i + 1}</span> {r.name} {r.you && <span className="badge b-ok">You</span>}</td>
              <td><span className="badge b-prog">{r.kind}</span></td>
              <td>{r.takenUp}</td><td>{r.submitted}</td><td><b>{r.resolved}</b></td><td>{r.inReview}</td><td>{r.rejected}</td><td>{stars(r.rating)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ResponderWork({ stats, detailed }) {
  const community = stats.groups.filter((g) => g.kind !== 'Authority');
  const authority = stats.groups.find((g) => g.kind === 'Authority');
  const communityResolved = community.reduce((a, g) => a + g.resolved, 0);
  const total = communityResolved + authority.resolved;
  const shown = detailed ? stats.groups : community;
  return (
    <Panel
      title="Work by Volunteers, NGOs and Brands"
      hint={`${communityResolved} of ${total} responder resolutions were by community responders. Authorities resolved ${authority.resolved}.`}
    >
      <div className="split">
        <Stack total={total} parts={[{ label: 'Community', value: communityResolved, color: C.pending }, { label: 'Authorities', value: authority.resolved, color: C.desk }]} />
        <div><span><b>{pct(communityResolved, total)}%</b> Community responders</span><span>Authorities <b>{pct(authority.resolved, total)}%</b></span></div>
      </div>
      <div className="group-grid">
        {shown.map((g) => (
          <article key={g.kind} className={`group g-${g.kind.toLowerCase()}`}>
            <header><span className="s-ic"><DashIcon name={KIND_META[g.kind][0]} /></span><strong>{KIND_META[g.kind][1]}</strong></header>
            <b className="big">{g.resolved}</b>
            <span>resolved · {g.share}% of all resolved</span>
            <dl>
              <div><dt>Taken up</dt><dd>{g.takenUp}</dd></div>
              <div><dt>In review</dt><dd>{g.inReview}</dd></div>
              <div><dt>Rejected</dt><dd>{g.rejected}</dd></div>
              <div><dt>Rating</dt><dd>{stars(g.rating)}</dd></div>
            </dl>
          </article>
        ))}
      </div>
      {detailed && (
        <>
          <h3>Group comparison</h3>
          <div className="table-wrap">
            <table className="stat-table">
              <thead><tr><th>Group</th><th>Taken up</th><th>Submitted</th><th>Resolved</th><th>In review</th><th>Rejected</th><th>Share</th><th>Avg. time</th><th>Avg. rating</th></tr></thead>
              <tbody>
                {stats.groups.map((g) => (
                  <tr key={g.kind}>
                    <td><span className="badge b-soft">{KIND_META[g.kind][1]}</span></td>
                    <td>{g.takenUp}</td><td>{g.submitted}</td><td><b>{g.resolved}</b></td><td>{g.inReview}</td><td>{g.rejected}</td>
                    <td>{g.share}%</td><td>{days(g.avgDays)}</td><td>{stars(g.rating)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      <h3>Individual contributors</h3>
      <Contributors rows={detailed ? stats.contributors : stats.contributors.filter((c) => c.kind !== 'Authority')} />
    </Panel>
  );
}

function Holders({ holders, title, hint }) {
  return (
    <Panel title={title} hint={hint}>
      <div className="holder-grid">
        {holders.rows.map((h) => (
          <article key={h.kind}>
            <b>{h.count}</b>
            <strong>{h.kind === 'Awaiting' ? 'Awaiting acceptance' : `Accepted by ${h.kind}`}</strong>
            <span className="bar"><i style={{ width: `${h.share}%` }} /></span>
            <small>{h.share}% of the box</small>
          </article>
        ))}
      </div>
    </Panel>
  );
}

const Actions = ({ onExport }) => (
  <div className="stat-actions">
    <button type="button" className="btn line-l small" onClick={() => window.print()}>Print</button>
    <button type="button" className="btn line-l small" onClick={onExport}>Export CSV</button>
  </div>
);

/** Citizen "Locality Statistics" (also used for the administrator's city view). */
export function LocalityStats({ stats, label, onExport }) {
  const n = stats.counts;
  return (
    <>
      <div className="stats-hero-strip">
        <div><h2>{label} · Civic Performance</h2><p>Real-time grievance resolution metrics and department accountability.</p></div>
        <span className="badge b-neutral on-dark">{n.total} Recorded Cases</span>
        <Actions onExport={onExport} />
      </div>
      <section className="rate-card">
        <h2>Resolution Rate</h2>
        <RateDonut value={stats.resolutionPct} caption="resolved" />
        <p>{n.fullyResolved} of {n.total} reports are fully resolved</p>
      </section>
      <StatusTotals counts={n} />
      <Kpis className="three" items={[
        ['clip', n.total, 'Total Reports'],
        ['target', n.deskActive, 'Active Issues'],
        ['clock', n.boxPending, 'Pending', 'warn'],
        ['close', n.boxRejected, 'Rejected Resolution'],
        ['bell', n.urgentHigher, 'Urgent Higher Authority', 'alert'],
        ['search', n.resolved, 'Awaiting Review', 'warn'],
        ['check', n.fullyResolved, 'Fully Resolved'],
        ['chart', days(stats.avgResolutionDays), 'Avg. Resolution'],
        ['user', stats.satisfactionPct === null ? '–' : `${stats.satisfactionPct}%`, 'Resident Satisfaction'],
      ]} />
      <DonutPanel
        title="Resolution Pipeline Mix" hint="Distribution across current lifecycle stages" total={n.total} caption="reports"
        rows={[
          { label: 'Open / In Progress (Locality Desk)', value: n.deskActive, color: C.open },
          { label: 'Pending', value: n.boxPending, color: C.pending },
          { label: 'Rejected Resolution', value: n.boxRejected, color: C.rejected },
          { label: 'Urgent Higher Authority', value: n.urgentHigher, color: C.urgent },
          { label: 'Awaiting review', value: n.resolved, color: C.review },
          { label: 'Fully Resolved', value: n.fullyResolved, color: C.resolved },
        ]}
      />
      <Panel title="Issues by Category" hint="Most reported first">
        {stats.categories.map((r, i) => (
          <div className="catrow wide" key={r.name}>
            <span>{short(r.name)}</span>
            <span className="bar"><i style={{ width: `${pct(r.total, stats.categories[0].total)}%`, background: [C.pending, C.desk, C.resolved, C.open][i % 4] }} /></span>
            <strong>{r.total}</strong>
            <em className="hint">{pct(r.total, n.total)}%</em>
          </div>
        ))}
      </Panel>
      <Departments rows={stats.departments} />
      <ResponderWork stats={stats} />
      <PerDay title="Complaints received per day" hint="Last 14 days, newest on the right" rows={stats.daily} />
    </>
  );
}

/** Authority "Area Statistics". */
export function AreaStats({ stats, label, department, onExport }) {
  const n = stats.counts;
  return (
    <>
      <div className="stats-hero-strip">
        <div><h2>{label} · Civic Performance</h2><p>All figures cover complaints inside your assigned area.</p></div>
        <Actions onExport={onExport} />
      </div>
      <div className="hero-pair">
        <section className="big-card">
          <small>Total complaints received</small>
          <b>{n.total}</b>
          <span>{n.deskActive + n.deskReview} in the Locality Complaint Desk · {n.escalated} in the Escalation Box · {n.fullyResolved} fully resolved</span>
        </section>
        <section className="rate-card side">
          <RateDonut value={stats.resolutionPct} caption="resolved" />
          <div><h2>Resolution rate</h2><p>{n.fullyResolved} of {n.total} complaints are fully resolved</p></div>
        </section>
      </div>
      <StatusTotals counts={n} />
      <Kpis className="four" items={[
        ['plus', stats.last24h, 'Received in last 24 hours'],
        ['clip', stats.last7d, 'Received in last 7 days'],
        ['clock', stats.stillOpen, 'Still open now', 'warn'],
        ['check', n.fullyResolved, 'Fully Resolved'],
        ['alert', n.urgentHigher, 'Urgent Higher Authority', 'alert'],
        ['chart', days(stats.avgResolutionDays), 'Avg. resolution time'],
        ['shield', `${stats.acceptedPct}%`, 'Resolutions accepted'],
        ['user', stats.yourRating ? `${stats.yourRating.toFixed(1)} / 5` : '–', 'Your citizen rating', 'warn'],
      ]} />
      <PerDay title="Complaints received per day" hint="Newest day on the right" rows={stats.daily} />
      <DonutPanel title="Where complaints stand now" hint="Every complaint by box and stage" rows={pipeline(n)} total={n.total} caption="complaints" />
      <ResponderWork stats={stats} detailed />
      <Holders holders={stats.holders} title="Escalation Acceptance Breakdown" hint={`Who has taken up the ${stats.holders.total} complaints in the Escalation Box`} />
      <BoxBreakdown title="By Category" rows={stats.categories} />
      <BoxBreakdown title="By Locality" rows={stats.places} label={(v) => v} />
      <Departments rows={stats.departments} you={department} parts={boxParts} />
    </>
  );
}

const RECORD_STATES = {
  inProgress: ['In progress', '#C4622D'], review: ['Under citizen review', '#E39A72'],
  rejected: ['Rejected, back in Escalation Box', '#8E9A93'], urgent: ['Urgent Higher Authority', '#7A2E12'],
  closedAccepted: ['Closed, accepted by citizen', '#2E7D4F'], closedAuto: ['Closed automatically', '#D8BE82'],
  released: ['Claim ended', '#C9D2CC'],
};

/** Volunteer / NGO / Brand "My Statistics". */
export function VolunteerStats({ stats, name, subtitle, onExport, onOpen }) {
  const s = stats.states;
  return (
    <>
      <div className="stats-hero-strip">
        <div>
          <p className="eyebrow">My statistics</p>
          <h2>{name}</h2>
          <p>{subtitle} · as on {formatExactTime(new Date())}</p>
        </div>
        <Actions onExport={onExport} />
      </div>
      <div className="hero-pair">
        <section className="big-card">
          <small>Complaints you have taken up</small>
          <b>{stats.takenUp}</b>
          <span>{stats.closed} closed with your resolution</span>
        </section>
        <section className="box pad close-rate">
          <div className="donut" style={{ background: `conic-gradient(#F2A77A ${stats.closureRate}%, var(--green-soft) 0)` }}>
            <div><b>{stats.closureRate}%</b><span>closed</span></div>
          </div>
          <div><h2>Closure rate</h2><p className="hint">{stats.closed} of {stats.takenUp} complaints you took up are closed with your resolution</p></div>
        </section>
      </div>
      <Kpis className="four" items={[
        ['clock', s.inProgress + s.urgent, 'In progress, including urgent', 'warn'],
        ['shield', s.review, 'Under citizen review'],
        ['check', stats.closed, 'Closed'],
        ['alert', s.rejected, 'Rejected resolutions', 'alert'],
        ['alert', s.urgent, 'Urgent Higher Authority', 'alert'],
        ['chart', days(stats.avgResolutionDays), 'Avg. time to resolve'],
        ['people', `${stats.acceptedPct}%`, 'Accepted by citizens'],
        ['star', stats.rating ? `${stats.rating.toFixed(1)} / 5` : '–', 'Rating on these fixes', 'warn'],
      ]} />
      <PerDay title="Resolutions submitted per day" hint="Last 14 days, newest on the right" rows={stats.daily} />
      <DonutPanel
        title="Where your complaints stand" hint="Current stage of each complaint you took up" total={stats.takenUp} caption="complaints"
        rows={Object.entries(RECORD_STATES).filter(([k]) => k !== 'released' || s.released).map(([k, [label, color]]) => ({ label, color, value: s[k] }))}
      />
      <Holders holders={stats.holders} title="Escalation box overview" hint={`Who currently holds the ${stats.holders.total} complaints in the Escalation Box. Only one participant can hold a complaint at a time.`} />
      <Panel title="By category">
        <div className="cat-grid">
          {stats.categories.length === 0 && <p className="hint">Nothing taken up yet.</p>}
          {stats.categories.map((c) => (
            <div key={c.name}>
              <div><strong>{short(c.name)}</strong><small>{c.closed} / {c.total} closed</small></div>
              <span className="bar"><i style={{ width: `${pct(c.closed, c.total)}%` }} /></span>
            </div>
          ))}
        </div>
      </Panel>
      <Panel title="Your complaint record">
        {stats.record.length === 0 ? <p className="hint">No records yet.</p> : (
          <div className="table-wrap">
            <table className="stat-table">
              <thead><tr><th>Complaint ID</th><th>Title</th><th>Status</th><th>Taken up on</th><th>Resolution sent</th><th>Rating</th></tr></thead>
              <tbody>
                {stats.record.map((r) => {
                  const ui = getUiState(r, 'volunteer');
                  return (
                    <tr key={r._id}>
                      <td><button type="button" className="barlink" onClick={() => onOpen(r._id)}>{formatComplaintCode(r)}</button></td>
                      <td>{r.title}</td>
                      <td><span className={`badge ${ui.badgeClass}`}>{ui.label}</span></td>
                      <td>{r.takenAt ? formatExactTime(r.takenAt) : '–'}</td>
                      <td>{r.submittedAt ? formatExactTime(r.submittedAt) : '–'}</td>
                      <td>{r.rating ? `★ ${r.rating}` : '–'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </>
  );
}
