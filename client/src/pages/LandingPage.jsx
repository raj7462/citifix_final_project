import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../services/api';
import { useAuth } from '../context/AuthContext';
import { FaInstagram, FaXTwitter, FaFacebookF, FaLinkedinIn } from 'react-icons/fa6';

const TEAM_MEMBERS = [
  { initials: 'YP', name: 'Yogendra Prasad' },
  { initials: 'AH', name: 'Aanchal Hooda' },
  { initials: 'RR', name: 'Raj Raushan' },
  { initials: 'A', name: 'Akashdeep' },
  { initials: 'HK', name: 'Hargun Kaur' },
];

export default function LandingPage({ onOpenRegister, onOpenReportIssue }) {
  const { user } = useAuth();
  const [stats, setStats] = useState(null);
  const [leaderboard, setLeaderboard] = useState([]);
  const [partners, setPartners] = useState([]);

  useEffect(() => {
    api
      .get('/analytics/stats')
      .then((res) => {
        if (res.data?.stats) {
          setStats(res.data.stats);
        }
      })
      .catch(() => {});

    api
      .get('/analytics/leaderboard')
      .then((res) => {
        if (res.data?.leaderboard) {
          setLeaderboard(res.data.leaderboard.slice(0, 5));
        }
      })
      .catch(() => {});

    api
      .get('/analytics/partners')
      .then((res) => {
        if (res.data?.partners?.length) {
          const mapped = res.data.partners.map((p) => ({
            type: p.volunteerType || 'NGO',
            name: p.organizationName || p.username,
          }));
          setPartners(mapped);
        }
      })
      .catch(() => {});
  }, []);

  const maxResolved = leaderboard[0]?.resolvedCount || 1;
  const userLocality = (user?.primaryLocality || 'Rohini').toLowerCase();

  return (
    <main id="top">
      {/* HERO */}
      <section className="hero">
        <div className="wrap">
          <div>
            <p className="eyebrow">Citizen Grievance Portal</p>
            <h1>
              Together, we can make our cities <em>cleaner, safer</em> and better.
            </h1>
            <p className="intro">
              Every neighbourhood deserves clean surroundings, safe public spaces and civic facilities that work properly. City Fix brings citizens, government authorities, NGOs and volunteers onto one platform. Report an issue with a photo, watch it reach the right department, and see it through to a verified fix.
            </p>
            <div className="pills">
              <span className="pill">Photo-first reporting</span>
              <span className="pill">Auto-routed to the right authority</span>
              <span className="pill o">Escalated if ignored</span>
              <span className="pill">Closed only when the citizen agrees</span>
            </div>
            <div className="cta-row">
              {user ? (
                <Link className="btn" to={user.role === 'admin' ? '/admin' : '/dashboard'}>
                  {user.role === 'admin' ? 'Open Admin Console' : 'Go to Your Workspace'}
                </Link>
              ) : (
                <button className="btn" type="button" onClick={onOpenRegister}>
                  Register to file a complaint
                </button>
              )}
              <a className="btn ghost" href="#how">
                See how it works
              </a>
              <a className="btn ghost" href="#features">
                Explore features
              </a>
            </div>
            {!user && (
              <p className="admin-entry">
                City Fix administrator? <Link to="/admin/login">Admin Login →</Link>
              </p>
            )}
          </div>

          {/* Interactive Phone Mockup */}
          <div className="stage" aria-label="Preview of a complaint in City Fix">
            <div className="float a">
              Auto-routed<small>by tag and GPS</small>
            </div>
            <div className="phone">
              <div className="ph-top">
                <span>City Fix</span>
                <span>Live PWA</span>
              </div>
              <div className="shot">
                <svg viewBox="0 0 320 190" role="img" aria-label="Illustration of a pothole on a road">
                  <rect width="320" height="190" fill="#DCE6DD" />
                  <rect y="0" width="320" height="70" fill="#C9D9CE" />
                  <path d="M0 70h320v120H0z" fill="#5C6A62" />
                  <path d="M0 190 120 70M320 190 200 70" stroke="#E9EFEA" strokeWidth="3" strokeDasharray="14 12" />
                  <path d="M160 74v116" stroke="#F2C94C" strokeWidth="3" strokeDasharray="12 12" />
                  <ellipse cx="150" cy="150" rx="46" ry="15" fill="#2D3832" />
                  <ellipse cx="150" cy="147" rx="38" ry="11" fill="#1B241F" />
                  <rect x="24" y="22" width="26" height="48" fill="#123129" />
                  <rect x="56" y="34" width="22" height="36" fill="#1E4A3B" />
                  <rect x="238" y="28" width="30" height="42" fill="#C4622D" />
                  <circle cx="292" cy="52" r="14" fill="#1E4A3B" />
                </svg>
                <span className="gps">
                  <i></i>Rohini, Delhi
                </span>
                <span className="stamp">24 Nov 2026 · 10:42 AM</span>
              </div>
              <div className="ph-body">
                <h4 style={{ fontSize: '17px' }}>Deep pothole on the main road</h4>
                <div className="tags">
                  <span className="tag">Roads and Potholes</span>
                  <span className="tag o">GPS verified</span>
                </div>
                <div className="track">
                  <div className="done">
                    <b>&#10003;</b>Reported
                  </div>
                  <div className="done">
                    <b>&#10003;</b>Accepted
                  </div>
                  <div className="now">
                    <b>3</b>Fixed
                  </div>
                  <div>
                    <b>4</b>Verified
                  </div>
                </div>
                <div className="ph-timer">
                  <div>
                    <b style={{ display: 'block', color: 'var(--green)' }}>Escalation timer running</b>
                    <span style={{ color: 'var(--muted)' }}>Goes high priority if not resolved</span>
                  </div>
                </div>
              </div>
            </div>
            <div className="float b">
              Citizen verifies<small>accept or reject the fix</small>
            </div>
          </div>
        </div>
      </section>

      {/* ONE-LINE PITCH */}
      <section className="pitch">
        <div className="wrap">
          <p className="eyebrow">The one-line pitch</p>
          <blockquote>
            The problem isn&apos;t reporting. <span>It&apos;s accountability after reporting.</span>
          </blockquote>
          <p>
            Most platforms stop at &ldquo;complaint received&rdquo;. City Fix keeps going: every complaint is accepted or rejected, every fix is checked by the citizen, and a complaint that stalls is escalated for everyone to see.
          </p>
        </div>
      </section>

      {/* ABOUT */}
      <section className="about" id="about">
        <div className="wrap">
          <div className="logo-card">
            <img src="/logo.jpg" alt="City Fix logo" />
          </div>
          <div>
            <p className="eyebrow">About the portal</p>
            <h2>What is the Citizen Grievance Portal?</h2>
            <p className="lede">
              City Fix helps citizens bring local civic problems to the attention of the responsible authorities, and follow them to the end. It supports communication, coordination and updates, and gives NGOs and volunteers a way to support suitable community-improvement efforts. It is planned for use across India, in every city and locality.
            </p>
            <div className="does-grid">
              <div className="does">
                <span className="t yes">What it does</span>
                <h3 style={{ fontSize: '20px', marginBottom: '6px' }}>Connects people with the right authority</h3>
                <p style={{ color: 'var(--muted)', fontSize: '16px' }}>
                  Citizens report, authorities respond, and volunteers help where permitted, all on one shared complaint record.
                </p>
              </div>
              <div className="does">
                <span className="t no">What it does not do</span>
                <h3 style={{ fontSize: '20px', marginBottom: '6px' }}>It does not repair anything itself</h3>
                <p style={{ color: 'var(--muted)', fontSize: '16px' }}>
                  Roads, drains and public spaces stay the responsibility of the relevant departments and organisations.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* PROBLEMS */}
      <section className="dark" id="problems">
        <div className="wrap">
          <p className="eyebrow">Problems we want to address</p>
          <h2>Small problems in our streets deserve attention.</h2>
          <p className="lede">
            From potholes to garbage dumping, waterlogging and blocked drains, civic problems affect everyday life. City Fix makes it simple to report them and put them in front of the relevant department.
          </p>
          <div className="issue-grid">
            <div className="issue">
              <svg viewBox="0 0 24 24">
                <path d="M7 21 10 3M17 21 14 3M12 6v2M12 11v2M12 16v2" />
              </svg>
              <span>Damaged roads and potholes</span>
            </div>
            <div className="issue">
              <svg viewBox="0 0 24 24">
                <path d="M5 7h14l-1.2 13H6.2L5 7ZM3.5 7h17M9 7V4h6v3M10 11v6M14 11v6" />
              </svg>
              <span>Garbage dumping and poor sanitation</span>
            </div>
            <div className="issue">
              <svg viewBox="0 0 24 24">
                <path d="M12 3c-2 3-3 4.2-3 6a3 3 0 0 0 6 0c0-1.8-1-3-3-6ZM3 15c2-2 3-2 5 0s3 2 5 0 3-2 5 0M3 20c2-2 3-2 5 0s3 2 5 0 3-2 5 0" />
              </svg>
              <span>Waterlogging and drainage problems</span>
            </div>
            <div className="issue">
              <svg viewBox="0 0 24 24">
                <circle cx="12" cy="12" r="8.5" />
                <path d="M7.5 9h9M7 12h10M7.5 15h9" />
              </svg>
              <span>Overflowing sewers and blocked drains</span>
            </div>
            <div className="issue">
              <svg viewBox="0 0 24 24">
                <circle cx="12" cy="12" r="8.5" />
                <path d="m10 3.6 2.5 5-2.2 3.2 3 3-1.3 5.5" />
              </svg>
              <span>Broken or uncovered manholes</span>
            </div>
            <div className="issue">
              <svg viewBox="0 0 24 24">
                <path d="M5 20V9.5L12 4l7 5.5V20M3.5 20h17M10 20v-6h4v6" />
              </svg>
              <span>Illegal construction and encroachment</span>
            </div>
          </div>
        </div>
      </section>

      {/* HOW IT WORKS */}
      <section id="how">
        <div className="wrap">
          <p className="eyebrow">How it works</p>
          <h2>From a photo on your phone to a verified fix.</h2>
          <p className="lede">Five steps, and the citizen stays in the loop for all of them.</p>
          <ol className="flow">
            <li>
              <h3>Click a photo and report</h3>
              <p>
                Take a picture of the problem. It carries the date and time, and you add a short description and tags. Your GPS location fills in automatically, so you can report any spot in the city, not only your own locality.
              </p>
            </li>
            <li>
              <h3>Check for the same complaint</h3>
              <p>
                While you post, similar complaints with matching tags or descriptions appear. If yours is already filed, add your photos and details to its thread instead of creating a duplicate.
              </p>
            </li>
            <li>
              <h3>Routed to the right authority</h3>
              <p>
                Your tags and the complaint location send it to the responsible department. The authority accepts or rejects it, and its response appears inside the complaint.
              </p>
            </li>
            <li>
              <h3>Review the fix</h3>
              <p>
                When the work is done, the worker uploads an after photo. You accept or reject it, so a complaint closes only when the person who raised it is satisfied.
              </p>
            </li>
            <li className="alert">
              <h3>Escalated if it stalls</h3>
              <p>
                Every complaint has a built-in timer. If no resolution is submitted for your review in time, it is escalated: high priority for authorities, and open to volunteers, NGOs and brands.
              </p>
            </li>
          </ol>
          <p className="note">
            <strong>To file a complaint, you first need to register.</strong> Registration takes a minute: choose your role and your primary locality. After that you can report problems from anywhere in the city.
          </p>
          <div style={{ marginTop: '18px' }}>
            {user ? (
              <Link className="btn" to="/dashboard">
                Open Your Dashboard
              </Link>
            ) : (
              <button className="btn" type="button" onClick={onOpenRegister}>
                Register now
              </button>
            )}
          </div>
        </div>
      </section>

      {/* BENTO FEATURES */}
      <section className="features" id="features">
        <div className="wrap">
          <p className="eyebrow">Features</p>
          <h2>Built so complaints get seen, followed and closed.</h2>
          <p className="lede">Every feature exists to remove one excuse for a complaint going nowhere.</p>

          <div className="bento">
            <div className="cell dk c-a">
              <span className="k">Report</span>
              <h3>Photo-first, time-stamped, located</h3>
              <p className="d">
                One tap to capture. The photo is stamped with date and time, GPS fills the location, and you can report from anywhere in the city. Your primary locality never changes.
              </p>
              <div className="ui">
                <span className="eg">PWA Offline-Capable</span>
                <div className="row">
                  <span>Photo with date and time</span>
                  <span className="add">Captured</span>
                </div>
                <div className="row">
                  <span>Location from GPS</span>
                  <span className="add">Auto</span>
                </div>
                <div className="row">
                  <span>Offline draft queue</span>
                  <span className="add">Synced</span>
                </div>
              </div>
            </div>

            <div className="cell c-b">
              <span className="k">Prevent</span>
              <h3>Duplicate check while you post</h3>
              <p className="d">
                Similar complaints appear before you submit. Add to the existing thread and make one strong case instead of many scattered ones.
              </p>
              <div className="ui">
                <span className="eg">Live duplicate detection</span>
                <div className="row">
                  <span>Deep pothole on the main road</span>
                  <span className="add">Add to thread</span>
                </div>
                <div className="row">
                  <span>Road damaged near the market</span>
                  <span className="add">Add to thread</span>
                </div>
              </div>
            </div>

            <div className="cell c-c">
              <span className="k">Route</span>
              <h3>Smart routing</h3>
              <p className="d">
                Tags and location send each complaint to the department responsible. The authority accepts or rejects it.
              </p>
              <div className="ui">
                <span className="eg">Auto-dispatch rules</span>
                <div className="route">
                  <span className="tag">Pothole</span>
                  <span className="arr">&rarr;</span>
                  <span className="dep">PWD</span>
                </div>
                <div className="route">
                  <span className="tag">Sewer</span>
                  <span className="arr">&rarr;</span>
                  <span className="dep">Jal Board</span>
                </div>
                <div className="route">
                  <span className="tag">Garbage</span>
                  <span className="arr">&rarr;</span>
                  <span className="dep">MCD</span>
                </div>
              </div>
            </div>

            <div className="cell dk c-d">
              <span className="k">Escalate</span>
              <h3>Timer-based escalation</h3>
              <p className="d">
                Out of time? The complaint turns high priority for authorities and opens up to volunteers, NGOs and brands.
              </p>
              <div className="ui" style={{ background: 'rgba(255,255,255,0.08)', color: '#fff', border: '1px solid rgba(255,255,255,0.16)' }}>
                <b style={{ fontFamily: 'var(--display)', fontSize: '18px' }}>SLA Timer Active</b>
                <span style={{ color: '#CFDCD3', fontSize: '14px' }}>
                  Background worker escalates overdue grievances automatically.
                </span>
              </div>
            </div>

            <div className="cell c-e">
              <span className="k">Collaborate</span>
              <h3>Complaint threads</h3>
              <p className="d">
                Every complaint has one shared thread. Neighbours add photos and details instead of filing duplicates, the authority&apos;s response appears beside them, and the thread stays until verified.
              </p>
              <div className="ui">
                <div className="row">
                  <span>CZ: Same issue here, added a photo.</span>
                </div>
                <div className="row" style={{ background: 'var(--green-soft)' }}>
                  <span>AU: Work assigned to field unit.</span>
                </div>
              </div>
            </div>

            <div className="cell c-f">
              <span className="k">Verify</span>
              <h3>Before and after review</h3>
              <p className="d">
                The worker uploads an after photo. The citizen decides whether the problem is really fixed.
              </p>
              <div className="ui">
                <div style={{ display: 'flex', gap: '8px' }}>
                  <span style={{ flex: 1, textAlign: 'center', fontWeight: 700, padding: '8px', borderRadius: '10px', background: 'var(--ok)', color: '#fff' }}>
                    Accept
                  </span>
                  <span style={{ flex: 1, textAlign: 'center', fontWeight: 700, padding: '8px', borderRadius: '10px', background: 'var(--orange-soft)', color: 'var(--orange-deep)' }}>
                    Reject
                  </span>
                </div>
              </div>
            </div>

            <div className="cell or c-g">
              <span className="k">Broadcast box</span>
              <h3>Alerts and updates for your locality only</h3>
              <p className="d">
                Authorities use the broadcast box to post updates, outage notices and alerts for a specific locality. Citizens see broadcasts only for their primary locality, so every message is about where they live.
              </p>
              <div className="ui">
                <span className="eg">Example broadcasts for residents of Rohini</span>
                <div className="row bc">
                  <span>
                    <small>Outage &middot; Delhi Jal Board</small>
                    <br />
                    Water supply paused from 10 AM to 2 PM.
                  </span>
                </div>
                <div className="row bc g">
                  <span>
                    <small>Update &middot; PWD</small>
                    <br />
                    Pothole repair on the main road starts tomorrow.
                  </span>
                </div>
              </div>
            </div>

            {/* Live Locality Leaderboard */}
            <div className="cell c-i">
              <div>
                <span className="k">Compete and improve</span>
                <h3>Locality leaderboards</h3>
                <p className="d" style={{ marginTop: '10px' }}>
                  See how localities rank on complaints resolved and verified by citizens. A little friendly competition between neighbourhoods keeps attention on getting problems closed.
                </p>
              </div>
              <div className="ui">
                <span className="eg">Live verified resolution rankings</span>
                {leaderboard.length === 0 && (
                  <p className="d">Rankings appear once citizens verify their first resolved complaints.</p>
                )}
                {leaderboard.map((item, idx) => (
                  <div key={item.locality} className={`lb-row ${idx === 0 ? 'top' : ''}`}>
                    <b className="rk">{idx + 1}</b>
                    <div className="nm">
                      <span className="t">
                        {item.locality}{' '}
                        {item.locality.toLowerCase() === userLocality && (
                          <small className="mine">Your locality</small>
                        )}
                      </span>
                      <div className="bar">
                        <div style={{ width: `${Math.round((item.resolvedCount / maxResolved) * 100)}%` }} />
                      </div>
                    </div>
                    <span className="ct">{item.resolvedCount}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Live Dashboard Statistics */}
            <div className="cell dk c-h">
              <div>
                <span className="k">Track</span>
                <h3>Live statistics on your dashboard</h3>
                <p className="d" style={{ marginTop: '10px' }}>
                  See how complaints are moving: what is pending, what has been escalated, and what authorities and volunteers have resolved.
                </p>
              </div>
              <div className="ui">
                <span className="eg">Real-time portal counters</span>
                <div className="stats">
                  <div className="stat o">
                    <b>{stats ? stats.pending : '—'}</b>
                    <span>Pending</span>
                  </div>
                  <div className="stat o">
                    <b>{stats ? stats.escalated : '—'}</b>
                    <span>Escalated</span>
                  </div>
                  <div className="stat">
                    <b>{stats ? stats.resolvedByAuthority : '—'}</b>
                    <span>Resolved by authority</span>
                  </div>
                  <div className="stat">
                    <b>{stats ? stats.resolvedByVolunteers : '—'}</b>
                    <span>Resolved by volunteers</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ACCOUNTABILITY LOOP */}
      <section className="dark" id="accountability">
        <div className="wrap">
          <p className="eyebrow">Accountability loop</p>
          <h2>Nobody can quietly ignore a complaint.</h2>
          <p className="lede">Each stage has an owner, and the clock is always running.</p>
          <div className="loop">
            <div className="step">
              <b>Authority decides</b>
              <p>Every complaint is accepted or rejected by the department it is routed to, with a response on record.</p>
            </div>
            <div className="step">
              <b>Citizen verifies</b>
              <p>A fix counts only when the citizen reviews the after photo and accepts it.</p>
            </div>
            <div className="step hot">
              <b>Timer escalates</b>
              <p>If the clock runs out, the complaint goes high priority and the wider community can step in.</p>
            </div>
          </div>
          <p className="note">
            <strong>And when a complaint stalls,</strong> volunteers, NGOs and brands can step in. Community service is an added layer on top of official accountability, never a replacement for it.
          </p>
        </div>
      </section>

      {/* ROLES */}
      <section id="roles">
        <div className="wrap">
          <p className="eyebrow">Who can join</p>
          <h2>A shared effort, with a clear role for everyone.</h2>
          <div className="roles-grid">
            <div className="role">
              <span className="badge">
                <svg viewBox="0 0 24 24">
                  <circle cx="12" cy="8" r="4" />
                  <path d="M4 21c1-4 4-6 8-6s7 2 8 6" />
                </svg>
              </span>
              <h3>Citizens</h3>
              <p style={{ color: 'var(--muted)' }}>
                The heart of the portal. Report problems, join complaint threads, review fixes and follow updates for your locality.
              </p>
            </div>
            <div className="role">
              <span className="badge">
                <svg viewBox="0 0 24 24">
                  <path d="M3 10 12 4l9 6M5 10v9M19 10v9M9 10v9M15 10v9M3 20h18" />
                </svg>
              </span>
              <h3>Authorities</h3>
              <p style={{ color: 'var(--muted)' }}>
                Government departments receive complaints for their area, accept or reject them, post responses, broadcast updates, outage notices and alerts to a specific locality, and handle high-priority escalations.
              </p>
            </div>
            <div className="role hl">
              <span className="badge">
                <svg viewBox="0 0 24 24">
                  <path d="M12 21s-7-4.4-9-9.2C1.8 8.2 4 5 7.3 5c1.9 0 3.2 1 4.7 2.8C13.5 6 14.8 5 16.7 5 20 5 22.2 8.2 21 11.8 19 16.6 12 21 12 21Z" />
                </svg>
              </span>
              <h3>Volunteers, NGOs and brands</h3>
              <p style={{ color: 'var(--muted)' }}>
                Take part in community service. You can accept open complaints and the ones that have stalled in the Escalation Box. Only one responder can hold a complaint at a time. Verified credentials are required.
              </p>
              <div className="tags">
                <span className="tag o">Community service</span>
                <span className="tag o">One owner per complaint</span>
              </div>
            </div>
          </div>
          <p className="note">
            <strong>Note:</strong> whoever accepts a complaint, an authority or a volunteer, NGO or brand, is the only one who can submit its resolution.
          </p>
        </div>
      </section>

      {/* COMMUNITY PARTNERS MARQUEE */}
      <section className="dark" id="partners" style={{ overflow: 'hidden' }}>
        <div className="wrap">
          <p className="eyebrow">The community edge</p>
          <h2>Beyond the complaint: groups stepping in to help.</h2>
          <p className="lede">
            When a complaint stalls, verified volunteer groups, NGOs and brands can step in. Community service adds to official accountability, and the groups lending a hand appear here.
          </p>
        </div>
        <div className="marquee" role="region" aria-label="Verified community partners">
          <div className="mq-track">
            {partners.length === 0 && (
              <div className="partner">
                <span className="ptype">Join us</span>
                <strong style={{ color: 'var(--green)', fontSize: '16px', marginTop: '12px' }}>Verified partners will appear here</strong>
              </div>
            )}
            {[...partners, ...partners].map((p, idx) => (
              <div key={idx} className="partner">
                <span className={`ptype ${p.type === 'Brand' ? 'o' : ''}`}>{p.type}</span>
                <strong style={{ color: 'var(--green)', fontSize: '16px', marginTop: '12px' }}>{p.name}</strong>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* TEAM */}
      <section id="team">
        <div className="wrap">
          <p className="eyebrow">The team</p>
          <h2>Built by team localhost:005.</h2>
          <p className="lede">Five of us are building City Fix to support better civic communication and community participation.</p>
          <div className="team-grid">
            {TEAM_MEMBERS.map((m) => (
              <div key={m.name} className="member">
                <span className="avatar">{m.initials}</span>
                <b>{m.name}</b>
              </div>
            ))}
          </div>
          <span className="team-tag">team: localhost:005</span>
        </div>
      </section>

      {/* CONNECT & DEVELOPER REPORT */}
      <section id="connect" style={{ paddingTop: 0 }}>
        <div className="wrap connect">
          <div>
            <p className="eyebrow">Stay connected</p>
            <h2>Follow City Fix.</h2>
            <p className="lede">
              Updates, announcements and community stories appear on our official channels.
            </p>

            <div className="social-links" aria-label="City Fix social media links">
              <a
                href="https://www.instagram.com/city__fix/"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Follow City Fix on Instagram"
                title="Instagram"
              >
                <FaInstagram />
              </a>

              <a
                href="https://x.com/city__fix"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Follow City Fix on X"
                title="X (Twitter)"
              >
                <FaXTwitter />
              </a>

              <a
                href="https://www.facebook.com/YOUR_USERNAME/"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Follow City Fix on Facebook"
                title="Facebook"
              >
                <FaFacebookF />
              </a>

              <a
                href="https://www.linkedin.com/company/YOUR_USERNAME/"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Follow City Fix on LinkedIn"
                title="LinkedIn"
              >
                <FaLinkedinIn />
              </a>
            </div>
          </div>
          <div className="help-card">
            <h3>Contact and help</h3>
            <p style={{ color: 'var(--muted)' }}>
              Helpline numbers, email and support hours are managed by our civic coordination desk.
            </p>
            <p className="dev-note">
              <strong>For developers only.</strong> &ldquo;Report an issue&rdquo; is for bugs and technical problems with this website or portal. It is not for civic complaints. To file a complaint about a civic problem, please register on City Fix first and submit it from your account.
            </p>
            <div>
              <button className="btn" type="button" onClick={onOpenReportIssue}>
                Report an issue
              </button>
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}
