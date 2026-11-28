import React, { useEffect, useRef, useState } from 'react';
import api, { resolveMediaUrl, errorText } from '../../services/api';
import { compressImage } from '../../services/images';
import DashIcon from './DashboardIcons';
import LocationPickerMap from './LocationPickerMap';
import {
  formatComplaintCode,
  formatExactTime,
  getInitials,
  getTimerInfo,
  getUiState,
  isCreatorOf,
  isOwner,
  canAccept,
  canActOn,
  ownerLine,
  isOpenForWork,
} from './dashboardUtils';

const QUICK_REJECTIONS = [
  'The problem still exists',
  'The work is incomplete',
  'It was a temporary fix',
  'Wrong spot was attended to',
];

export default function ComplaintDetailModal({
  complaint,
  user,
  nowMs,
  focusSection,
  onClose,
  onUpdated,
  onToast,
}) {
  const [noteText, setNoteText] = useState('');
  const [threadText, setThreadText] = useState('');
  const [threadPhoto, setThreadPhoto] = useState(null);
  const threadRef = useRef(null);
  const historyRef = useRef(null);
  const [afterPhoto, setAfterPhoto] = useState(null);
  const [afterPreview, setAfterPreview] = useState('');
  const [ratingStars, setRatingStars] = useState(5);
  const [verifyFeedback, setVerifyFeedback] = useState('');
  const [rejectMode, setRejectMode] = useState(false);
  const [busy, setBusy] = useState(false);
  const [zoomSrc, setZoomSrc] = useState('');

  const complaintId = complaint?._id;
  // "Thread" and "History" on a tile open the complaint at that section.
  useEffect(() => {
    const target = focusSection === 'thread' ? threadRef.current : focusSection === 'history' ? historyRef.current : null;
    target?.scrollIntoView({ block: 'start' });
  }, [complaintId, focusSection]);

  if (!complaint) return null;

  const ui = getUiState(complaint, user?.role);
  const timer = getTimerInfo(complaint, nowMs);
  const code = formatComplaintCode(complaint);
  const isCreator = isCreatorOf(complaint, user);
  const uid = String(user?.id || user?._id || '');
  const hasSupported = (complaint.supporters || []).some((s) => String(s?._id || s) === uid);

  const reachedStep = ui.key === 'fully_resolved' ? 4 : ui.key === 'resolved' ? 3 : 2;

  const canMember = user?.approvalStatus !== 'pending' && user?.approvalStatus !== 'rejected';
  const involved = isCreator || hasSupported;
  const openStatus = isOpenForWork(complaint);
  const responder = user?.role === 'authority' || user?.role === 'volunteer';
  const citizenView = !responder;
  const holder = isOwner(complaint, user);
  const accepted = ownerLine(complaint);
  const mayAct = canActOn(complaint, user);
  const mayAccept = canAccept(complaint, user);
  const mayDecline = user?.role === 'authority' && openStatus && mayAct && (holder || !complaint.owner?.user);
  const mayPost =
    canMember &&
    complaint.status !== 'verified' &&
    (user?.role === 'citizen' || user?.role === 'admin' || holder ||
      (user?.role === 'authority' && mayAct) || (user?.role === 'volunteer' && complaint.isEscalated));
  const timerOver = (d) => d && new Date(d).getTime() <= nowMs;
  const canEscalate = openStatus && !complaint.isEscalated && (user?.role === 'admin' || (involved && timerOver(complaint.escalationDeadline)));
  const canForward =
    openStatus && complaint.isEscalated && !complaint.forwardedToHigherAuthority &&
    (user?.role === 'admin' || (involved && timerOver(complaint.higherAuthorityDeadline)));
  const votes = complaint.votes || { works: 0, notWorks: 0, mine: null };

  const handlePhotoPick = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const photo = await compressImage(file);
    setAfterPhoto(photo);
    setAfterPreview((old) => {
      if (old) URL.revokeObjectURL(old);
      return URL.createObjectURL(photo.blob);
    });
  };

  const handleVote = async (works) => {
    setBusy(true);
    try {
      const res = await api.put(`/complaints/${complaint._id}/resolution-vote`, { works: votes.mine === works ? null : works });
      onUpdated(res.data.complaint);
    } catch (err) {
      onToast(errorText(err, 'Could not record your vote.'));
    } finally {
      setBusy(false);
    }
  };

  const handleToggleSupport = async () => {
    setBusy(true);
    try {
      const res = await api.patch(`/complaints/${complaint._id}/support`);
      onUpdated(res.data.complaint);
      onToast(hasSupported ? 'Removed your upvote.' : 'Marked "Affected too".');
    } catch (err) {
      onToast(errorText(err, 'Could not update support vote.'));
    } finally {
      setBusy(false);
    }
  };

  const handlePostThread = async () => {
    const msg = threadText.trim();
    if (!msg) return;
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('message', msg);
      if (threadPhoto) fd.append('photo', threadPhoto.blob, threadPhoto.name);
      const res = await api.post(`/complaints/${complaint._id}/thread`, fd);
      setThreadText('');
      setThreadPhoto(null);
      onUpdated(res.data.complaint);
      onToast('Message added to the complaint thread.');
    } catch (err) {
      onToast(errorText(err, 'Could not post your message.'));
    } finally {
      setBusy(false);
    }
  };

  const handleAccept = async () => {
    setBusy(true);
    try {
      const res = await api.post(`/complaints/${complaint._id}/accept`, { message: noteText.trim() });
      setNoteText('');
      onUpdated(res.data.complaint);
      onToast('Accepted. Only you can submit its resolution.');
    } catch (err) {
      onToast(errorText(err, 'Could not accept the complaint.'));
      // Someone else may have accepted it first: show the latest state.
      api.get(`/complaints/${complaint._id}`).then((res) => onUpdated(res.data.complaint)).catch(() => {});
    } finally {
      setBusy(false);
    }
  };

  const handleAuthorityDecision = async (decision) => {
    setBusy(true);
    try {
      const res = await api.patch(`/complaints/${complaint._id}/decision`, {
        decision,
        message: noteText.trim(),
      });
      setNoteText('');
      onUpdated(res.data.complaint);
      onToast('Complaint declined. The reason is recorded in its history.');
    } catch (err) {
      onToast(err.response?.data?.message || 'Could not record decision.');
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitResolution = async () => {
    if (!afterPhoto) {
      onToast('Attach an after photo as proof of the fix.');
      return;
    }
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append(
        'notes',
        noteText.trim() || 'Issue resolved on site. Resolution proof attached for citizen review.'
      );
      if (afterPhoto) fd.append('photo', afterPhoto.blob, afterPhoto.name);
      const res = await api.post(`/complaints/${complaint._id}/resolution`, fd);
      setNoteText('');
      setAfterPhoto(null);
      setAfterPreview('');
      onUpdated(res.data.complaint);
      onToast('Resolution submitted. 24-hour citizen review started.');
    } catch (err) {
      onToast(err.response?.data?.message || 'Could not submit resolution.');
    } finally {
      setBusy(false);
    }
  };

  const handleVerify = async (accepted) => {
    if (!accepted && verifyFeedback.trim().length < 10) {
      onToast('Please enter a brief reason (at least 10 characters) for rejecting.');
      return;
    }
    setBusy(true);
    try {
      const res = await api.patch(`/complaints/${complaint._id}/verify`, {
        accepted,
        feedback: verifyFeedback.trim(),
        ratingStars: accepted ? ratingStars : undefined,
      });
      setVerifyFeedback('');
      setRejectMode(false);
      onUpdated(res.data.complaint);
      onToast(accepted ? 'Resolution accepted. Complaint closed.' : 'Resolution rejected and escalated.');
    } catch (err) {
      onToast(err.response?.data?.message || 'Verification failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleEscalate = async () => {
    setBusy(true);
    try {
      const res = await api.post(`/complaints/${complaint._id}/escalate`);
      onUpdated(res.data.complaint);
      onToast('Complaint escalated to High Priority (Escalation Box).');
    } catch (err) {
      onToast(err.response?.data?.message || 'Could not escalate complaint.');
    } finally {
      setBusy(false);
    }
  };

  const handleForwardHigherAuthority = async () => {
    setBusy(true);
    try {
      const res = await api.post(`/complaints/${complaint._id}/forward-higher`);
      onUpdated(res.data.complaint);
      onToast(res.data.message || 'Automated escalation email sent to Higher Authority.');
    } catch (err) {
      onToast(err.response?.data?.message || 'Could not send higher authority email.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="scrim" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="cf-modal wide" role="dialog" aria-modal="true">
        <div className="pm-h">
          <button type="button" className="x-btn" onClick={onClose} aria-label="Back">
            ←
          </button>
          <h2>{complaint.title}</h2>
          <button type="button" className="btn small" onClick={() => window.print()}>
            Print
          </button>
          <button type="button" className="x-btn" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>

        <div className="pm-b">
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              justifyContent: 'space-between',
              gap: '12px',
              padding: '14px 18px',
              borderRadius: '18px',
              background: complaint.isEscalated ? 'var(--brass-soft)' : 'var(--green-soft)',
              borderLeft: `6px solid ${
                ui.key === 'fully_resolved'
                  ? 'var(--ok)'
                  : complaint.isEscalated
                  ? 'var(--brass-2)'
                  : 'var(--green)'
              }`,
            }}
          >
            <div>
              <small style={{ fontSize: '11px', fontWeight: 800, textTransform: 'uppercase', color: 'var(--muted)' }}>
                Current Desk
              </small>
              <div style={{ fontFamily: 'var(--display)', fontSize: '20px', fontWeight: 600, color: 'var(--green)' }}>
                {ui.key === 'fully_resolved'
                  ? 'Closed (Resolved)'
                  : complaint.isEscalated
                  ? 'Escalation Box'
                  : 'Locality Complaint Desk'}
              </div>
            </div>
            <div className="ctags" style={{ alignItems: 'center' }}>
              <span className="chip">{complaint.category}</span>
              <span className={`badge ${ui.badgeClass}`}>{ui.label}</span>
              {ui.tags.map((t) => (
                <span key={t.key} className={`badge ${t.badgeClass}`}>{t.label}</span>
              ))}
              {!accepted && complaint.resolvedByName && (
                <span className="badge b-help">
                  <DashIcon name="shield" /> {complaint.resolvedByName}
                </span>
              )}
            </div>
          </div>

          <div className={`owner-line big ${complaint.owner?.role || 'none'}`}>
            <DashIcon name={accepted ? 'shield' : 'clock'} />
            <span>
              {accepted
                ? `${accepted}${holder ? ' (you)' : ''}${complaint.owner.acceptedAt ? ` · ${formatExactTime(complaint.owner.acceptedAt)}` : ''}`
                : complaint.status === 'verified'
                ? complaint.resolvedByName ? `Resolved by ${complaint.resolvedByName}` : 'Closed'
                : 'Not yet accepted by any authority or volunteer'}
            </span>
          </div>

          <section style={{ display: 'grid', gap: '12px' }}>
            <div className="ssh">Original complaint</div>
            <div className="info-grid">
              <div>
                <small>Complaint ID</small>
                <strong>{code}</strong>
              </div>
              <div>
                <small>Filed by</small>
                <strong>{complaint.createdBy?.username || 'Resident'}</strong>
              </div>
              <div>
                <small>Registered on</small>
                <strong>{formatExactTime(complaint.createdAt)}</strong>
              </div>
              <div>
                <small>Location</small>
                <strong>
                  {complaint.landmark ? `${complaint.landmark} · ` : ''}
                  {complaint.locality}
                </strong>
                {complaint.coordinates?.lat != null && complaint.coordinates?.lng != null && (
                  <div style={{ fontSize: '12px', marginTop: '3px' }}>
                    <a
                      href={`https://www.google.com/maps?q=${complaint.coordinates.lat},${complaint.coordinates.lng}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{ color: 'var(--brass-2)', fontWeight: 700 }}
                    >
                      GPS {Number(complaint.coordinates.lat).toFixed(5)}, {Number(complaint.coordinates.lng).toFixed(5)} · Google Maps ↗
                    </a>
                  </div>
                )}
              </div>
              <div>
                <small>Routed to</small>
                <strong>{complaint.routedDepartment}</strong>
              </div>
              <div>
                <small>Residents affected</small>
                <strong>{citizenView ? '▲ ' : ''}{complaint.supporters?.length || 1} affected</strong>
              </div>
            </div>
            <p>{complaint.description}</p>

            {complaint.coordinates?.lat != null && complaint.coordinates?.lng != null && (
              <LocationPickerMap
                lat={complaint.coordinates.lat}
                lng={complaint.coordinates.lng}
                readOnly
                height="210px"
              />
            )}

            {complaint.beforePhotos?.length > 0 && (
              <div className="thumbs">
                {complaint.beforePhotos.map((ph, idx) => (
                  <button
                    key={ph._id || idx}
                    type="button"
                    className="thumb"
                    onClick={() => setZoomSrc(resolveMediaUrl(ph.url))}
                  >
                    <img src={resolveMediaUrl(ph.url)} alt={`Before evidence ${idx + 1}`} />
                  </button>
                ))}
              </div>
            )}

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}>
              {citizenView && (
                <button
                  type="button"
                  className={`btn small ${hasSupported ? 'accept' : ''}`}
                  disabled={busy || isCreator || !canMember}
                  onClick={handleToggleSupport}
                >
                  ▲ Affected too ({complaint.supporters?.length || 1})
                </button>
              )}
              {canEscalate && (
                <button type="button" className="btn small reject" disabled={busy} onClick={handleEscalate}>
                  <DashIcon name="alert" /> Trigger Escalation
                </button>
              )}
              {canForward && (
                <button
                  type="button"
                  className="btn small reject solid"
                  disabled={busy}
                  onClick={handleForwardHigherAuthority}
                >
                  <DashIcon name="mega" /> Forward Now to Higher Authority
                </button>
              )}
            </div>
          </section>

          {complaint.forwardedToHigherAuthority && (
            <div
              style={{
                background: '#FDF1E9',
                border: '1.5px solid #7A2E12',
                borderLeft: '6px solid #7A2E12',
                borderRadius: '14px',
                padding: '12px 16px',
                display: 'grid',
                gap: '4px',
              }}
            >
              <strong style={{ color: '#7A2E12', fontSize: '14.5px' }}>
                <DashIcon name="mega" /> Escalated to Higher Authority
              </strong>
              <span style={{ fontSize: '13.5px', color: 'var(--ink)' }}>
                {complaint.emailDelivery === 'sent' || (!complaint.emailDelivery && complaint.forwardedToEmail) ? (
                  <>Email sent to <strong>{complaint.forwardedToName}</strong>{complaint.forwardedToEmail && ` (${complaint.forwardedToEmail})`}</>
                ) : complaint.emailDelivery === 'failed' ? (
                  'The escalation email has not been delivered yet.'
                ) : complaint.emailDelivery === 'not_configured' ? (
                  'No recipient email is configured, so no email has been sent.'
                ) : (
                  'Email delivery is in progress.'
                )}
              </span>
              <span className="hint">
                Marked on {formatExactTime(complaint.forwardedAt)} because the complaint was not resolved before the timer expired.
              </span>
            </div>
          )}

          <section style={{ display: 'grid', gap: '12px' }}>
            <div className="ssh">Progress and timer</div>
            <ol className="track4">
              {['Filed', 'With authority', 'Resolution submitted', 'Closed'].map((step, idx) => (
                <li
                  key={step}
                  className={`${idx < reachedStep ? 'done' : ''} ${idx === reachedStep - 1 ? 'cur' : ''}`}
                >
                  {step}
                </li>
              ))}
            </ol>
            <div className={`complaint-timer ${timer.tone}`}>
              <DashIcon name="clock" />
              <span>
                {timer.live ? (
                  <>
                    <small>{timer.label}</small>
                    <b>{timer.clockText}</b>
                  </>
                ) : (
                  <>
                    <b>{timer.title}</b>
                    <small>{timer.detail}</small>
                  </>
                )}
              </span>
            </div>
          </section>

          {responder && openStatus && (
            <section style={{ display: 'grid', gap: '10px' }}>
              <div className="ssh">{user.role === 'authority' ? 'Authority' : user.volunteerType || 'Volunteer'} action</div>
              {!mayAct && !holder ? (
                <p className="hint">
                  <DashIcon name="lock" />{' '}
                  {!canMember
                    ? 'Your account is awaiting administrator approval.'
                    : `Routed to ${complaint.routedDepartment} in ${complaint.locality}. Only that department, within its assigned area, can act on it.`}
                </p>
              ) : holder ? (
                <div className="work-box">
                  <label style={{ fontWeight: 700, fontSize: '14px', color: 'var(--green)' }} htmlFor="resolution-photo">
                    Resolution Photo Proof &amp; Field Notes
                  </label>
                  <input id="resolution-photo" type="file" accept="image/jpeg,image/png,image/webp,image/gif" onChange={handlePhotoPick} />
                  {afterPreview && (
                    <img
                      src={afterPreview}
                      alt="Selected resolution proof"
                      style={{ maxHeight: '140px', borderRadius: '12px', objectFit: 'cover' }}
                    />
                  )}
                  <textarea
                    rows={3}
                    value={noteText}
                    onChange={(e) => setNoteText(e.target.value)}
                    placeholder={user.role === 'authority' ? 'Resolution summary, or the reason if you decline...' : 'Describe the repair completed...'}
                  />
                  <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                    {mayDecline && (
                      <button type="button" className="btn small reject" disabled={busy} onClick={() => handleAuthorityDecision('rejected')}>
                        Decline Complaint
                      </button>
                    )}
                    <button type="button" className="btn small accept" disabled={busy} onClick={handleSubmitResolution}>
                      <DashIcon name="check" /> Submit Resolution &amp; Start 24h Review
                    </button>
                  </div>
                </div>
              ) : mayAccept ? (
                <div className="work-box">
                  <p className="hint">Accept this complaint to take ownership. Accepting does not reset its timer, and only you will be able to submit the resolution.</p>
                  {user.role === 'authority' && (
                    <textarea
                      rows={2}
                      value={noteText}
                      onChange={(e) => setNoteText(e.target.value)}
                      placeholder="Optional response to the resident (or the reason if you decline)..."
                    />
                  )}
                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                    <button type="button" className="btn small primary" disabled={busy} onClick={handleAccept}>
                      <DashIcon name="check" /> {user.role === 'volunteer' ? 'I’ll take this on' : 'Accept Complaint'}
                    </button>
                    {mayDecline && (
                      <button type="button" className="btn small reject" disabled={busy} onClick={() => handleAuthorityDecision('rejected')}>
                        Decline Complaint
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <p className="hint">
                  <DashIcon name="lock" /> {accepted}. Only the owner can submit its resolution.
                </p>
              )}
            </section>
          )}

          {user?.role === 'citizen' && complaint.status === 'fix_submitted' && (
            <section style={{ display: 'grid', gap: '10px' }}>
              <div className="ssh">Citizen resolution review</div>
              <div className="work-box">
                {complaint.afterPhotos?.length > 0 && (
                  <div className="thumbs">
                    {complaint.afterPhotos.map((ph, idx) => (
                      <button
                        key={ph._id || idx}
                        type="button"
                        className="thumb"
                        onClick={() => setZoomSrc(resolveMediaUrl(ph.url))}
                      >
                        <img src={resolveMediaUrl(ph.url)} alt={`After resolution ${idx + 1}`} />
                      </button>
                    ))}
                  </div>
                )}
                {isCreator ? (
                  <>
                    <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                      <strong style={{ fontSize: '14px', color: 'var(--green)' }}>Rate this fix:</strong>
                      {[1, 2, 3, 4, 5].map((n) => (
                        <button
                          key={n}
                          type="button"
                          onClick={() => setRatingStars(n)}
                          style={{
                            border: 0,
                            background: 'none',
                            fontSize: '24px',
                            color: n <= ratingStars ? 'var(--brass)' : 'rgba(19,48,41,0.2)',
                          }}
                        >
                          ★
                        </button>
                      ))}
                    </div>
                    {rejectMode && (
                      <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                        {QUICK_REJECTIONS.map((qr) => (
                          <button
                            key={qr}
                            type="button"
                            className="btn small"
                            onClick={() => setVerifyFeedback(qr)}
                          >
                            {qr}
                          </button>
                        ))}
                      </div>
                    )}
                    <textarea
                      rows={2}
                      value={verifyFeedback}
                      onChange={(e) => setVerifyFeedback(e.target.value)}
                      placeholder={
                        rejectMode
                          ? 'Describe why the fix is incomplete or unsatisfactory...'
                          : 'Optional comment about the resolution...'
                      }
                    />
                    <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className="btn small accept"
                        disabled={busy}
                        onClick={() => handleVerify(true)}
                      >
                        <DashIcon name="check" /> Accept &amp; Close
                      </button>
                      {!rejectMode ? (
                        <button
                          type="button"
                          className="btn small reject"
                          disabled={busy}
                          onClick={() => setRejectMode(true)}
                        >
                          Reject Resolution
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="btn small reject solid"
                          disabled={busy}
                          onClick={() => handleVerify(false)}
                        >
                          Confirm Rejection &amp; Escalate
                        </button>
                      )}
                    </div>
                  </>
                ) : (
                  <p className="hint">
                    <DashIcon name="lock" /> Only the resident who filed this complaint can accept or reject the resolution.
                  </p>
                )}
              </div>
            </section>
          )}

          {(complaint.resolutions?.length > 0 || ['fix_submitted', 'verified'].includes(complaint.status)) && (
            <section style={{ display: 'grid', gap: '10px' }}>
              <div className="ssh">Resolution record</div>
              {complaint.autoClosed && <p className="hint">Closed automatically after the 24-hour review window.</p>}
              {(complaint.resolutions || []).map((r, idx) => (
                <div className="res-entry" key={r._id || idx}>
                  <div className="ctags">
                    <strong>{r.name}</strong>
                    <span className="badge b-soft">{r.kind || r.role}</span>
                    <span className={`badge ${{ pending: 'b-review', accepted: 'b-ok', auto_closed: 'b-neutral', rejected: 'b-bad' }[r.outcome]}`}>
                      {{ pending: 'Awaiting feedback', accepted: 'Accepted by citizen', auto_closed: 'Closed automatically', rejected: 'Rejected by citizen' }[r.outcome]}
                    </span>
                  </div>
                  <span className="time-stamp">
                    Submitted {formatExactTime(r.submittedAt)}{r.decidedAt ? ` · Decided ${formatExactTime(r.decidedAt)}` : ''}
                  </span>
                  {r.notes && <p>{r.notes}</p>}
                  {r.feedback && <p><b>Citizen feedback:</b> {r.feedback}</p>}
                  {r.photoUrl && (
                    <div className="thumbs">
                      <button type="button" className="thumb" onClick={() => setZoomSrc(resolveMediaUrl(r.photoUrl))}>
                        <img src={resolveMediaUrl(r.photoUrl)} alt={`Resolution proof ${idx + 1}`} loading="lazy" />
                      </button>
                    </div>
                  )}
                </div>
              ))}
              {/* Records saved before resolution history existed only have the after photos. */}
              {!complaint.resolutions?.length && complaint.status === 'verified' && complaint.afterPhotos?.length > 0 && (
                <div className="thumbs">
                  {complaint.afterPhotos.map((ph, idx) => (
                    <button key={ph._id || idx} type="button" className="thumb" onClick={() => setZoomSrc(resolveMediaUrl(ph.url))}>
                      <img src={resolveMediaUrl(ph.url)} alt={`After resolution ${idx + 1}`} loading="lazy" />
                    </button>
                  ))}
                </div>
              )}
              {citizenView && ['fix_submitted', 'verified'].includes(complaint.status) && (
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
                  <span className="hint">Did the fix work?</span>
                  <button type="button" className={`btn small ${votes.mine === true ? 'accept' : ''}`} aria-pressed={votes.mine === true} disabled={busy || !canMember} onClick={() => handleVote(true)}>
                    ▲ Worked {votes.works}
                  </button>
                  <button type="button" className={`btn small ${votes.mine === false ? 'reject' : ''}`} aria-pressed={votes.mine === false} disabled={busy || !canMember} onClick={() => handleVote(false)}>
                    ▼ Not fixed {votes.notWorks}
                  </button>
                </div>
              )}
            </section>
          )}

          <section ref={threadRef} style={{ display: 'grid', gap: '12px' }}>
            <div className="ssh">Complaint thread · {complaint.thread?.length || 0} messages</div>
            {!complaint.thread?.length && <p className="hint">No messages yet.</p>}
            <ol className="thread-list">
              {(complaint.thread || []).map((entry, idx) => {
                const cls =
                  entry.authorRole === 'authority'
                    ? 'official'
                    : entry.authorRole === 'volunteer'
                    ? 'helper'
                    : '';
                const avCls =
                  entry.authorRole === 'authority'
                    ? 'dept'
                    : entry.authorRole === 'volunteer'
                    ? 'ngo'
                    : 'res';
                return (
                  <li key={entry._id || idx} className={cls}>
                    <span className={`av-btn ${avCls}`}>{getInitials(entry.authorName)}</span>
                    <div className="bubble">
                      <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                        <strong style={{ color: 'var(--green)' }}>{entry.authorName}</strong>
                        <span className="badge b-soft">{{ citizen: 'Citizen', authority: 'Authority', volunteer: 'Volunteer' }[entry.authorRole] || 'Administrator'}</span>
                      </div>
                      <span className="time-stamp">{formatExactTime(entry.createdAt)}</span>
                      <p style={{ marginTop: '4px' }}>{entry.message}</p>
                      {entry.photoUrl && (
                        <div className="thumbs">
                          <button
                            type="button"
                            className="thumb"
                            onClick={() => setZoomSrc(resolveMediaUrl(entry.photoUrl))}
                          >
                            <img src={resolveMediaUrl(entry.photoUrl)} alt="Thread attachment" />
                          </button>
                        </div>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>

            {mayPost ? (
              <form className="thread-form" onSubmit={(e) => { e.preventDefault(); handlePostThread(); }}>
                <input
                  type="text"
                  value={threadText}
                  maxLength={1000}
                  onChange={(e) => setThreadText(e.target.value)}
                  placeholder="Add a message to this thread..."
                  aria-label="Thread message"
                />
                <label className="btn small">
                  <DashIcon name="camera" /> {threadPhoto ? 'Photo added' : 'Photo'}
                  <input
                    type="file"
                    hidden
                    accept="image/jpeg,image/png,image/webp,image/gif"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      if (file) setThreadPhoto(await compressImage(file));
                    }}
                  />
                </label>
                <button type="submit" className="btn small primary" disabled={busy || !threadText.trim()}>
                  Send
                </button>
              </form>
            ) : (
              <p className="hint">
                <DashIcon name="lock" />{' '}
                {complaint.status === 'verified' ? 'This complaint is closed.' : 'Only the complainant side, the owner, the responsible authority, or (once escalated) volunteers can post here.'}
              </p>
            )}
          </section>

          <section ref={historyRef} style={{ display: 'grid', gap: '12px' }}>
            <div className="ssh">Audit / history log · {complaint.history?.length || 0} events</div>
            <ol className="history-list">
              {(complaint.history || []).map((h, idx) => (
                <li key={h._id || idx} data-type={h.type}>
                  <strong>{h.message}</strong>
                  <span className="time-stamp">
                    {formatExactTime(h.at)}
                    {h.actorName ? ` · ${h.actorName}` : ''}
                    {h.actorRole && h.actorRole !== 'system' ? ` (${h.actorKind || h.actorRole})` : ''}
                  </span>
                </li>
              ))}
            </ol>
            <p className="hint">
              <DashIcon name="lock" /> This log is recorded by the server and cannot be edited.
            </p>
          </section>
        </div>
      </div>

      {zoomSrc && (
        <div className="scrim" style={{ zIndex: 140 }} onClick={() => setZoomSrc('')}>
          <div style={{ position: 'relative', maxWidth: 'min(900px, 95vw)' }}>
            <button
              type="button"
              className="x-btn"
              onClick={() => setZoomSrc('')}
              style={{ position: 'absolute', right: 10, top: 10 }}
            >
              ×
            </button>
            <img
              src={zoomSrc}
              alt="Full-size evidence"
              style={{ maxWidth: '100%', maxHeight: '85dvh', borderRadius: '14px', background: '#fff' }}
            />
          </div>
        </div>
      )}
    </div>
  );
}
