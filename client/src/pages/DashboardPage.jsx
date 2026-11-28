import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import api, { errorText } from '../services/api';
import { saveSnapshot, loadSnapshot } from '../services/offlineStore';
import { DATA_SYNCED_EVENT } from '../hooks/usePWA';
import ServiceAreaMap from '../components/dashboard/ServiceAreaMap';
import { ADMIN_NAV, ADMIN_WORKSPACE_VIEWS, adminPagePath } from '../components/admin/adminNav';
import useAdminOverview from '../components/admin/useAdminOverview';
import { TopResolvers, RatingBreakdown, PasswordForm, PhoneForm } from '../components/dashboard/InsightPanels';
import { AUTHORITIES, LOCALITIES, LOCALITY_CENTERS } from '../constants/civicData';
import { Link } from 'react-router-dom';
import { LocalityStats, AreaStats, VolunteerStats, StatusTotals } from '../components/dashboard/Statistics';
import NewComplaintModal from '../components/NewComplaintModal';
import ComplaintDetailModal from '../components/dashboard/ComplaintDetailModal';
import DashIcon from '../components/dashboard/DashboardIcons';
import {
  buildNotifications,
  downloadCsvReport,
  formatComplaintCode,
  formatExactTime,
  getInitials,
  getTimerInfo,
  getUiState,
  isCreatorOf,
  isParticipantOf,
  distanceKm,
  inAuthorityArea,
  canAccept,
  ownerLine,
  matchesFilter,
  milestones,
  resolutionCategory,
  RESOLUTION_CATEGORIES,
  isOwner,
  idOf,
} from '../components/dashboard/dashboardUtils';
import '../styles/dashboard.css';

const DESK_FILTERS = [['all', 'All'], ['open', 'Open'], ['in_progress', 'In Progress'], ['resolved', 'Resolved'], ['fully_resolved', 'Fully Resolved']];
const BOARD_FILTERS = [
  ['all', 'All'], ['open', 'Open'], ['in_progress', 'In Progress'], ['resolved', 'Resolved'], ['rejected', 'Rejected'],
  ['urgent_higher', 'Urgent Higher Authority'], ['fully_resolved', 'Fully Resolved'],
];
const BOX_FILTERS = [
  ['all', 'All'], ['pending', 'Pending'], ['rejected', 'Rejected Resolution'], ['urgent', 'Urgent'],
  ['authority_accepted', 'Authority Accepted'], ['volunteer_accepted', 'Volunteer Accepted'], ['urgent_higher', 'Urgent Higher Authority'],
];
const SYNC_MS = 10000;
const FULL_REFRESH_MS = 120000;

function FilterRow({ options, value, onChange, wrap = false }) {
  return (
    <div className={`seg ${wrap ? 'wrap' : ''}`}>
      {options.map(([key, label]) => (
        <button key={key} type="button" aria-pressed={value === key} onClick={() => onChange(key)}>
          {label}
        </button>
      ))}
    </div>
  );
}

const FAQ_ITEMS = [
  [
    'What are the time limits?',
    'A resolution is due within 72 hours of registration; accepting a complaint does not reset this. Otherwise it moves to the Escalation Box for a further 72 hours, then is forwarded to the higher authority. After a resolution is submitted, the complainant has 24 hours to accept or reject it, or it closes automatically.',
  ],
  [
    'Who can submit a resolution?',
    'Only the one authority or volunteer who accepted the complaint. A claim ends if the complaint moves to the Escalation Box, where it can be accepted again.',
  ],
  [
    'Who can accept or reject a resolution?',
    'Only the resident who filed the complaint. A rejection requires a written reason and moves the complaint straight to the Escalation Box at High Priority.',
  ],
  [
    'How does duplicate checking work?',
    'While filing a complaint, City Fix checks similar open complaints in the same locality and category so residents can join an existing thread instead of creating duplicates.',
  ],
  [
    'Can I report an issue outside my primary locality?',
    'Yes. Choose any locality or stamp GPS coordinates when registering a complaint; your primary locality stays focused on your home neighborhood broadcasts.',
  ],
];

export default function DashboardPage({ onOpenReportIssue, canInstall, onInstallApp }) {
  const { user, loading: authLoading, updateLocality, logout, setUser, refreshUser, changePassword } = useAuth();
  const navigate = useNavigate();

  const [complaints, setComplaints] = useState([]);
  const [broadcasts, setBroadcasts] = useState([]);
  const [leaderboard, setLeaderboard] = useState([]);
  const [loadingData, setLoadingData] = useState(true);
  const [nowMs, setNowMs] = useState(Date.now());

  // Administrators arrive from the admin console with ?view=... in the address.
  const isAdmin = user?.role === 'admin';
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedView = searchParams.get('view');
  const [activeView, setActiveView] = useState(() => (isAdmin && requestedView) || 'home');
  const { counts: adminCounts } = useAdminOverview(isAdmin);
  // Remembered so that signing out (or an expired session) returns an admin to the admin sign-in.
  const wasAdmin = useRef(isAdmin);
  if (user) wasAdmin.current = isAdmin;
  const [navHistory, setNavHistory] = useState([]);
  const lastOpened = useRef(null);
  const [navOpen, setNavOpen] = useState(true);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [profMenuOpen, setProfMenuOpen] = useState(false);

  const [localityScope, setLocalityScope] = useState('All');
  const [deskFilter, setDeskFilter] = useState('all');
  const [escFilter, setEscFilter] = useState('all');
  const [myFilter, setMyFilter] = useState('all');
  const [bcFilter, setBcFilter] = useState('all');
  const [bmFilter, setBmFilter] = useState('all');
  const [resTab, setResTab] = useState('accepted');
  const [serverAlerts, setServerAlerts] = useState([]);
  const [stats, setStats] = useState(null);
  const [homeStats, setHomeStats] = useState(null);
  const [clockOffset, setClockOffset] = useState(0);
  const [focusSection, setFocusSection] = useState('');
  const [searchQ, setSearchQ] = useState('');
  const [escSearchQ, setEscSearchQ] = useState('');
  const [mySearchQ, setMySearchQ] = useState('');
  const [sortBy, setSortBy] = useState('affected');

  const [activeComplaintId, setActiveComplaintId] = useState(null);
  const [activeBroadcast, setActiveBroadcast] = useState(null);
  const [showNewComplaint, setShowNewComplaint] = useState(false);
  const [showBroadcastComposer, setShowBroadcastComposer] = useState(false);
  const [showAreaModal, setShowAreaModal] = useState(false);
  const [showContactModal, setShowContactModal] = useState(false);
  const [toastMsg, setToastMsg] = useState('');

  const [resolvers, setResolvers] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [totalAvailable, setTotalAvailable] = useState(0);
  const [pageCount, setPageCount] = useState(1);
  const [editingBroadcast, setEditingBroadcast] = useState(null);
  const [bcPinned, setBcPinned] = useState(false);
  const [savedAt, setSavedAt] = useState('');
  const [busyArea, setBusyArea] = useState(false);

  const [bcLocality, setBcLocality] = useState('');
  const [bcManual, setBcManual] = useState(false);
  const [bcType, setBcType] = useState('Alert');
  const [bcTitle, setBcTitle] = useState('');
  const [bcMessage, setBcMessage] = useState('');
  const [newLocVal, setNewLocVal] = useState('');

  const showToast = useCallback((msg) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(''), 3800);
  }, []);

  const userId = user?.id;
  const prefs = user?.preferences || {};
  const compactCards = prefs.compactCards !== false;
  const bookmarks = useMemo(() => Object.fromEntries((user?.bookmarks || []).map((id) => [id, true])), [user?.bookmarks]);
  const readNotifs = useMemo(() => new Set(user?.readNotifications || []), [user?.readNotifications]);

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const loadSeq = useRef(0);
  const role = user?.role || 'citizen';

  const loadWorkspace = useCallback(async () => {
    if (!userId) return;
    const seq = (loadSeq.current += 1);
    const responder = role === 'authority' || role === 'volunteer';
    // Authorities list their assigned area; responders also always get complaints they hold or resolved.
    const listParams = { limit: 100, ...(role === 'authority' ? { area: true } : {}) };
    try {
      const [first, bcRes, lbRes, rsRes, dpRes, mineRes, alertRes] = await Promise.all([
        api.get('/complaints', { params: listParams }),
        api.get('/broadcasts'),
        api.get('/analytics/leaderboard'),
        api.get('/analytics/resolvers'),
        api.get('/analytics/departments'),
        responder ? api.get('/complaints', { params: { mine: true, limit: 200 } }) : null,
        api.get('/notifications'),
      ]);
      const more = await Promise.all(
        Array.from({ length: Math.min(pageCount, first.data.pages || 1) - 1 }, (_, i) =>
          api.get('/complaints', { params: { ...listParams, page: i + 2 } })
        )
      );
      const listed = [first, ...more].flatMap((r) => r.data.complaints || []);
      const seen = new Set(listed.map((c) => c._id));
      const data = {
        complaints: [...listed, ...(mineRes?.data.complaints || []).filter((c) => !seen.has(c._id))],
        total: first.data.total || 0,
        listed: listed.length,
        broadcasts: bcRes.data.broadcasts || [],
        leaderboard: lbRes.data.leaderboard || [],
        resolvers: rsRes.data.resolvers || [],
        departments: dpRes.data.departments || [],
        alerts: alertRes.data.notifications || [],
        savedAt: new Date().toISOString(),
      };
      if (seq !== loadSeq.current) return; // a newer refresh is already on its way
      applyData(data);
      setSavedAt('');
      saveSnapshot(userId, data);
    } catch (err) {
      if (seq !== loadSeq.current) return;
      // Offline or server unavailable: show the last copy saved on this device.
      const cached = await loadSnapshot(userId);
      if (cached) {
        applyData(cached);
        setSavedAt(cached.savedAt);
      } else {
        showToast(errorText(err, 'Could not load your workspace.'));
      }
    } finally {
      setLoadingData(false);
    }

    function applyData(data) {
      setComplaints(data.complaints);
      setTotalAvailable(Math.max(0, data.total - (data.listed ?? data.complaints.length)));
      setBroadcasts(data.broadcasts);
      setLeaderboard(data.leaderboard);
      setResolvers(data.resolvers);
      setDepartments(data.departments);
      setServerAlerts(data.alerts || []);
    }
  }, [userId, role, pageCount, showToast]);

  const loadStats = useCallback(async () => {
    if (!userId) return;
    const scope = role === 'volunteer' ? {} : { locality: localityScope };
    // The citizen statistics page covers their own locality unless another one is selected.
    if (role === 'citizen' && localityScope === 'All') scope.locality = user.primaryLocality;
    try {
      const res = await api.get('/analytics/dashboard', { params: scope });
      setStats({ ...res.data.stats, scope: res.data.scope });
      if (role === 'authority') {
        setHomeStats({ ...res.data.stats, scope: res.data.scope });
      }
    } catch {
      // The next refresh retries; previously loaded figures stay on screen.
    }
  }, [userId, role, localityScope, user?.primaryLocality, user?.serviceArea]);

  useEffect(() => {
    loadWorkspace();
  }, [loadWorkspace]);

  useEffect(() => {
    setStats(null);
  }, [localityScope]);

  useEffect(() => {
    loadStats();
  }, [loadStats]);

  // Automatic refresh: poll a small change stamp and reload data only when something changed.
  useEffect(() => {
    if (!userId) return undefined;
    let version = null;
    let lastFull = Date.now();
    let stopped = false;
    const reload = () => {
      lastFull = Date.now();
      loadWorkspace();
      loadStats();
      refreshUser().catch(() => {});
    };
    const check = async () => {
      if (stopped || document.visibilityState !== 'visible') return;
      try {
        const sent = Date.now();
        const res = await api.get('/sync');
        setClockOffset(res.data.serverTime - (sent + Date.now()) / 2);
        const changed = version !== null && res.data.version !== version;
        version = res.data.version;
        if (changed || Date.now() - lastFull >= FULL_REFRESH_MS) reload();
      } catch {
        // Offline or server waking up; try again on the next tick.
      }
    };
    check();
    const timer = setInterval(check, SYNC_MS);
    window.addEventListener(DATA_SYNCED_EVENT, reload);
    window.addEventListener('online', reload);
    document.addEventListener('visibilitychange', check);
    return () => {
      stopped = true;
      clearInterval(timer);
      window.removeEventListener(DATA_SYNCED_EVENT, reload);
      window.removeEventListener('online', reload);
      document.removeEventListener('visibilitychange', check);
    };
  }, [userId, loadWorkspace, loadStats, refreshUser]);

  // Pop-up when a complaint moves to the Escalation Box (authority preference).
  const seenEscalations = useRef(null);
  useEffect(() => {
    if (loadingData || user?.role !== 'authority') return;
    const current = complaints.filter(
      (c) => c.isEscalated && c.status !== 'verified' && c.routedDepartment === user.authorityDepartment && inAuthorityArea(c, user)
    );
    if (seenEscalations.current && prefs.escalationAlerts !== false) {
      const fresh = current.filter((c) => !seenEscalations.current.has(c._id));
      if (fresh.length) showToast(`${fresh.length} complaint(s) moved to the Escalation Box.`);
    }
    seenEscalations.current = new Set(current.map((c) => c._id));
  }, [complaints, loadingData]);

  const approved = !['pending', 'rejected'].includes(user?.approvalStatus);
  const displayName =
    role === 'admin'
      ? user?.username
      : role === 'authority'
      ? user?.authorityDepartment || user?.username
      : role === 'volunteer'
      ? user?.organizationName || user?.username
      : user?.username || 'Resident';

  const roleBadgeLabel =
    role === 'admin'
      ? 'Administrator'
      : role === 'authority'
      ? 'Authority view'
      : role === 'volunteer'
      ? `${user?.volunteerType || 'Volunteer'} view`
      : 'Citizen view';

  useEffect(() => {
    if (isAdmin && requestedView) setActiveView(requestedView);
  }, [isAdmin, requestedView]);

  const goToView = (next) => {
    if (isAdmin) {
      const page = adminPagePath(next);
      if (page) {
        navigate(page);
        return;
      }
      setSearchParams({ view: next }, { replace: true });
    }
    if (next !== activeView) {
      setNavHistory((prev) => [...prev, activeView]);
      setActiveView(next);
    }
    setMobileNavOpen(false);
    setProfMenuOpen(false);
    window.scrollTo(0, 0);
  };

  const goBack = () => {
    if (isAdmin) {
      navigate('/admin');
      return;
    }
    setNavHistory((prev) => {
      if (!prev.length) {
        setActiveView('home');
        return [];
      }
      const last = prev[prev.length - 1];
      setActiveView(last);
      return prev.slice(0, -1);
    });
  };

  const toggleBookmark = async (e, complaintId) => {
    e.stopPropagation();
    const saved = !bookmarks[complaintId];
    const list = saved ? [...(user.bookmarks || []), complaintId] : user.bookmarks.filter((id) => id !== complaintId);
    setUser({ ...user, bookmarks: list });
    try {
      await api.put(`/users/me/bookmarks/${complaintId}`, { saved });
      showToast(saved ? 'Saved to My Bookmarks.' : 'Removed from My Bookmarks.');
    } catch (err) {
      setUser(user);
      showToast(errorText(err, 'Could not update bookmarks.'));
    }
  };

  const notifications = useMemo(
    () => (user ? buildNotifications(complaints, user, serverAlerts) : []),
    [complaints, user, serverAlerts]
  );

  const unreadNotifCount = useMemo(
    () => notifications.filter((n) => !readNotifs.has(n.key)).length,
    [notifications, readNotifs]
  );

  const saveRead = async (keys) => {
    setUser({ ...user, readNotifications: [...new Set([...(user.readNotifications || []), ...keys])] });
    try {
      await api.post('/users/me/notifications/read', { keys });
    } catch {
      // Read state is refreshed from the server later.
    }
  };

  const markNotifRead = (key) => {
    if (!readNotifs.has(key)) saveRead([key]);
  };

  const markAllNotifsRead = () => {
    saveRead(notifications.map((n) => n.key));
    showToast('All notifications marked as read.');
  };

  const savePhone = async (phone) => {
    try {
      const res = await api.patch('/users/me', { phone });
      setUser(res.data.user);
      showToast('Phone number updated.');
    } catch (err) {
      showToast(errorText(err, 'Could not update the phone number.'));
    }
  };

  const savePreference = async (key, value) => {
    setUser({ ...user, preferences: { ...prefs, [key]: value } });
    try {
      await api.patch('/users/me/preferences', { [key]: value });
    } catch (err) {
      setUser(user);
      showToast(errorText(err, 'Could not save the preference.'));
    }
  };

  const scopedComplaints = useMemo(
    () =>
      complaints.filter((c) => {
        // Complaints fetched only because the authority once held them stay out of area views.
        if (role === 'authority' && !inAuthorityArea(c, user)) return false;
        return localityScope === 'All' || String(c.locality || '').toLowerCase() === localityScope.toLowerCase();
      }),
    [complaints, localityScope, role, user]
  );

  const escalatedComplaints = useMemo(
    () => scopedComplaints.filter((c) => c.isEscalated && c.status !== 'verified'),
    [scopedComplaints]
  );

  const deskComplaints = useMemo(
    () => scopedComplaints.filter((c) => !c.isEscalated || c.status === 'verified'),
    [scopedComplaints]
  );

  // Resolution Dashboard category per complaint for authorities and volunteers.
  const categories = useMemo(() => {
    const map = new Map();
    if (role === 'authority' || role === 'volunteer') {
      complaints.forEach((c) => {
        const key = resolutionCategory(c, user);
        if (key) map.set(c._id, key);
      });
    }
    return map;
  }, [complaints, user, role]);

  const myComplaints = useMemo(() => {
    if (!user) return [];
    if (role === 'citizen') return complaints.filter((c) => isParticipantOf(c, user));
    return complaints.filter((c) => categories.has(c._id));
  }, [complaints, user, role, categories]);

  const ownerPendingReviews = useMemo(
    () =>
      role === 'citizen'
        ? complaints.filter((c) => isCreatorOf(c, user) && c.status === 'fix_submitted').length
        : 0,
    [complaints, role, user]
  );

  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      setActiveComplaintId(null);
      setActiveBroadcast(null);
      setShowBroadcastComposer(false);
      setShowAreaModal(false);
      setShowContactModal(false);
      setProfMenuOpen(false);
      setMobileNavOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  if (authLoading) {
    return <div style={{ padding: '60px 24px', textAlign: 'center' }}>Loading City Fix workspace...</div>;
  }
  if (!user) {
    return <Navigate to={wasAdmin.current ? '/admin/login' : '/'} replace />;
  }
  // The admin home lives at /admin; only the shared workspace views are shown here.
  if (isAdmin && !ADMIN_WORKSPACE_VIEWS.includes(requestedView)) {
    return <Navigate to="/admin" replace />;
  }

  // Keep the open complaint (and anything typed into it) even if a refresh drops it from the list.
  const found = complaints.find((c) => c._id === activeComplaintId);
  if (found) lastOpened.current = found;
  const activeComplaint = found || (lastOpened.current?._id === activeComplaintId ? lastOpened.current : null);

  const handleComplaintUpdated = (updated) => {
    setComplaints((prev) => prev.map((c) => (c._id === updated._id ? updated : c)));
    lastOpened.current = updated;
    loadWorkspace();
    loadStats();
  };

  const openComplaint = async (id) => {
    if (!complaints.some((c) => c._id === id)) {
      try {
        const res = await api.get(`/complaints/${id}`);
        setComplaints((prev) => [res.data.complaint, ...prev]);
      } catch (err) {
        showToast(errorText(err, 'Could not open that complaint.'));
        return;
      }
    }
    setActiveComplaintId(id);
  };

  const openSection = (id, section) => {
    setFocusSection(section);
    openComplaint(id);
  };

  const findMyLocality = () => {
    if (!navigator.geolocation) {
      showToast('GPS is not available on this device.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        const here = { lat: coords.latitude, lng: coords.longitude };
        const [name, km] = Object.entries(LOCALITY_CENTERS)
          .map(([n, p]) => [n, distanceKm(here, p)])
          .sort((a, b) => a[1] - b[1])[0];
        setLocalityScope(name);
        showToast(`Nearest covered locality: ${name}${km > 5 ? ` (about ${Math.round(km)} km away)` : ''}.`);
      },
      () => showToast('Could not read your location.'),
      { timeout: 10000 }
    );
  };

  const saveServiceArea = async (points) => {
    setBusyArea(true);
    try {
      const res = await api.put('/users/me/service-area', { points });
      setUser(res.data.user);
      setLocalityScope('All');
      setPageCount(1);
      loadWorkspace();
      setShowAreaModal(false);
      showToast(points.length ? 'Demarcated area saved.' : 'Boundary cleared.');
    } catch (err) {
      showToast(errorText(err, 'Could not save the area.'));
    } finally {
      setBusyArea(false);
    }
  };

  const permitted = user.permittedLocalities?.length ? user.permittedLocalities : [user.primaryLocality];

  const openComposer = (broadcast = null) => {
    setEditingBroadcast(broadcast);
    setBcLocality(broadcast?.locality || permitted[0]);
    setBcManual(false);
    setBcType(broadcast?.type || 'Alert');
    setBcTitle(broadcast?.title || '');
    setBcMessage(broadcast?.message || '');
    setBcPinned(Boolean(broadcast?.pinned));
    setActiveBroadcast(null);
    setShowBroadcastComposer(true);
  };

  const deleteBroadcast = async (broadcast) => {
    if (!window.confirm('Delete this broadcast for all residents?')) return;
    try {
      await api.delete(`/broadcasts/${broadcast._id}`);
      setActiveBroadcast(null);
      loadWorkspace();
      showToast('Broadcast deleted.');
    } catch (err) {
      showToast(errorText(err, 'Could not delete the broadcast.'));
    }
  };

  const handleQuickAccept = async (e, c) => {
    e.stopPropagation();
    try {
      const res = await api.post(`/complaints/${c._id}/accept`, {});
      handleComplaintUpdated(res.data.complaint);
      showToast(`${formatComplaintCode(c)} accepted. Submit resolution proof when complete.`);
    } catch (err) {
      showToast(errorText(err, 'Could not accept the complaint.'));
      loadWorkspace();
    }
  };

  const handlePublishBroadcast = async (e) => {
    e.preventDefault();
    if (!bcTitle.trim() || !bcMessage.trim()) {
      showToast('Please enter both a headline and message.');
      return;
    }
    const target = permitted.find((l) => l.toLowerCase() === bcLocality.trim().toLowerCase());
    if (!target) {
      showToast(`You can broadcast only inside your assigned area: ${permitted.join(', ')}.`);
      return;
    }
    try {
      const body = {
        locality: target,
        type: bcType,
        title: bcTitle.trim(),
        message: bcMessage.trim(),
        pinned: bcPinned,
      };
      if (editingBroadcast) await api.put(`/broadcasts/${editingBroadcast._id}`, body);
      else await api.post('/broadcasts', body);
      setBcTitle('');
      setBcMessage('');
      setShowBroadcastComposer(false);
      loadWorkspace();
      showToast(`Broadcast ${editingBroadcast ? 'updated for' : 'published to'} ${target} residents.`);
    } catch (err) {
      showToast(err.response?.data?.message || 'Could not publish broadcast.');
    }
  };

  const handleLocalityUpdate = async (e) => {
    e.preventDefault();
    if (!newLocVal.trim()) return;
    try {
      const res = await updateLocality(newLocVal.trim());
      setNewLocVal('');
      showToast(res.message || 'Primary locality updated.');
      loadWorkspace();
    } catch (err) {
      showToast(err.response?.data?.message || 'Could not update locality.');
    }
  };

  const filterList = (list, filterKey, qText, sortMode = 'recent') => {
    const q = qText.trim().toLowerCase();
    return list
      .filter((c) => {
        if (!matchesFilter(c, filterKey)) return false;
        if (!q) return true;
        const hay = `${formatComplaintCode(c)} ${c.title} ${c.description} ${c.category} ${c.locality} ${c.routedDepartment} ${c.owner?.name || ''}`.toLowerCase();
        return hay.includes(q);
      })
      .sort((a, b) =>
        sortMode === 'affected'
          ? (b.supporters?.length || 1) - (a.supporters?.length || 1)
          : new Date(b.createdAt) - new Date(a.createdAt)
      );
  };

  const serverNow = nowMs + clockOffset;
  const citizenView = role === 'citizen' || role === 'admin';

  const renderComplaintCard = (c) => {
    const ui = getUiState(c, role);
    const timer = getTimerInfo(c, serverNow);
    const code = formatComplaintCode(c);
    const isMarked = Boolean(bookmarks[c._id]);
    const accepted = ownerLine(c);

    return (
      <div className="bmwrap" key={c._id}>
        <article
          className="ccard"
          data-s={ui.key}
          style={{ paddingBlock: compactCards ? '12px' : '18px' }}
          onClick={() => openSection(c._id, '')}
          tabIndex={0}
          onKeyDown={(e) => e.key === 'Enter' && e.target === e.currentTarget && openSection(c._id, '')}
        >
          <div className="complaint-ref-top">
            <small>Complaint ID</small>
            {code}
          </div>
          <h3>{c.title}</h3>
          <div className="ctags">
            <span className={`badge ${ui.badgeClass}`}>{ui.label}</span>
            {ui.tags.map((t) => (
              <span key={t.key} className={`badge ${t.badgeClass}`}>{t.label}</span>
            ))}
            <span className="chip">{c.category}</span>
            {c.forwardedToEmail && c.emailDelivery === 'sent' && (
              <span className="badge b-urgent">
                <DashIcon name="mega" /> Emailed: {c.forwardedToEmail}
              </span>
            )}
            {isCreatorOf(c, user) && (
              <span className="badge b-brass">
                <DashIcon name="user" /> Filed by you
              </span>
            )}
          </div>
          {accepted && (
            <div className={`owner-line ${c.owner.role}`}>
              <DashIcon name="shield" /> <span>{accepted}{isOwner(c, user) ? ' (you)' : ''}</span>
            </div>
          )}
          {!accepted && c.resolvedByName && (
            <div className="owner-line volunteer">
              <DashIcon name="shield" /> <span>Resolution by {c.resolvedByName}</span>
            </div>
          )}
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
          {c.authorityResponse?.message && !c.isEscalated && (
            <div className="tile-response">
              <strong>Response:</strong> {c.authorityResponse.message}
            </div>
          )}
          <div className="tmeta">
            <span>
              <DashIcon name="pin" /> {c.landmark ? `${c.landmark}, ` : ''}
              {c.locality}
              {c.coordinates?.lat != null && c.coordinates?.lng != null && (
                <>
                  {' · '}
                  <a
                    href={`https://www.google.com/maps?q=${c.coordinates.lat},${c.coordinates.lng}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(e) => e.stopPropagation()}
                    style={{ fontWeight: 700, color: 'var(--brass-2)', textDecoration: 'underline' }}
                  >
                    Map ↗
                  </a>
                </>
              )}
            </span>
            <span>{citizenView ? '▲ ' : ''}{c.supporters?.length || 1} affected</span>
            <span>{c.routedDepartment}</span>
          </div>
          <span className="time-stamp">
            {[['Registered', c.createdAt], ...milestones(c)].map(([label, at]) => `${label}: ${formatExactTime(at)}`).join(' · ')}
          </span>
          <div className="card-acts">
            <button type="button" className="btn small" onClick={(e) => { e.stopPropagation(); openSection(c._id, 'thread'); }}>
              <DashIcon name="people" /> Thread ({c.thread?.length || 0})
            </button>
            <button type="button" className="btn small" onClick={(e) => { e.stopPropagation(); openSection(c._id, 'history'); }}>
              <DashIcon name="clock" /> History ({c.history?.length || 0})
            </button>
            {canAccept(c, user) && (
              <button type="button" className="btn small primary" onClick={(e) => handleQuickAccept(e, c)}>
                <DashIcon name="check" /> {role === 'volunteer' ? 'I’ll take this on' : 'Accept'}
              </button>
            )}
          </div>
        </article>
        <button
          type="button"
          className="bm"
          aria-pressed={isMarked}
          title={isMarked ? 'Remove bookmark' : 'Bookmark'}
          onClick={(e) => toggleBookmark(e, c._id)}
        >
          <DashIcon name="mark" />
        </button>
      </div>
    );
  };

  const renderBroadcastItem = (b) => {
    const t = String(b.type || 'Update').toLowerCase();
    const badgeCls = t === 'alert' || t === 'outage' ? 'b-bad' : t === 'event' ? 'b-prog' : 'b-soft';
    return (
      <button key={b._id} type="button" className={`msg ${t}`} onClick={() => setActiveBroadcast(b)}>
        <span className="av">{getInitials(b.department)}</span>
        <span className="mb">
          <span className="mh">
            <strong style={{ color: 'var(--green)' }}>{b.department}</strong>
            <span className={`badge ${badgeCls}`}>{b.type}</span>
            <span className="hint">{b.locality}</span>
          </span>
          <span className="mt">{b.pinned ? '📌 ' : ''}{b.title}</span>
          <span className="mx">{b.message}</span>
          <span className="time-stamp">
            {b.postedByName ? `Sent by ${b.postedByName} · ` : ''}Posted: {formatExactTime(b.createdAt)}
          </span>
        </span>
      </button>
    );
  };

  const navGroups =
    role === 'admin'
      ? ADMIN_NAV.map((group) => ({
          ...group,
          items: group.items.map((item) => ({ ...item, count: adminCounts[item.countKey] })),
        }))
      : role === 'authority'
      ? [
          {
            label: 'Authority Desk',
            items: [
              { id: 'home', label: 'Home', icon: 'home' },
              { id: 'desk', label: 'Locality Complaint Desk', icon: 'clip', count: deskComplaints.length },
              { id: 'escalations', label: 'Escalation Box', icon: 'alert', count: escalatedComplaints.length },
              { id: 'resolutions', label: 'My Resolutions', icon: 'check' },
              { id: 'bookmarks', label: 'My Bookmarks', icon: 'mark' },
              { id: 'broadcast', label: 'Broadcast Channel', icon: 'mega' },
              { id: 'notifications', label: 'Notifications', icon: 'bell', count: unreadNotifCount },
              { id: 'stats', label: 'Area Statistics', icon: 'chart' },
              { id: 'authorities', label: 'Department Directory', icon: 'bldg' },
            ],
          },
          {
            label: 'Account & assistance',
            items: [
              { id: 'profile', label: 'Profile', icon: 'user' },
              { id: 'help', label: 'Help & Support', icon: 'help' },
            ],
          },
        ]
      : role === 'volunteer'
      ? [
          {
            label: `${user.volunteerType || 'Volunteer'} Desk`,
            items: [
              { id: 'home', label: 'Home', icon: 'home' },
              { id: 'desk', label: 'Locality Complaint Desk', icon: 'clip', count: deskComplaints.length },
              { id: 'escalations', label: 'Escalation Box', icon: 'alert', count: escalatedComplaints.length },
              { id: 'resolutions', label: 'My Resolutions', icon: 'check' },
              { id: 'bookmarks', label: 'My Bookmarks', icon: 'mark' },
              { id: 'notifications', label: 'Notifications', icon: 'bell', count: unreadNotifCount },
              { id: 'stats', label: 'My Statistics', icon: 'chart' },
              { id: 'broadcast', label: 'Broadcast Channel', icon: 'mega' },
            ],
          },
          {
            label: 'Recognition',
            items: [
              { id: 'badges', label: 'Badges and Ranking', icon: 'shield' },
              { id: 'ratings', label: 'Ratings', icon: 'star' },
            ],
          },
          {
            label: 'Account & assistance',
            items: [
              { id: 'profile', label: 'Profile', icon: 'user' },
              { id: 'help', label: 'Help & Support', icon: 'help' },
            ],
          },
        ]
      : [
          {
            label: 'Explore',
            items: [
              { id: 'home', label: 'Home', icon: 'home' },
              { id: 'board', label: 'Complaint Board', icon: 'clip' },
              { id: 'notifications', label: 'Notifications', icon: 'bell', count: unreadNotifCount },
              { id: 'my', label: 'My Complaints', icon: 'clip', count: ownerPendingReviews },
              { id: 'bookmarks', label: 'My Bookmarks', icon: 'mark' },
              { id: 'broadcast', label: 'Broadcast Channel', icon: 'mega' },
              { id: 'stats', label: 'Locality Statistics', icon: 'chart' },
              { id: 'authorities', label: 'Authority Information', icon: 'bldg' },
            ],
          },
          {
            label: 'Account & assistance',
            items: [
              { id: 'profile', label: 'Profile Settings', icon: 'user' },
              { id: 'help', label: 'Help & Support', icon: 'help' },
            ],
          },
        ];

  const pageTitleMap = {
    home: 'Home',
    board: 'Complaint Board',
    desk: 'Locality Complaint Desk',
    escalations: 'Escalation Box',
    resolutions: 'My Resolutions',
    my: 'My Complaints',
    bookmarks: 'My Bookmarks',
    broadcast: 'Broadcast Channel',
    notifications: 'Notifications',
    stats: role === 'admin' ? 'City Statistics' : role === 'authority' ? 'Area Statistics' : role === 'volunteer' ? 'My Statistics' : 'Locality Statistics',
    authorities: role === 'authority' ? 'Department Directory' : 'Authority Information',
    badges: 'Badges and Ranking',
    ratings: 'Ratings',
    profile: role === 'citizen' ? 'Profile Settings' : 'Profile',
    help: 'Help & Support',
  };

  const fixedCount = myComplaints.filter((c) => categories.get(c._id) === 'fully_resolved').length;

  const filteredBroadcasts = broadcasts.filter((b) => {
    if (bcFilter === 'all') return true;
    return String(b.type || '').toLowerCase() === bcFilter;
  });

  const bookmarkedComplaints = complaints.filter((c) => Boolean(bookmarks[c._id]));

  const renderLiveStatusCard = () => {
    const n = homeStats?.counts;
    const open = (key) => {
      if (key === 'total') goToView('stats');
      else if (key === 'escalated' || key === 'rejected' || key === 'urgentHigher') {
        setEscFilter(key === 'escalated' ? 'all' : key === 'urgentHigher' ? 'urgent_higher' : 'rejected');
        goToView('escalations');
      } else {
        setDeskFilter({ open: 'open', inProgress: 'in_progress', resolved: 'resolved', fullyResolved: 'fully_resolved' }[key]);
        goToView('desk');
      }
    };
    return (
      <section className="box live">
        <div className="live-h">
          <h2>{homeStats?.scope?.label || user.primaryLocality} · Live Status</h2>
          <button type="button" className="barlink" onClick={() => goToView('stats')}>
            Detailed statistics →
          </button>
        </div>
        <StatusTotals counts={n} compact onSelect={open} />
      </section>
    );
  };

  return (
    <div className={`cf-dash-root cf-${role}`}>
      <div className={`cf-app ${navOpen ? '' : 'nav-closed'}`}>
        <header className="cf-top">
          <button
            type="button"
            className="ibtn menu-btn"
            aria-label="Toggle navigation"
            onClick={() => {
              if (window.innerWidth <= 820) setMobileNavOpen((v) => !v);
              else setNavOpen((v) => !v);
            }}
          >
            <DashIcon name={(window.innerWidth <= 820 ? mobileNavOpen : navOpen) ? 'close' : 'menu'} />
          </button>

          <button type="button" className="brand-btn" onClick={() => goToView('home')}>
            <img src="/logo.jpg" alt="City Fix" />
          </button>

          <h1>{pageTitleMap[activeView] || 'Dashboard'}</h1>
          <span className="view-pill">{roleBadgeLabel}</span>
          <span className="top-gap" />

          {role === 'authority' ? (
            <button type="button" className="chip-l clickable" onClick={() => setShowAreaModal(true)}>
              <DashIcon name="map" /> {localityScope === 'All' ? 'My assigned area' : localityScope}
            </button>
          ) : (
            <span className="chip-l" title="Your registered primary locality">
              <DashIcon name="lock" /> {user.primaryLocality}
            </span>
          )}

          {role === 'citizen' && (
            <button type="button" className="tbtn reg" onClick={() => setShowNewComplaint(true)}>
              <DashIcon name="plus" /> Register
            </button>
          )}
          {role === 'authority' && (
            <button type="button" className="tbtn reg" disabled={!approved} onClick={() => openComposer()}>
              <DashIcon name="plus" /> Broadcast
            </button>
          )}

          <button
            type="button"
            className="ibtn notify-btn"
            aria-label="Notifications"
            onClick={() => goToView('notifications')}
          >
            <DashIcon name="bell" />
            {unreadNotifCount > 0 && <span className="notify-dot" />}
          </button>

          <div className="prof-wrap">
            <button type="button" className="tbtn prof-btn" onClick={() => setProfMenuOpen((v) => !v)}>
              <span className="avatar">{getInitials(displayName)}</span>
              <span className="lbl">
                <b>{displayName}</b>
                <small>{role === 'volunteer' ? user.volunteerType || 'Volunteer' : role}</small>
              </span>
              <span aria-hidden="true">▾</span>
            </button>
            {profMenuOpen && (
              <div className="pop">
                <div className="who">
                  <b>{displayName}</b>
                  <span className="hint">{user.primaryLocality}</span>
                </div>
                <button type="button" onClick={() => goToView(role === 'citizen' ? 'my' : 'stats')}>
                  <DashIcon name={role === 'citizen' ? 'clip' : 'chart'} />{' '}
                  {role === 'citizen' ? 'My Complaints' : 'Statistics'}
                </button>
                <button type="button" onClick={() => goToView('profile')}>
                  <DashIcon name="user" /> Profile
                </button>
                <button type="button" onClick={() => goToView('help')}>
                  <DashIcon name="help" /> Help &amp; Support
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setProfMenuOpen(false);
                    setShowContactModal(true);
                  }}
                >
                  <DashIcon name="phone" /> Contact City Fix
                </button>
                <button
                  type="button"
                  onClick={() => {
                    logout();
                    navigate(isAdmin ? '/admin/login' : '/');
                  }}
                >
                  <DashIcon name="out" /> Logout
                </button>
              </div>
            )}
          </div>
        </header>

        <aside className={`cf-side ${mobileNavOpen ? 'mobile-open' : ''}`}>
          <div className="side-in">
            {isAdmin && (
              <button type="button" className="nav-reg" onClick={() => goToView('applications')}>
                <DashIcon name="shield" /> Review Registrations
              </button>
            )}
            {role === 'citizen' && (
              <button type="button" className="nav-reg" onClick={() => setShowNewComplaint(true)}>
                <DashIcon name="plus" /> Register Complaint
              </button>
            )}
            {role === 'authority' && (
              <button type="button" className="nav-reg" onClick={() => setShowAreaModal(true)}>
                <DashIcon name="map" /> Demarcate Area
              </button>
            )}
            {role === 'volunteer' && (
              <button type="button" className="nav-reg" onClick={() => goToView('escalations')}>
                <DashIcon name="check" /> Take Up a Complaint
              </button>
            )}

            <nav className="nav-list">
              {navGroups.map((group) => (
                <React.Fragment key={group.label}>
                  <div className="grp">{group.label}</div>
                  {group.items.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      className={`nav-item ${activeView === item.id ? 'active' : ''}`}
                      title={item.label}
                      onClick={() => goToView(item.id)}
                    >
                      <DashIcon name={item.icon} />
                      <span>{item.label}</span>
                      {item.count > 0 && <span className="cnt">{item.count}</span>}
                    </button>
                  ))}
                </React.Fragment>
              ))}
            </nav>

            <Link className="side-privacy" to="/privacy">Privacy Policy</Link>
            <div className="connect-box">
              <div className="grp">Connect with Us</div>
              <div className="connect-links">
                <a className="soc-pill" href="https://www.instagram.com/city__fix/" target="_blank" rel="noopener noreferrer">
                  <DashIcon name="insta" /> Instagram
                </a>
                <a className="soc-pill" href="https://x.com/city__fix" target="_blank" rel="noopener noreferrer">
                  <DashIcon name="x" /> X
                </a>
              </div>
            </div>
          </div>
        </aside>
        <div
          className={`navscrim ${mobileNavOpen ? 'open' : ''}`}
          onClick={() => setMobileNavOpen(false)}
        />

        <main className="cf-main">
          {!approved && (
            <div className="notice-bar" role="status">
              {user.approvalStatus === 'rejected'
                ? 'Your registration was not approved. You can browse, but actions are disabled.'
                : 'Your account is awaiting administrator approval. You can browse; actions unlock once approved.'}
            </div>
          )}
          {savedAt && (
            <div className="notice-bar" role="status">Showing data saved on this device at {formatExactTime(savedAt)}.</div>
          )}
          {activeView !== 'home' && (
            <div className="back-row">
              <button type="button" className="btn small" onClick={goBack}>
                {isAdmin ? '← Back to overview' : '← Back'}
              </button>
            </div>
          )}

          {activeView === 'home' && !isAdmin && (
            <div className="cf-view">
              {role === 'citizen' ? (
                <>
                  <section className="hero">
                    <img className="hero-logo" src="/logo.jpg" alt="City Fix logo" />
                    <div className="hero-copy">
                      <div className="eyebrow">Citizen Grievance Portal</div>
                      <h2>
                        See something wrong in <em>your area?</em>
                      </h2>
                      <p>Add a photo, pin the spot, and we check for similar reports first.</p>
                    </div>
                    <div className="hero-acts">
                      <button type="button" className="reg-cta" onClick={() => setShowNewComplaint(true)}>
                        <DashIcon name="plus" /> Register complaint
                      </button>
                      <span className="reg-sub">Checks for duplicates and routes to your ward department</span>
                      <button type="button" className="my-cta" onClick={() => goToView('my')}>
                        <DashIcon name="clip" /> My complaints ({myComplaints.length})
                      </button>
                    </div>
                  </section>

                  <div className="home-tiles">
                    <section className="box tilebox">
                      <div className="box-h">
                        <h2>Complaint board</h2>
                        <span className="hint">{scopedComplaints.length} reports</span>
                        <button type="button" className="ibtn" onClick={() => goToView('board')} title="Expand">
                          <DashIcon name="expand" />
                        </button>
                      </div>
                      <div className="tools">
                        <div className="search">
                          <DashIcon name="search" />
                          <input
                            type="search"
                            value={searchQ}
                            onChange={(e) => setSearchQ(e.target.value)}
                            placeholder="Search complaints…"
                          />
                        </div>
                        <select value={sortBy} onChange={(e) => setSortBy(e.target.value)} aria-label="Sort complaints">
                          <option value="affected">Most affected</option>
                          <option value="recent">Most recent</option>
                        </select>
                        <FilterRow options={BOARD_FILTERS} value={deskFilter} onChange={setDeskFilter} />
                      </div>
                      <div className="box-body">
                        <div className="feed">
                          {loadingData ? (
                            <p className="hint">Loading complaints...</p>
                          ) : filterList(scopedComplaints, deskFilter, searchQ, sortBy).length === 0 ? (
                            <div className="empty-state">
                              <strong>No complaints match this filter.</strong>
                              <button type="button" className="btn small primary" onClick={() => setShowNewComplaint(true)}>
                                Register Complaint
                              </button>
                            </div>
                          ) : (
                            filterList(scopedComplaints, deskFilter, searchQ, sortBy).map(renderComplaintCard)
                          )}
                        </div>
                      </div>
                    </section>

                    <section className="box tilebox">
                      <div className="box-h">
                        <h2>Broadcast channel</h2>
                        <span className="newc">{broadcasts.length} notices</span>
                        <button type="button" className="ibtn" onClick={() => goToView('broadcast')} title="Expand">
                          <DashIcon name="expand" />
                        </button>
                        <span className="sub">Official messages for {user.primaryLocality}</span>
                      </div>
                      <div className="tools">
                        <div className="seg">
                          {['all', 'alert', 'outage', 'update', 'notice', 'event'].map((f) => (
                            <button
                              key={f}
                              type="button"
                              aria-pressed={bcFilter === f}
                              onClick={() => setBcFilter(f)}
                            >
                              {f.charAt(0).toUpperCase() + f.slice(1)}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div className="box-body">
                        <div className="msgs">
                          {filteredBroadcasts.length === 0 ? (
                            <div className="empty-state">No official broadcasts yet.</div>
                          ) : (
                            filteredBroadcasts.map(renderBroadcastItem)
                          )}
                        </div>
                      </div>
                      <div className="chfoot">
                        <DashIcon name="lock" /> Read-only channel. Messages come from city departments.
                      </div>
                    </section>
                  </div>

                  <section className="h-authority">
                    <p>One shared record for every complaint, so progress and accountability stay in plain sight.</p>
                    <button type="button" onClick={() => goToView('authorities')}>
                      Know your authorities
                    </button>
                  </section>
                </>
              ) : role === 'authority' ? (
                <>
                  <div className="top-row">
                    <section className="hero">
                      <img className="hero-logo" src="/logo.jpg" alt="City Fix logo" />
                      <div className="hero-copy">
                        <div className="eyebrow">CITY FIX · Civic Accountability &amp; Action</div>
                        <h2>
                          Every complaint deserves action. <em>Every action deserves accountability.</em>
                        </h2>
                        <p>
                          Authorities resolve within <b>72 hours</b>; citizens verify submitted resolutions within <b>24 hours</b>.
                        </p>
                      </div>
                      <button type="button" className="btn line-l small" disabled={!approved} onClick={() => openComposer()}>
                        <DashIcon name="mega" /> + Broadcast
                      </button>
                    </section>
                    {renderLiveStatusCard()}
                  </div>

                  <div className="home-tiles three-col">
                    <section className="box tilebox">
                      <div className="box-h">
                        <h2>Locality Complaint Desk</h2>
                        <span className="newc">{deskComplaints.length}</span>
                        <button type="button" className="ibtn" onClick={() => goToView('desk')}>
                          <DashIcon name="expand" />
                        </button>
                      </div>
                      <div className="tools">
                        <div className="search">
                          <DashIcon name="search" />
                          <input
                            type="search"
                            value={searchQ}
                            onChange={(e) => setSearchQ(e.target.value)}
                            placeholder="Search Complaint ID, issue…"
                          />
                        </div>
                        <FilterRow options={DESK_FILTERS} value={deskFilter} onChange={setDeskFilter} />
                      </div>
                      <div className="box-body">
                        <div className="feed">
                          {filterList(deskComplaints, deskFilter, searchQ).length === 0 ? (
                            <div className="empty-state">No complaints in this view.</div>
                          ) : (
                            filterList(deskComplaints, deskFilter, searchQ).map(renderComplaintCard)
                          )}
                        </div>
                      </div>
                    </section>

                    <section className="box tilebox escbox">
                      <div className="box-h">
                        <h2>Escalation Box</h2>
                        <span className="newc">{escalatedComplaints.length}</span>
                        <button type="button" className="ibtn" onClick={() => goToView('escalations')}>
                          <DashIcon name="expand" />
                        </button>
                      </div>
                      <div className="tools">
                        <div className="search">
                          <DashIcon name="search" />
                          <input
                            type="search"
                            value={escSearchQ}
                            onChange={(e) => setEscSearchQ(e.target.value)}
                            placeholder="Search escalations…"
                          />
                        </div>
                        <FilterRow options={BOX_FILTERS} value={escFilter} onChange={setEscFilter} />
                      </div>
                      <div className="box-body">
                        <div className="feed">
                          {filterList(escalatedComplaints, escFilter, escSearchQ).length === 0 ? (
                            <div className="empty-state">No escalated complaints right now.</div>
                          ) : (
                            filterList(escalatedComplaints, escFilter, escSearchQ).map(renderComplaintCard)
                          )}
                        </div>
                      </div>
                    </section>

                    <section className="box tilebox">
                      <div className="box-h">
                        <h2>Broadcast</h2>
                        <button type="button" className="btn small primary" disabled={!approved} onClick={() => openComposer()}>
                          + Post
                        </button>
                        <button type="button" className="ibtn" onClick={() => goToView('broadcast')}>
                          <DashIcon name="expand" />
                        </button>
                      </div>
                      <div className="tools">
                        <div className="seg">
                          {['all', 'alert', 'outage', 'update', 'notice', 'event'].map((f) => (
                            <button key={f} type="button" aria-pressed={bcFilter === f} onClick={() => setBcFilter(f)}>
                              {f.charAt(0).toUpperCase() + f.slice(1)}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div className="box-body">
                        <div className="msgs">
                          {filteredBroadcasts.length === 0 ? (
                            <div className="empty-state">No broadcasts published yet.</div>
                          ) : (
                            filteredBroadcasts.map(renderBroadcastItem)
                          )}
                        </div>
                      </div>
                      <div className="chfoot">
                        <DashIcon name="shield" /> Resident Feed · {permitted.join(', ')}
                      </div>
                    </section>
                  </div>

                  <section className="h-authority">
                    <p>One shared record for every complaint, so progress and accountability stay in plain sight.</p>
                    <button type="button" onClick={() => setShowContactModal(true)}>
                      Connect with Us
                    </button>
                  </section>
                </>
              ) : (
                <>
                  <div className="top-row single">
                    <section className="hero">
                      <img className="hero-logo" src="/logo.jpg" alt="City Fix logo" />
                      <div className="hero-copy">
                        <div className="eyebrow">City Fix · Welcome back, {displayName}</div>
                        <h2>
                          {user.volunteerType === 'NGO'
                            ? 'Put your team on the '
                            : user.volunteerType === 'Brand'
                            ? 'Back the repairs citizens '
                            : 'Fix something near '}
                          <em>
                            {user.volunteerType === 'NGO'
                              ? 'fixes that matter.'
                              : user.volunteerType === 'Brand'
                              ? 'are waiting on.'
                              : 'you today.'}
                          </em>
                        </h2>
                        <p>
                          Accept an open or escalated complaint to make it yours. Only the filing citizen can accept or reject your fix within <b>24 hours</b>.
                        </p>
                      </div>
                    </section>
                  </div>

                  <div className="home-tiles three-col">
                    <section className="box tilebox escbox">
                      <div className="box-h">
                        <h2>Escalation Box</h2>
                        <span className="newc">{escalatedComplaints.length}</span>
                        <button type="button" className="ibtn" onClick={() => goToView('escalations')}>
                          <DashIcon name="expand" />
                        </button>
                      </div>
                      <div className="tools">
                        <div className="search">
                          <DashIcon name="search" />
                          <input
                            type="search"
                            value={escSearchQ}
                            onChange={(e) => setEscSearchQ(e.target.value)}
                            placeholder="Search escalated issues…"
                          />
                        </div>
                        <FilterRow options={BOX_FILTERS} value={escFilter} onChange={setEscFilter} />
                      </div>
                      <div className="box-body">
                        <div className="feed">
                          {filterList(escalatedComplaints, escFilter, escSearchQ).length === 0 ? (
                            <div className="empty-state">No escalated complaints match this filter.</div>
                          ) : (
                            filterList(escalatedComplaints, escFilter, escSearchQ).map(renderComplaintCard)
                          )}
                        </div>
                      </div>
                    </section>

                    <section className="box tilebox">
                      <div className="box-h">
                        <h2>My Resolutions</h2>
                        <span className="newc">{myComplaints.length}</span>
                        <button type="button" className="ibtn" onClick={() => goToView('resolutions')}>
                          <DashIcon name="expand" />
                        </button>
                      </div>
                      <div className="tools">
                        <div className="search">
                          <DashIcon name="search" />
                          <input
                            type="search"
                            value={mySearchQ}
                            onChange={(e) => setMySearchQ(e.target.value)}
                            placeholder="Search my resolutions…"
                          />
                        </div>
                        <FilterRow
                          options={RESOLUTION_CATEGORIES.map(([k, label]) => [k, `${label} (${myComplaints.filter((c) => categories.get(c._id) === k).length})`])}
                          value={resTab}
                          onChange={setResTab}
                        />
                      </div>
                      <div className="box-body">
                        <div className="feed">
                          {filterList(myComplaints.filter((c) => categories.get(c._id) === resTab), 'all', mySearchQ).length === 0 ? (
                            <div className="empty-state">Nothing in this category. Complaints you take up appear here.</div>
                          ) : (
                            filterList(myComplaints.filter((c) => categories.get(c._id) === resTab), 'all', mySearchQ).map(renderComplaintCard)
                          )}
                        </div>
                      </div>
                    </section>

                    <section className="box tilebox">
                      <div className="box-h">
                        <h2>Notifications</h2>
                        {unreadNotifCount > 0 && <span className="newc">{unreadNotifCount}</span>}
                        <button type="button" className="ibtn" onClick={() => goToView('notifications')}>
                          <DashIcon name="expand" />
                        </button>
                      </div>
                      <div className="box-body">
                        <div className="feed">
                          {notifications.length === 0 ? (
                            <div className="empty-state">All caught up.</div>
                          ) : (
                            notifications.slice(0, 8).map((n) => (
                              <div
                                key={n.key}
                                className={`notify-item ${readNotifs.has(n.key) ? 'read' : 'unread'}`}
                                onClick={() => {
                                  markNotifRead(n.key);
                                  openSection(n.complaintId, n.cat === 'mention' ? 'thread' : '');
                                }}
                              >
                                <span className="ni">
                                  <DashIcon name={n.icon} />
                                </span>
                                <div>
                                  <strong style={{ fontSize: '14px' }}>{n.title}</strong>
                                  <p style={{ fontSize: '13px', color: 'var(--muted)' }}>{n.text}</p>
                                </div>
                              </div>
                            ))
                          )}
                        </div>
                      </div>
                      <div className="chfoot">
                        <DashIcon name="shield" /> {user.volunteerType || 'Volunteer'} alerts · {user.primaryLocality}
                      </div>
                    </section>
                  </div>

                  <section className="h-authority">
                    <p>One shared record for every complaint, so progress and accountability stay in plain sight.</p>
                    <button type="button" onClick={() => setShowContactModal(true)}>
                      Connect with Us
                    </button>
                  </section>
                </>
              )}
            </div>
          )}

          {(activeView === 'board' || activeView === 'desk') && (
            <div className="cf-view" key={activeView}>
              <p className="lede">
                {activeView === 'desk'
                  ? 'Complaints still inside their 72-hour resolution window, and closed ones'
                  : 'Browse every complaint'}{' '}
                {localityScope === 'All' ? (role === 'authority' ? 'in your assigned area' : 'across all covered localities') : `in ${localityScope}`}.
              </p>
              <div className="box pad" style={{ display: 'grid', gap: '12px' }}>
                <div className="tools" style={{ padding: 0, borderBottom: 0 }}>
                  <div className="search">
                    <DashIcon name="search" />
                    <input
                      type="search"
                      value={searchQ}
                      onChange={(e) => setSearchQ(e.target.value)}
                      placeholder="Search Complaint ID, title, category, or street…"
                    />
                  </div>
                  <select value={localityScope} onChange={(e) => setLocalityScope(e.target.value)} aria-label="Locality">
                    <option value="All">{role === 'authority' ? 'My assigned area' : 'All Localities'}</option>
                    {(role === 'authority' ? permitted : LOCALITIES).map((l) => (
                      <option key={l} value={l}>
                        {l}
                      </option>
                    ))}
                  </select>
                  {role !== 'authority' && (
                    <button type="button" className="btn small" onClick={findMyLocality}>
                      <DashIcon name="pin" /> Find my locality
                    </button>
                  )}
                  <FilterRow wrap options={activeView === 'desk' ? DESK_FILTERS : BOARD_FILTERS} value={deskFilter} onChange={setDeskFilter} />
                </div>
              </div>
              <div className="feed">
                {filterList(activeView === 'desk' ? deskComplaints : scopedComplaints, deskFilter, searchQ, citizenView ? sortBy : 'recent').length === 0 ? (
                  <div className="empty-state">No complaints in this view.</div>
                ) : (
                  filterList(activeView === 'desk' ? deskComplaints : scopedComplaints, deskFilter, searchQ, citizenView ? sortBy : 'recent').map(
                    renderComplaintCard
                  )
                )}
              </div>
              {totalAvailable > 0 && (
                <button type="button" className="btn small" onClick={() => setPageCount((n) => n + 1)}>
                  Load older complaints ({totalAvailable} more)
                </button>
              )}
            </div>
          )}

          {activeView === 'escalations' && (
            <div className="cf-view">
              <div className="tnote">
                <DashIcon name="alert" />
                <p>
                  <strong>Escalation Box:</strong> Complaints with no resolution within 72 hours, or whose fix the complainant rejected. One verified authority or volunteer can accept each complaint and submit a photo-verified fix. After a further 72 hours it is forwarded to the higher authority.
                </p>
              </div>
              <div className="box pad">
                <div className="tools" style={{ padding: 0, borderBottom: 0 }}>
                  <div className="search">
                    <DashIcon name="search" />
                    <input
                      type="search"
                      value={escSearchQ}
                      onChange={(e) => setEscSearchQ(e.target.value)}
                      placeholder="Search escalated complaints…"
                    />
                  </div>
                  <FilterRow wrap options={BOX_FILTERS} value={escFilter} onChange={setEscFilter} />
                </div>
              </div>
              <div className="feed">
                {filterList(escalatedComplaints, escFilter, escSearchQ).length === 0 ? (
                  <div className="empty-state">No escalated complaints match your filter.</div>
                ) : (
                  filterList(escalatedComplaints, escFilter, escSearchQ).map(renderComplaintCard)
                )}
              </div>
            </div>
          )}

          {(activeView === 'my' || activeView === 'resolutions') && (() => {
            const responder = role !== 'citizen';
            const tabs = responder ? RESOLUTION_CATEGORIES : BOARD_FILTERS.slice(1).map(([k, label]) => [k, label, '']);
            const selected = responder ? resTab : myFilter;
            const select = responder ? setResTab : setMyFilter;
            const inTab = (c, key) => (key === 'all' ? true : responder ? categories.get(c._id) === key : matchesFilter(c, key));
            const closed = myComplaints.filter((c) => inTab(c, 'fully_resolved')).length;
            const rate = myComplaints.length ? Math.round((closed / myComplaints.length) * 100) : 0;
            const shown = filterList(myComplaints.filter((c) => inTab(c, selected)), 'all', mySearchQ);
            return (
              <div className="cf-view">
                <section className="box pad">
                  <div className="activity-summary-head">
                    <div>
                      <h2>{responder ? 'My Resolutions Dashboard' : 'Complaint Activity Dashboard'}</h2>
                      <p className="hint">Choose a category to filter your list.</p>
                    </div>
                    <button type="button" className="activity-total" onClick={() => select('all')} aria-pressed={selected === 'all'}>
                      <b>{myComplaints.length}</b>
                      <small>Total</small>
                    </button>
                  </div>
                  <div className={`activity-summary-grid ${responder ? 'five' : ''}`}>
                    {tabs.map(([key, label, help]) => (
                      <button key={key} type="button" className={`act-metric m-${key}`} aria-pressed={selected === key} onClick={() => select(key)}>
                        <b>{myComplaints.filter((c) => inTab(c, key)).length}</b>
                        <span>{label}</span>
                        {help && <small>{help}</small>}
                      </button>
                    ))}
                  </div>
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px' }}>
                      <span className="hint">Overall Resolution Rate</span>
                      <strong>{rate}%</strong>
                    </div>
                    <span className="progress-track">
                      <i style={{ width: `${rate}%` }} />
                    </span>
                  </div>
                </section>

                <div className="tools" style={{ padding: 0, borderBottom: 0 }}>
                  <div className="search">
                    <DashIcon name="search" />
                    <input
                      type="search"
                      value={mySearchQ}
                      onChange={(e) => setMySearchQ(e.target.value)}
                      placeholder="Search by complaint ID, title, or locality…"
                    />
                  </div>
                  {selected !== 'all' && (
                    <button type="button" className="btn small" onClick={() => select('all')}>
                      Show all
                    </button>
                  )}
                </div>

                <div className="feed" key={selected}>
                  {shown.length === 0 ? (
                    <div className="empty-state">No complaints in this view yet.</div>
                  ) : (
                    shown.map(renderComplaintCard)
                  )}
                </div>
              </div>
            );
          })()}

          {activeView === 'bookmarks' && (
            <div className="cf-view">
              <p className="lede">Complaints you bookmarked for quick tracking.</p>
              <div className="seg wrap">
                {[
                  ['all', `All (${bookmarkedComplaints.length})`],
                  ['esc', `Escalated (${bookmarkedComplaints.filter((c) => c.isEscalated).length})`],
                  ['closed', `Fully Resolved (${bookmarkedComplaints.filter((c) => c.status === 'verified').length})`],
                ].map(([k, lbl]) => (
                  <button key={k} type="button" aria-pressed={bmFilter === k} onClick={() => setBmFilter(k)}>
                    {lbl}
                  </button>
                ))}
              </div>
              <div className="feed">
                {bookmarkedComplaints
                  .filter((c) =>
                    bmFilter === 'all' ? true : bmFilter === 'esc' ? c.isEscalated : c.status === 'verified'
                  )
                  .map(renderComplaintCard)}
                {bookmarkedComplaints.length === 0 && (
                  <div className="empty-state">
                    <strong>No bookmarks saved yet.</strong>
                    <span className="hint">Tap the bookmark icon on any complaint card to pin it here.</span>
                  </div>
                )}
              </div>
            </div>
          )}

          {activeView === 'broadcast' && (
            <div className="cf-view">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
                <p className="lede">
                  Official alerts, outage notices, and civic updates from registered departments.
                </p>
                {role === 'authority' && (
                  <button type="button" className="btn primary" disabled={!approved} onClick={() => openComposer()}>
                    <DashIcon name="plus" /> Post Broadcast
                  </button>
                )}
              </div>
              <div className="seg wrap">
                {['all', 'alert', 'outage', 'update', 'notice', 'event'].map((f) => (
                  <button key={f} type="button" aria-pressed={bcFilter === f} onClick={() => setBcFilter(f)}>
                    {f.charAt(0).toUpperCase() + f.slice(1)}
                  </button>
                ))}
              </div>
              <div className="msgs">
                {filteredBroadcasts.length === 0 ? (
                  <div className="empty-state">No broadcasts for this filter.</div>
                ) : (
                  filteredBroadcasts.map(renderBroadcastItem)
                )}
              </div>
            </div>
          )}

          {activeView === 'notifications' && (
            <div className="cf-view">
              <section className="box pad" style={{ display: 'grid', gap: '14px' }}>
                {role === 'authority' && (
                  <p className="hint">You are alerted at 10, 8, 4 and 2 hours before a deadline in your area, when a resolution is rejected, and for new messages on accepted complaints.</p>
                )}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
                  <div>
                    <h2>Recent notifications</h2>
                    <span className="hint">
                      {unreadNotifCount > 0 ? `${unreadNotifCount} unread of ${notifications.length}` : 'All caught up'}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="btn small"
                    disabled={unreadNotifCount === 0}
                    onClick={markAllNotifsRead}
                  >
                    <DashIcon name="check" /> Mark all as read
                  </button>
                </div>
                {notifications.length === 0 ? (
                  <div className="empty-state">You’re all caught up.</div>
                ) : (
                  notifications.map((n) => {
                    const isRead = readNotifs.has(n.key);
                    return (
                      <div
                        key={n.key}
                        className={`notify-item ${isRead ? 'read' : 'unread'}`}
                        onClick={() => {
                          markNotifRead(n.key);
                          openSection(n.complaintId, n.cat === 'mention' ? 'thread' : '');
                        }}
                      >
                        <span className="ni">
                          <DashIcon name={n.icon} />
                        </span>
                        <div>
                          <strong>{n.title}</strong>
                          <p>{n.text}</p>
                          <span className="hint">{formatExactTime(n.time)}</span>
                        </div>
                        <span className={`badge ${isRead ? 'b-neutral' : 'b-pend'}`}>
                          {isRead ? 'Viewed' : 'New'}
                        </span>
                      </div>
                    );
                  })
                )}
              </section>
            </div>
          )}

          {activeView === 'stats' && (() => {
            const exportCsv = () =>
              downloadCsvReport(`cityfix-${role}-statistics.csv`, role === 'volunteer' || role === 'authority' ? (role === 'volunteer' ? myComplaints : scopedComplaints) : scopedComplaints, displayName);
            return (
              <div className="cf-view stats-view">
                {role !== 'volunteer' && (
                  <label className="stat-scope">
                    <span className="hint">Locality</span>
                    <select value={localityScope} onChange={(e) => setLocalityScope(e.target.value)}>
                      <option value="All">
                        {role === 'authority' ? 'My assigned area' : role === 'admin' ? 'City-wide' : `My locality (${user.primaryLocality})`}
                      </option>
                      {(role === 'authority' ? permitted : LOCALITIES).map((l) => (
                        <option key={l} value={l}>{l}</option>
                      ))}
                    </select>
                  </label>
                )}
                {!stats ? (
                  <div className="empty-state">Calculating statistics…</div>
                ) : role === 'volunteer' ? (
                  <VolunteerStats
                    stats={stats}
                    name={displayName}
                    subtitle={`${user.volunteerType || 'Volunteer'} · ${user.primaryLocality}`}
                    onExport={exportCsv}
                    onOpen={openComplaint}
                  />
                ) : role === 'authority' ? (
                  <AreaStats stats={stats} label={stats.scope.label} department={user.authorityDepartment} onExport={exportCsv} />
                ) : (
                  <LocalityStats stats={stats} label={stats.scope.label} onExport={exportCsv} />
                )}
              </div>
            );
          })()}

          {activeView === 'authorities' && (
            <div className="cf-view">
              <p className="lede">
                Registered municipal authorities that handle civic complaints and publish verified broadcasts.
              </p>
              <div className="agrid">
                {AUTHORITIES.map((dept) => {
                  const isYou = role === 'authority' && user.authorityDepartment === dept;
                  return (
                    <article key={dept} className={`box acard ${isYou ? 'you' : ''}`}>
                      <span className="av-btn dept">{getInitials(dept)}</span>
                      {isYou && (
                        <span className="badge b-ok" style={{ position: 'absolute', right: 14, top: 14 }}>
                          <DashIcon name="shield" /> You
                        </span>
                      )}
                      <h3>{dept}</h3>
                      <span className="hint">
                        <DashIcon name="lock" /> Registered authority · locked
                      </span>
                      {(() => {
                        const d = departments.find((row) => row._id === dept);
                        return (
                          <span className="hint">
                            {d
                              ? `${d.total} routed · ${d.resolved} resolved · ${d.escalated} escalated${d.rating ? ` · ★ ${d.rating.toFixed(1)}` : ''}`
                              : 'No complaints routed yet'}
                          </span>
                        );
                      })()}
                    </article>
                  );
                })}
              </div>
            </div>
          )}

          {activeView === 'badges' && (
            <div className="cf-view">
              <section className="stats-hero-strip">
                <div>
                  <h2>Badges &amp; Community Standing</h2>
                  <p>Earn verified civic badges as citizens confirm your resolutions.</p>
                </div>
                <span className="badge b-brass">{fixedCount} Verified Fixes</span>
              </section>
              <div className="two">
                <section className="box pad">
                  <h3 style={{ marginBottom: '12px' }}>Civic Badges</h3>
                  <div className="medals">
                    {[
                      ['First Responder', 'Take up an escalated case', myComplaints.length >= 1],
                      ['Verified Partner', 'Approved community account', Boolean(user.isVerifiedPartner)],
                      ['Clean Sweep', 'Complete 3 sanitation/drain fixes', fixedCount >= 3],
                      ['City Guardian', 'Complete 10 verified resolutions', fixedCount >= 10],
                    ].map(([title, sub, earned]) => (
                      <div key={title} className={`medal ${earned ? '' : 'lock'}`}>
                        <div className="disc">
                          <DashIcon name={earned ? 'shield' : 'lock'} />
                        </div>
                        <strong>{title}</strong>
                        <span className="hint">{sub}</span>
                        <span className={`badge ${earned ? 'b-ok' : 'b-neutral'}`}>
                          {earned ? 'Earned' : 'Locked'}
                        </span>
                      </div>
                    ))}
                  </div>
                </section>
                <section className="box pad">
                  <h3 style={{ marginBottom: '12px' }}>Locality Resolution Leaderboard</h3>
                  {leaderboard.map((row, idx) => (
                    <div className="catrow" key={row.locality}>
                      <span>
                        #{idx + 1} {row.locality}
                      </span>
                      <span className="bar">
                        <i
                          style={{
                            width: `${(row.resolvedCount / (leaderboard[0]?.resolvedCount || 1)) * 100}%`,
                          }}
                        />
                      </span>
                      <strong>{row.resolvedCount}</strong>
                    </div>
                  ))}
                </section>
              </div>
              <TopResolvers resolvers={resolvers} userId={user.id} />
            </div>
          )}

          {activeView === 'ratings' && (
            <div className="cf-view">
              <p className="lede">Citizen ratings received on your verified resolutions.</p>
              <RatingBreakdown complaints={myComplaints.filter((c) => idOf(c.resolvedBy) === user.id)} />
              <section className="box pad">
                <h2 style={{ marginBottom: '10px' }}>Recent Citizen Reviews</h2>
                <div className="feed">
                  {myComplaints.filter((c) => c.rating?.stars && idOf(c.resolvedBy) === user.id).length === 0 ? (
                    <div className="empty-state">No citizen ratings yet.</div>
                  ) : (
                    myComplaints
                      .filter((c) => c.rating?.stars && idOf(c.resolvedBy) === user.id)
                      .map((c) => (
                        <div key={c._id} className="box pad" style={{ background: 'var(--ivory)' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
                            <strong>{c.title}</strong>
                            <span style={{ color: 'var(--brass)', fontWeight: 700 }}>
                              {'★'.repeat(c.rating.stars)}
                            </span>
                          </div>
                          <p className="hint" style={{ marginTop: '4px' }}>
                            {c.rating?.comment || 'Citizen verified and accepted the submitted resolution.'}
                          </p>
                        </div>
                      ))
                  )}
                </div>
              </section>
            </div>
          )}

          {activeView === 'profile' && (
            <div className="cf-view">
              <div className="two">
                <section className="box pad" style={{ display: 'grid', gap: '14px' }}>
                  <div style={{ display: 'flex', gap: '14px', alignItems: 'center' }}>
                    <span className="avatar" style={{ width: 52, height: 52, fontSize: 20 }}>
                      {getInitials(displayName)}
                    </span>
                    <div>
                      <h3>{displayName}</h3>
                      <span className="badge b-ok">
                        <DashIcon name="shield" /> {approved ? 'Verified' : 'Unapproved'} {role}
                      </span>
                    </div>
                  </div>
                  <dl className="prof-details">
                    <div>
                      <dt>Username</dt>
                      <dd>{user.username}</dd>
                    </div>
                    <div>
                      <dt>Email</dt>
                      <dd>{user.email}</dd>
                    </div>
                    <div>
                      <dt>Phone</dt>
                      <dd>{user.phone}</dd>
                    </div>
                    <div>
                      <dt>Primary Locality</dt>
                      <dd>{user.primaryLocality}</dd>
                    </div>
                    {role === 'volunteer' && (
                      <div>
                        <dt>Partner type</dt>
                        <dd>{user.volunteerType || 'Volunteer'}</dd>
                      </div>
                    )}
                    {user.authorityDepartment && (
                      <div>
                        <dt>Department</dt>
                        <dd>{user.authorityDepartment}</dd>
                      </div>
                    )}
                    {user.badgeId && (
                      <div>
                        <dt>Badge ID</dt>
                        <dd>{user.badgeId}</dd>
                      </div>
                    )}
                  </dl>
                </section>

                <section className="box pad" style={{ display: 'grid', gap: '14px', alignContent: 'start' }}>
                  <h3>Locality &amp; Dashboard Preferences</h3>
                  <p className="hint">
                    Primary Locality: <strong>{user.primaryLocality}</strong> (
                    {(user.maxLocalityChanges || 2) - (user.localityChangesUsed || 0)} changes remaining)
                  </p>
                  {(user.localityChangesUsed || 0) < (user.maxLocalityChanges || 2) && (
                    <form onSubmit={handleLocalityUpdate} style={{ display: 'flex', gap: '8px' }}>
                      <select
                        value={newLocVal}
                        onChange={(e) => setNewLocVal(e.target.value)}
                        style={{ flex: 1, padding: '8px 12px', borderRadius: '999px', border: '1px solid var(--line)' }}
                      >
                        <option value="">Select new primary locality…</option>
                        {LOCALITIES.map((l) => (
                          <option key={l} value={l}>
                            {l}
                          </option>
                        ))}
                      </select>
                      <button type="submit" className="btn small primary">
                        Update
                      </button>
                    </form>
                  )}
                  {[
                    ['compactCards', 'Compact complaint cards', 'Off gives roomier cards'],
                    ...(role === 'authority'
                      ? [['escalationAlerts', 'Auto-escalation alerts', 'Pop-up when a complaint moves to the Escalation Box']]
                      : []),
                    ['notifyEscalation', 'Escalation notifications', 'Escalated and forwarded complaints'],
                    ['notifyResolution', 'Resolution notifications', 'Submitted and verified fixes'],
                    ['notifyMention', 'Thread notifications', 'New replies on your complaints'],
                  ].map(([key, label, help]) => (
                    <label key={key} className="pref-row">
                      <span>
                        <strong>{label}</strong>
                        <br />
                        <span className="hint">{help}</span>
                      </span>
                      <input type="checkbox" checked={prefs[key] !== false} onChange={(e) => savePreference(key, e.target.checked)} />
                    </label>
                  ))}
                  {role === 'authority' && (
                    <button type="button" className="btn small" style={{ justifySelf: 'start' }} onClick={() => setShowAreaModal(true)}>
                      <DashIcon name="map" /> View or change area on map
                    </button>
                  )}
                  <PhoneForm key={user.phone} phone={user.phone} onSave={savePhone} />
                  <PasswordForm onChange={changePassword} onToast={showToast} />
                  {canInstall && (
                    <button type="button" className="btn small" style={{ justifySelf: 'start' }} onClick={onInstallApp}>
                      Install City Fix app
                    </button>
                  )}
                </section>
              </div>
            </div>
          )}

          {activeView === 'help' && (
            <div className="cf-view">
              <div className="two">
                <section className="box pad" style={{ display: 'grid', gap: '12px', alignContent: 'start' }}>
                  <h3>Report a portal issue</h3>
                  <p className="hint">
                    Trouble logging in, uploading a photo, or loading a page? Report it to team localhost:005.
                  </p>
                  <button type="button" className="btn small" style={{ justifySelf: 'start' }} onClick={onOpenReportIssue}>
                    Report a portal issue
                  </button>
                </section>
                <section className="box pad" style={{ display: 'grid', gap: '12px', alignContent: 'start' }}>
                  <h3>Need to report a civic issue?</h3>
                  <p className="hint">
                    Roads, water, garbage, drains, and streetlight issues go through Register Complaint so they auto-route to the right department.
                  </p>
                  {role === 'citizen' && (
                    <button type="button" className="btn small primary" style={{ justifySelf: 'start' }} onClick={() => setShowNewComplaint(true)}>
                      Register Complaint
                    </button>
                  )}
                </section>
              </div>
              <h2 style={{ fontSize: '21px' }}>Common questions</h2>
              <div className="faq">
                {FAQ_ITEMS.map(([q, a]) => (
                  <details key={q}>
                    <summary>{q}</summary>
                    <p>{a}</p>
                  </details>
                ))}
              </div>
            </div>
          )}
        </main>
      </div>

      <NewComplaintModal
        open={showNewComplaint}
        onClose={() => setShowNewComplaint(false)}
        defaultLocality={user.primaryLocality}
        onQueued={() => showToast('Saved on this device. It will be sent when you are online.')}
        onCreated={(nc) => {
          setComplaints((prev) => [nc, ...prev]);
          showToast('Complaint registered and routed.');
        }}
        onJoinSimilar={openComplaint}
      />

      <ComplaintDetailModal
        key={activeComplaintId || "none"}
        complaint={activeComplaint}
        user={user}
        nowMs={serverNow}
        focusSection={focusSection}
        onClose={() => setActiveComplaintId(null)}
        onUpdated={handleComplaintUpdated}
        onToast={showToast}
      />

      {activeBroadcast && (
        <div className="scrim" onClick={(e) => e.target === e.currentTarget && setActiveBroadcast(null)}>
          <div className="cf-modal" role="dialog" aria-modal="true">
            <div className="pm-h">
              <h2>{activeBroadcast.title}</h2>
              <button type="button" className="x-btn" onClick={() => setActiveBroadcast(null)}>
                ×
              </button>
            </div>
            <div className="pm-b">
              <div className="info-grid">
                <div>
                  <small>Department</small>
                  <strong>{activeBroadcast.department}</strong>
                </div>
                <div>
                  <small>Locality</small>
                  <strong>{activeBroadcast.locality}</strong>
                </div>
                <div>
                  <small>Category</small>
                  <strong>{activeBroadcast.type}</strong>
                </div>
                <div>
                  <small>Sent by</small>
                  <strong>{activeBroadcast.postedByName || activeBroadcast.department}</strong>
                </div>
                <div>
                  <small>Posted on</small>
                  <strong>{formatExactTime(activeBroadcast.createdAt)}</strong>
                </div>
              </div>
              <p style={{ fontSize: '16px', whiteSpace: 'pre-line' }}>{activeBroadcast.message}</p>
              {role === 'authority' && approved && activeBroadcast.department === user.authorityDepartment && (
                <div className="bc-acts">
                  <button type="button" className="btn small" onClick={() => openComposer(activeBroadcast)}>Edit broadcast</button>
                  <button type="button" className="btn small reject" onClick={() => deleteBroadcast(activeBroadcast)}>Delete</button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {showBroadcastComposer && (
        <div className="scrim" onClick={(e) => e.target === e.currentTarget && setShowBroadcastComposer(false)}>
          <div className="cf-modal" role="dialog" aria-modal="true">
            <div className="pm-h">
              <h2>{editingBroadcast ? 'Edit broadcast' : 'Publish Official Broadcast'}</h2>
              <button type="button" className="x-btn" onClick={() => setShowBroadcastComposer(false)}>
                ×
              </button>
            </div>
            <form className="pm-b" onSubmit={handlePublishBroadcast}>
              <div className="work-box" style={{ border: 0, padding: 0 }}>
                <label>Category</label>
                <select value={bcType} onChange={(e) => setBcType(e.target.value)}>
                  <option value="Alert">Alert</option>
                  <option value="Outage">Outage</option>
                  <option value="Notice">Notice</option>
                  <option value="Event">Event</option>
                  <option value="Update">Update</option>
                </select>
                <label>Target Locality</label>
                <select
                  value={bcManual ? '__manual' : bcLocality}
                  onChange={(e) => {
                    const manual = e.target.value === '__manual';
                    setBcManual(manual);
                    setBcLocality(manual ? '' : e.target.value);
                  }}
                >
                  {permitted.map((l) => (
                    <option key={l} value={l}>
                      {l}
                    </option>
                  ))}
                  <option value="__manual">Enter a locality name manually…</option>
                </select>
                {bcManual && (
                  <input
                    type="text"
                    value={bcLocality}
                    maxLength={80}
                    onChange={(e) => setBcLocality(e.target.value)}
                    placeholder="Locality name inside your assigned area"
                    aria-label="Locality name"
                  />
                )}
                <p className="hint">
                  Permitted area: {permitted.join(', ')}. It follows your primary locality and demarcated boundary.
                </p>
                <label>Headline</label>
                <input
                  type="text"
                  value={bcTitle}
                  onChange={(e) => setBcTitle(e.target.value)}
                  placeholder="e.g. Scheduled water supply maintenance"
                />
                <label>Details</label>
                <textarea
                  rows={4}
                  value={bcMessage}
                  onChange={(e) => setBcMessage(e.target.value)}
                  placeholder="Write clear details for residents..."
                />
                <label>
                  <input type="checkbox" checked={bcPinned} onChange={(e) => setBcPinned(e.target.checked)} /> Pin to the top of the channel
                </label>
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                <button type="button" className="btn small" onClick={() => setShowBroadcastComposer(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn small primary">
                  {editingBroadcast ? 'Save changes' : 'Publish Broadcast'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showAreaModal && (
        <div className="scrim" onClick={(e) => e.target === e.currentTarget && setShowAreaModal(false)}>
          <div className="cf-modal" role="dialog" aria-modal="true">
            <div className="pm-h">
              <h2>Demarcate Service Area</h2>
              <button type="button" className="x-btn" onClick={() => setShowAreaModal(false)}>
                ×
              </button>
            </div>
            <div className="pm-b">
              <p className="hint">
                Your Locality Complaint Desk, Escalation Box, statistics and broadcasts cover your assigned area: the boundary you draw below, or your primary locality when no boundary is set. Choose a locality to narrow the view.
              </p>
              <FilterRow
                wrap
                value={localityScope}
                options={[
                  ['All', role === 'authority' ? 'My assigned area' : 'All Localities'],
                  ...(role === 'authority' ? permitted : LOCALITIES).map((l) => [l, l]),
                ]}
                onChange={(loc) => {
                  setLocalityScope(loc);
                  setShowAreaModal(false);
                  showToast(loc === 'All' ? 'Showing your whole area.' : `Area set to ${loc}.`);
                }}
              />
              {role === 'authority' && approved && (
                <>
                  <div className="ssh">Demarcate on map</div>
                  <ServiceAreaMap initial={user.serviceArea || []} onSave={saveServiceArea} busy={busyArea} />
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {showContactModal && (
        <div className="scrim" onClick={(e) => e.target === e.currentTarget && setShowContactModal(false)}>
          <div className="cf-modal" role="dialog" aria-modal="true">
            <div className="pm-h">
              <h2>Connect with City Fix</h2>
              <button type="button" className="x-btn" onClick={() => setShowContactModal(false)}>
                ×
              </button>
            </div>
            <div className="pm-b">
              <a
                className="btn"
                href="https://www.instagram.com/city__fix/"
                target="_blank"
                rel="noopener noreferrer"
                style={{ justifyContent: 'flex-start' }}
              >
                <DashIcon name="insta" /> Instagram · @city__fix
              </a>
              <a
                className="btn"
                href="https://x.com/city__fix"
                target="_blank"
                rel="noopener noreferrer"
                style={{ justifyContent: 'flex-start' }}
              >
                <DashIcon name="x" /> X (Twitter) · @city__fix
              </a>
            </div>
          </div>
        </div>
      )}

      {toastMsg && <div className="toast">{toastMsg}</div>}
    </div>
  );
}
