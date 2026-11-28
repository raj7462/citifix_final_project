import React, { useState, useEffect, useRef } from 'react';
import api, { errorText } from '../services/api';
import { CATEGORIES, LOCALITIES, DEPARTMENT_BY_CATEGORY } from '../constants/civicData';
import { complaintForm } from '../services/offlineQueue';
import { putQueued, newId } from '../services/offlineStore';
import { compressImage } from '../services/images';
import { useAuth } from '../context/AuthContext';
import LocationPickerMap, { reverseGeocodeCoords } from './dashboard/LocationPickerMap';
import { getUiState } from './dashboard/dashboardUtils';

const STEP_MS = 550; // each checklist line stays long enough to read
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const words = (text) => new Set(String(text).toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || []);

/** How much of the typed title also appears in an existing complaint's title (0-100). */
const titleOverlap = (typed, other) => {
  const a = words(typed);
  const b = words(other);
  if (!a.size) return 0;
  return Math.round(([...a].filter((w) => b.has(w)).length / a.size) * 100);
};

export default function NewComplaintModal({ open, onClose, defaultLocality, onCreated, onJoinSimilar, onQueued }) {
  const { user } = useAuth();
  const requestId = useRef(newId());
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState(CATEGORIES[0]);
  const [locality, setLocality] = useState(defaultLocality || 'Rohini');
  const [landmark, setLandmark] = useState('');
  const [description, setDescription] = useState('');
  const [tags, setTags] = useState('');
  const [coords, setCoords] = useState({ lat: '', lng: '' });
  const [gpsStatus, setGpsStatus] = useState('');
  const [photos, setPhotos] = useState([]); // [{ blob, name, url }]
  const [similarList, setSimilarList] = useState([]);
  // 'form' → 'checking' → 'review'
  const [phase, setPhase] = useState('form');
  const [progress, setProgress] = useState(0);
  const [compared, setCompared] = useState(null);
  const [choice, setChoice] = useState('');
  const [checkFailed, setCheckFailed] = useState(false);
  const run = useRef(0);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (defaultLocality) setLocality(defaultLocality);
  }, [defaultLocality]);

  const resetForm = () => {
    photos.forEach((p) => URL.revokeObjectURL(p.url));
    setTitle('');
    setCategory(CATEGORIES[0]);
    setLocality(defaultLocality || 'Rohini');
    setLandmark('');
    setDescription('');
    setTags('');
    setCoords({ lat: '', lng: '' });
    setGpsStatus('');
    setPhotos([]);
    setSimilarList([]);
    setError('');
    setPhase('form');
    requestId.current = newId();
  };

  // Closing the window stops a check in progress; the typed report is kept.
  useEffect(() => {
    if (open) return;
    run.current += 1;
    setPhase((p) => (p === 'checking' ? 'form' : p));
  }, [open]);

  if (!open) return null;

  const matchKnownLocality = (detected) => {
    if (!detected) return '';
    const match = LOCALITIES.find(
      (l) => l.toLowerCase() === detected.toLowerCase() || detected.toLowerCase().includes(l.toLowerCase())
    );
    return match || detected;
  };

  const detectLocation = () => {
    if (!navigator.geolocation) {
      setGpsStatus('Geolocation unavailable in this browser.');
      return;
    }
    setGpsStatus('Acquiring high-accuracy GPS coordinates...');
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = pos.coords.latitude.toFixed(6);
        const lng = pos.coords.longitude.toFixed(6);
        setCoords({ lat, lng });
        setGpsStatus(`GPS locked: ${lat}, ${lng} (±${Math.round(pos.coords.accuracy)} m)`);
        try {
          const resolved = await reverseGeocodeCoords(lat, lng);
          if (resolved.locality) setLocality(matchKnownLocality(resolved.locality));
          if (resolved.street) setLandmark(resolved.street);
          if (resolved.fullAddress) {
            setGpsStatus(`GPS verified: ${resolved.fullAddress}`);
          }
        } catch {
          // keep GPS coordinates even if offline
        }
      },
      () => setGpsStatus('Location access denied. You can click directly on the street map below to pin the spot.'),
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  };

  const addPhotos = async (e) => {
    const picked = Array.from(e.target.files || []);
    e.target.value = '';
    const room = 4 - photos.length;
    if (picked.length > room) setError('You can attach up to 4 photos.');
    const ready = await Promise.all(picked.slice(0, room).map(compressImage));
    setPhotos((prev) => [...prev, ...ready.map((p) => ({ ...p, url: URL.createObjectURL(p.blob) }))].slice(0, 4));
  };

  const removePhoto = (index) => {
    URL.revokeObjectURL(photos[index].url);
    setPhotos(photos.filter((_, i) => i !== index));
  };

  const handleCheck = async (e) => {
    e.preventDefault();
    if (!title.trim() || !description.trim() || !locality.trim()) {
      setError('Please enter a title, locality, and description.');
      return;
    }
    setError('');
    // Offline reports cannot be compared, so they go straight to the queue.
    if (!navigator.onLine) {
      await submitNew();
      return;
    }
    const mine = (run.current += 1);
    setPhase('checking');
    setProgress(0);
    setCompared(null);
    setChoice('');
    setCheckFailed(false);
    const request = api
      .get('/complaints/similar', { params: { locality: locality.trim(), category, q: title.trim() } })
      .then((res) => res.data)
      .catch(() => null);
    await pause(STEP_MS);
    if (mine !== run.current) return;
    setProgress(1);
    const [data] = await Promise.all([request, pause(STEP_MS)]);
    if (mine !== run.current) return;
    setCompared(data?.compared ?? null);
    setProgress(2);
    await pause(STEP_MS);
    if (mine !== run.current) return;
    setProgress(3);
    await pause(250);
    if (mine !== run.current) return;
    setSimilarList(data?.similar || []);
    setCheckFailed(!data);
    setPhase('review');
  };

  const submitNew = async () => {
    setError('');
    setSubmitting(true);

    const report = {
      id: requestId.current,
      userId: user.id,
      queuedAt: new Date().toISOString(),
      fields: {
        title: title.trim(),
        description: description.trim(),
        category,
        locality: locality.trim(),
        landmark: landmark.trim(),
        tags,
        lat: coords.lat,
        lng: coords.lng,
      },
      photos: photos.map(({ blob, name }) => ({ blob, name })),
    };

    const queueIt = async () => {
      try {
        await putQueued(report);
        resetForm();
        onClose();
        onQueued();
      } catch {
        setError('This device could not save the report offline. Keep this form open and retry when connected.');
      }
    };

    try {
      if (!navigator.onLine) {
        await queueIt();
        return;
      }
      const res = await api.post('/complaints', complaintForm(report));
      resetForm();
      onCreated(res.data.complaint);
      onClose();
    } catch (err) {
      // A lost connection is queued; the request id prevents a duplicate if it did arrive.
      if (!err.response) await queueIt();
      else setError(errorText(err, 'Failed to file complaint.'));
    } finally {
      setSubmitting(false);
    }
  };

  const routedDept = DEPARTMENT_BY_CATEGORY[category] || 'Municipal Corporation of Delhi (MCD)';
  const area = locality.trim();
  const checklist = [
    'Reading your report',
    compared === null ? `Comparing with complaints in ${area}` : `Comparing with ${compared} complaint${compared === 1 ? '' : 's'} in ${area}`,
    'Looking for similar reports',
  ];

  return (
    <div className="scrim" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="cf-modal reg-modal" role="dialog" aria-modal="true" aria-labelledby="newCompTitle">
        <div className="reg-head">
          <div>
            <h2 id="newCompTitle">Register a complaint</h2>
            <p>{phase === 'review' ? 'Step 2 of 2 · Check for similar reports' : 'Step 1 of 2 · Describe the issue'}</p>
          </div>
          <button className="x-btn" type="button" onClick={onClose} aria-label="Close">
            &times;
          </button>
        </div>

        <div className="pm-b">
          {error && <div className="err" role="alert">{error}</div>}

          {phase === 'checking' && (
            <ul className="check-list step-pane" aria-live="polite">
              {checklist.map((label, i) => (
                <li key={i} className={i < progress ? 'done' : ''}>
                  <i aria-hidden="true">{i < progress ? '✓' : ''}</i>
                  {label}
                </li>
              ))}
            </ul>
          )}

          {phase === 'review' && (
            <div className="step-pane review">
              <div>
                <h3>
                  {checkFailed
                    ? 'We could not check for similar reports'
                    : similarList.length
                    ? `We found ${similarList.length} similar complaint${similarList.length === 1 ? '' : 's'} in ${area}`
                    : `No similar complaints found in ${area}`}
                </h3>
                <p className="hint">
                  {similarList.length
                    ? 'Add your report to an existing complaint so the department sees one stronger case instead of duplicates.'
                    : 'You can submit this as a new complaint.'}
                </p>
              </div>
              <div role="radiogroup" aria-label="Similar complaints" className="match-list">
                {similarList.map((sim) => {
                  const match = titleOverlap(title, sim.title);
                  const ui = getUiState(sim);
                  const accounts = sim.supporterCount || 1;
                  return (
                    <label key={sim._id} className={`match ${choice === sim._id ? 'on' : ''}`}>
                      <input type="radio" name="similar" checked={choice === sim._id} onChange={() => setChoice(sim._id)} />
                      <span>
                        <strong>{sim.title}</strong>
                        <small>{sim.category} · {accounts} resident account{accounts === 1 ? '' : 's'}</small>
                        <span className="match-bar" title={`${match}% of your title words match`}><i style={{ width: `${Math.max(match, 8)}%` }} /></span>
                        <span className="ctags">
                          <span className="match-flag">{match >= 70 ? 'Likely the same' : 'Possibly related'}</span>
                          <span className={`badge ${ui.badgeClass}`}>{ui.label}</span>
                        </span>
                      </span>
                    </label>
                  );
                })}
                <label className={`match ${choice === '' ? 'on' : ''}`}>
                  <input type="radio" name="similar" checked={choice === ''} onChange={() => setChoice('')} />
                  <span>
                    <strong>{similarList.length ? 'None of these, submit as a new complaint' : 'Submit as a new complaint'}</strong>
                    <small>Routed to {routedDept}</small>
                  </span>
                </label>
              </div>
              <div className="reg-acts">
                <button type="button" className="btn" onClick={() => setPhase('form')} disabled={submitting}>
                  Back
                </button>
                <button
                  type="button"
                  className="btn primary"
                  disabled={submitting}
                  onClick={() => {
                    if (!choice) return submitNew();
                    resetForm();
                    onClose();
                    return onJoinSimilar(choice);
                  }}
                >
                  {submitting ? 'Submitting…' : choice ? 'Add to this complaint' : 'Submit as new complaint'}
                </button>
              </div>
            </div>
          )}

          {phase === 'form' && (
            <>
          <div className="ok-box" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
            <span>
              Auto-routed to: <strong>{routedDept}</strong>
            </span>
            <span className="tag o">Timestamped · {new Date().toLocaleDateString()}</span>
          </div>

          <form onSubmit={handleCheck} className="step-pane" style={{ display: 'grid', gap: '14px' }}>
            <div className="field">
              <label htmlFor="c-photo">1. Click or upload evidence photos (up to 4)</label>
              <div className="photo-picks">
                <label className="btn small">
                  Take photo
                  <input type="file" accept="image/*" capture="environment" onChange={addPhotos} hidden />
                </label>
                <label className="btn small">
                  From gallery
                  <input id="c-photo" type="file" accept="image/jpeg,image/png,image/webp,image/gif" multiple onChange={addPhotos} hidden />
                </label>
              </div>
              {photos.length > 0 && (
                <div className="photo-previews">
                  {photos.map((p, i) => (
                    <figure key={p.url}>
                      <img src={p.url} alt={`Selected evidence ${i + 1}`} />
                      <button type="button" aria-label={`Remove photo ${i + 1}`} onClick={() => removePhoto(i)}>×</button>
                    </figure>
                  ))}
                </div>
              )}
            </div>

            <div className="field">
              <label htmlFor="c-category">2. Problem category</label>
              <select id="c-category" value={category} onChange={(e) => setCategory(e.target.value)}>
                {CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div className="field">
              <label htmlFor="c-locality">3. Pin exact location on Street Map or GPS</label>
              <div style={{ display: 'flex', gap: '8px' }}>
                <input
                  id="c-locality"
                  type="text"
                  list="comp-localities"
                  value={locality}
                  onChange={(e) => setLocality(e.target.value)}
                  placeholder="Enter locality"
                />
                <button type="button" className="btn small" onClick={detectLocation}>
                  Use Live GPS
                </button>
              </div>
              <datalist id="comp-localities">
                {LOCALITIES.map((l) => (
                  <option key={l} value={l} />
                ))}
              </datalist>
              {gpsStatus && <small style={{ color: 'var(--green)' }}>{gpsStatus}</small>}

              <LocationPickerMap
                lat={coords.lat}
                lng={coords.lng}
                height="220px"
                onLocationResolved={({ lat: newLat, lng: newLng, street, locality: detectedLoc }) => {
                  setCoords({ lat: String(newLat), lng: String(newLng) });
                  if (detectedLoc) setLocality(matchKnownLocality(detectedLoc));
                  if (street) setLandmark(street);
                  setGpsStatus(`Exact spot pinned: ${newLat}, ${newLng}`);
                }}
              />
            </div>

            <div className="field">
              <label htmlFor="c-title">4. Short summary title</label>
              <input
                id="c-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Deep pothole on the main road"
              />
            </div>

            <div className="field">
              <label htmlFor="c-landmark">Exact street / nearest landmark (auto-filled from pin or edit)</label>
              <input
                id="c-landmark"
                type="text"
                value={landmark}
                onChange={(e) => setLandmark(e.target.value)}
                placeholder="e.g. Near Sector 7 metro gate"
              />
            </div>

            <div className="field">
              <label htmlFor="c-desc">Description</label>
              <textarea
                id="c-desc"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Describe severity, safety hazards, and how long it has persisted."
              />
            </div>

            <div className="field">
              <label htmlFor="c-tags">Tags (comma-separated)</label>
              <input
                id="c-tags"
                type="text"
                value={tags}
                onChange={(e) => setTags(e.target.value)}
                placeholder="e.g. Pothole, Traffic, School Zone"
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
              <button type="button" className="btn" onClick={onClose}>
                Cancel
              </button>
              <button type="submit" className="btn primary" disabled={submitting}>
                {submitting ? 'Submitting…' : !navigator.onLine ? 'Save to Offline Queue' : 'Check for similar reports'}
              </button>
            </div>
          </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
