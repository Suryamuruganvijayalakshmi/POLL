(function () {
  'use strict';

  const THEME_KEY = 'classpoll_theme';

  function getSavedTheme() {
    try {
      const saved = localStorage.getItem(THEME_KEY);
      if (saved === 'light' || saved === 'dark') return saved;
    } catch { /* ignore */ }
    return 'light';
  }

  function applyTheme(theme) {
    const t = theme === 'dark' ? 'dark' : 'light';
    state.theme = t;
    document.documentElement.setAttribute('data-theme', t);
    try { localStorage.setItem(THEME_KEY, t); } catch { /* ignore */ }
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.setAttribute('content', t === 'dark' ? '#0b0f17' : '#ffffff');
  }

  function toggleTheme() {
    applyTheme(state.theme === 'dark' ? 'light' : 'dark');
    render();
  }

  function themeToggleButtonHtml(id) {
    const isDark = state.theme === 'dark';
    return `<button type="button" class="theme-toggle" id="${id}" aria-label="Switch to ${isDark ? 'light' : 'dark'} theme" title="Switch to ${isDark ? 'light' : 'dark'} mode">
      ${isDark ? ICONS.sun : ICONS.moon}
      <span class="theme-toggle-label">${isDark ? 'Light' : 'Dark'}</span>
    </button>`;
  }

  // -------------------------------------------------------------------------
  // State
  // -------------------------------------------------------------------------
  const state = {
    mode: 'server', // 'server' | 'preview'
    theme: getSavedTheme(),
    health: null,
    user: null,
    sessionExpiresAt: null,
    polls: [],
    students: [],
    classrooms: [],
    activeTab: 'open', // student: 'open' | 'closed' | 'account' | 'participants'; admin: 'open' | 'students' | 'account' | 'participants'
    adminPollFilter: 'open', // 'open' | 'closed' | 'all'
    participantsPollId: null,
    participantsData: null,
    participantsSearch: '',
    studentSearch: '',
    drafts: {},
    loginRegNo: '',
    showLoginPw: false,
    showLoginHelp: false,
    authError: '',
    joinToken: null,
    joinClassroom: null,
    joinError: '',
    joinLoading: false,
    joinRegNo: '',
    joinName: '',
    showJoinPw: false,
    modal: null
  };

  const appEl = document.getElementById('app');
  const modalRoot = document.getElementById('modal-root');
  const toastContainer = document.getElementById('toast-container');

  // -------------------------------------------------------------------------
  // Helpers & Icons
  // -------------------------------------------------------------------------
  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  const ICONS = {
    logo: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><line x1="4" y1="7" x2="20" y2="7"/><line x1="4" y1="12" x2="15" y2="12"/><line x1="4" y1="17" x2="10" y2="17"/></svg>',
    polls: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>',
    users: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>',
    user: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>',
    check: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>',
    plus: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>',
    chart: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></svg>',
    back: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg>',
    copy: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
    download: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>',
    close: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>',
    trash: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/></svg>',
    edit: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>',
    reset: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/></svg>',
    sun: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><line x1="12" y1="2" x2="12" y2="5"/><line x1="12" y1="19" x2="12" y2="22"/><line x1="4.93" y1="4.93" x2="7.05" y2="7.05"/><line x1="16.95" y1="16.95" x2="19.07" y2="19.07"/><line x1="2" y1="12" x2="5" y2="12"/><line x1="19" y1="12" x2="22" y2="12"/><line x1="4.93" y1="19.07" x2="7.05" y2="16.95"/><line x1="16.95" y1="7.05" x2="19.07" y2="4.93"/></svg>',
    moon: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>',
    link: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>',
    archive: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="21 8 21 21 3 21 3 8"/><rect x="1" y="3" width="22" height="5"/><line x1="10" y1="12" x2="14" y2="12"/></svg>'
  };

  function buildJoinUrl(token) {
    if (!token) return '';
    try {
      return `${window.location.origin}/?join=${encodeURIComponent(token)}`;
    } catch {
      return `/?join=${encodeURIComponent(token)}`;
    }
  }

  function clearJoinUrlParam() {
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.has('join')) {
        url.searchParams.delete('join');
        window.history.replaceState({}, '', url.pathname + url.search + url.hash);
      }
    } catch { /* ignore */ }
  }

  function liveBadgeHtml() {
    return '<span class="live-badge" title="Updates automatically every few seconds"><span class="live-dot" aria-hidden="true"></span>Live</span>';
  }

  let liveSyncTimer = null;
  let liveSyncBusy = false;

  function startLiveSync() {
    if (liveSyncTimer) return;
    liveSyncTimer = setInterval(liveSyncTick, 8000);
  }

  async function liveSyncTick() {
    if (liveSyncBusy || document.hidden) return;
    if (!state.user || state.user.mustChangePassword || state.modal) return;
    const activeEl = document.activeElement;
    if (activeEl && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA' || activeEl.tagName === 'SELECT')) {
      return;
    }

    liveSyncBusy = true;
    try {
      if (state.activeTab === 'participants' && state.participantsPollId) {
        const fresh = await api('GET', `/api/polls/${encodeURIComponent(state.participantsPollId)}/participants`);
        if (JSON.stringify(fresh) !== JSON.stringify(state.participantsData)) {
          state.participantsData = fresh;
          render();
        }
      } else if (state.activeTab === 'open') {
        const pollsData = await api('GET', '/api/polls');
        const nextPolls = pollsData.polls || [];
        let changed = JSON.stringify(nextPolls) !== JSON.stringify(state.polls);
        if (changed) {
          state.polls = nextPolls;
          for (const p of state.polls) {
            if (!state.drafts[p.id]) state.drafts[p.id] = p.myResponse ? [...p.myResponse.optionIds] : [];
          }
        }
        if (state.user.isSuperAdmin) {
          try {
            const clsData = await api('GET', '/api/super/classrooms');
            const nextCls = clsData.classrooms || [];
            if (JSON.stringify(nextCls) !== JSON.stringify(state.classrooms)) {
              state.classrooms = nextCls;
              changed = true;
            }
          } catch { /* ignore */ }
        }
        if (changed) render();
      } else if (state.activeTab === 'classrooms' && state.user.isSuperAdmin) {
        const clsData = await api('GET', '/api/super/classrooms');
        const nextCls = clsData.classrooms || [];
        if (JSON.stringify(nextCls) !== JSON.stringify(state.classrooms)) {
          state.classrooms = nextCls;
          render();
        }
      }
    } catch {
      // silent background sync retry next tick
    } finally {
      liveSyncBusy = false;
    }
  }

  function toast(message, type = 'default') {
    const el = document.createElement('div');
    el.className = `toast ${type !== 'default' ? `toast-${type}` : ''}`;
    el.textContent = message;
    toastContainer.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transition = 'opacity 0.2s';
      setTimeout(() => el.remove(), 220);
    }, 3400);
  }

  function formatDateTime(iso) {
    if (!iso) return 'No deadline';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return 'No deadline';
    return d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  }

  function toDatetimeLocalValue(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function deadlineStatus(poll) {
    if (poll.status !== 'open') return { text: 'Closed', cls: 'badge-neutral' };
    if (!poll.deadline) return { text: 'No deadline', cls: 'badge-neutral' };
    const ms = Date.parse(poll.deadline) - Date.now();
    if (ms <= 0) return { text: `Ended ${formatDateTime(poll.deadline)}`, cls: 'badge-danger' };
    if (ms / 3600000 < 24) return { text: `Due soon · ${formatDateTime(poll.deadline)}`, cls: 'badge-warning' };
    return { text: `Closes ${formatDateTime(poll.deadline)}`, cls: 'badge-neutral' };
  }

  async function copyText(text, okMsg) {
    try {
      await navigator.clipboard.writeText(text);
      toast(okMsg || 'Copied!', 'success');
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); toast(okMsg || 'Copied!', 'success'); }
      catch { toast('Could not copy automatically.', 'error'); }
      ta.remove();
    }
  }

  function triggerDownload(content, filename, mime) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  // -------------------------------------------------------------------------
  // API Client
  // -------------------------------------------------------------------------
  async function api(method, path, body) {
    if (state.mode === 'preview') {
      return window.ClassPollDemo.request(method, path, body || {});
    }
    const opts = { method, credentials: 'same-origin', headers: {} };
    if (body !== undefined) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
    const res = await fetch(path, opts);
    let data = null;
    try { data = await res.json(); } catch { data = null; }
    if (!res.ok) {
      const err = new Error((data && data.error) || `Request failed (${res.status})`);
      err.status = res.status;
      if (data && data.code) err.code = data.code;
      throw err;
    }
    return data;
  }

  // -------------------------------------------------------------------------
  // Boot & Data Loading (Always uses live backend on http/https!)
  // -------------------------------------------------------------------------
  function setLoaderStatus(text) {
    const el = document.getElementById('loader-status');
    if (el) el.textContent = text;
  }

  function finishLoaderAndRender(bootStart) {
    const loader = appEl.querySelector('.lp-loader');
    const prefersReduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const minVisibleMs = prefersReduced ? 0 : 480;
    const waitMs = Math.max(0, minVisibleMs - (Date.now() - bootStart));

    if (!loader || prefersReduced) {
      startLiveSync();
      render();
      return;
    }

    setTimeout(() => {
      loader.classList.add('is-leaving');
      setTimeout(() => {
        startLiveSync();
        render();
      }, 280);
    }, waitMs);
  }

  async function init() {
    const bootStart = Date.now();
    applyTheme(state.theme);
    try {
      const params = new URLSearchParams(window.location.search);
      const rawJoin = params.get('join');
      if (rawJoin && rawJoin.trim()) {
        state.joinToken = rawJoin.trim().toUpperCase();
      }
    } catch { /* ignore */ }

    if (window.location.protocol === 'file:' && window.ClassPollDemo) {
      state.mode = 'preview';
      setLoaderStatus('Opening local preview…');
      state.health = await window.ClassPollDemo.request('GET', '/api/health');
    } else {
      state.mode = 'server';
      setLoaderStatus('Connecting to workspace…');
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 8000);
        const res = await fetch('/api/health', { signal: controller.signal, credentials: 'same-origin' });
        clearTimeout(timer);
        const health = await res.json().catch(() => null);
        state.health = health;
        if (!res.ok || !health || !health.ok) {
          state.authError = (health && health.error) || 'Could not reach the database right now. Please try again in a moment.';
        }
      } catch {
        state.authError = 'Could not reach the server. Please check your connection and refresh.';
      }
    }

    try {
      setLoaderStatus('Checking session…');
      const me = await api('GET', '/api/auth/me');
      state.user = me.user;
      state.sessionExpiresAt = me.sessionExpiresAt || null;
      state.authError = '';
      if (state.joinToken) {
        state.joinToken = null;
        clearJoinUrlParam();
      }
      if (!state.user.mustChangePassword) {
        setLoaderStatus('Loading classroom polls…');
        await refreshAuthedData();
      }
    } catch {
      state.user = null;
      state.sessionExpiresAt = null;
      if (state.joinToken) {
        setLoaderStatus('Opening classroom invite…');
        state.joinLoading = true;
        try {
          const info = await api('GET', `/api/classrooms/join/${encodeURIComponent(state.joinToken)}`);
          state.joinClassroom = info.classroom;
          state.joinError = '';
        } catch (err) {
          state.joinClassroom = null;
          state.joinError = err.message || 'This classroom invite link is invalid or expired.';
        } finally {
          state.joinLoading = false;
        }
      }
    }
    finishLoaderAndRender(bootStart);
  }

  async function refreshAuthedData() {
    if (!state.user || state.user.mustChangePassword) return;
    const pollsData = await api('GET', '/api/polls');
    state.polls = pollsData.polls || [];
    for (const p of state.polls) {
      if (!state.drafts[p.id]) {
        state.drafts[p.id] = p.myResponse ? [...p.myResponse.optionIds] : [];
      }
    }
    if (state.user.role === 'admin') {
      const stuData = await api('GET', '/api/admin/students');
      state.students = stuData.students || [];
    }
    if (state.user.isSuperAdmin) {
      try {
        const clsData = await api('GET', '/api/super/classrooms');
        state.classrooms = clsData.classrooms || [];
      } catch { /* ignore */ }
    }
    if (state.activeTab === 'participants' && state.participantsPollId) {
      try {
        state.participantsData = await api('GET', `/api/polls/${encodeURIComponent(state.participantsPollId)}/participants`);
      } catch {
        state.activeTab = 'open';
        state.participantsPollId = null;
        state.participantsData = null;
      }
    }
  }

  function hydrateProgressBars(root) {
    root.querySelectorAll('[data-width]').forEach((el) => {
      const w = Number(el.getAttribute('data-width')) || 0;
      el.style.width = `${Math.max(0, Math.min(100, w))}%`;
    });
  }

  function render() {
    if (!state.user) {
      state.modal = null;
      if (state.joinToken) renderJoinScreen();
      else renderAuthScreen();
    } else {
      if (state.user.mustChangePassword) {
        state.modal = { type: 'force-change-password', error: '' };
      } else if (state.modal && state.modal.type === 'force-change-password') {
        state.modal = null;
      }
      renderAppShell();
    }
    renderModal();
    hydrateProgressBars(document);
    drawCharts();
  }

  // -------------------------------------------------------------------------
  // High-DPI In-Site Charts (Donut + Horizontal Bar Graph)
  // -------------------------------------------------------------------------
  function drawCharts() {
    if (state.activeTab !== 'participants' || !state.participantsData) return;
    const { totals, options = [] } = state.participantsData;
    const dpr = Math.min(2, window.devicePixelRatio || 1);

    const isDarkTheme = state.theme === 'dark';
    const chartText = isDarkTheme ? '#F1F5F9' : '#0F172A';
    const chartSub = isDarkTheme ? '#CBD5E1' : '#475569';
    const chartTrack = isDarkTheme ? 'rgba(148,163,184,0.22)' : '#E2E8F0';

    // 1. Completion Donut Chart
    const donut = document.getElementById('completion-donut-canvas');
    if (donut) {
      const size = 170;
      donut.width = size * dpr;
      donut.height = size * dpr;
      const ctx = donut.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const cx = size / 2;
      const cy = size / 2;
      const r = 64;
      const lw = 22;

      ctx.lineWidth = lw;
      ctx.lineCap = 'butt';

      if (totals.totalStudents === 0) {
        ctx.strokeStyle = chartTrack;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.stroke();
      } else if (totals.polledCount === 0) {
        ctx.strokeStyle = '#E11D48';
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.stroke();
      } else if (totals.unpolledCount === 0) {
        ctx.strokeStyle = '#059669';
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        const start = -Math.PI / 2;
        const polledEnd = start + (totals.polledCount / totals.totalStudents) * Math.PI * 2;
        ctx.strokeStyle = '#059669';
        ctx.beginPath();
        ctx.arc(cx, cy, r, start, polledEnd);
        ctx.stroke();

        ctx.strokeStyle = '#E11D48';
        ctx.beginPath();
        ctx.arc(cx, cy, r, polledEnd, start + Math.PI * 2);
        ctx.stroke();
      }

      ctx.fillStyle = chartText;
      ctx.font = '800 26px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${totals.responseRate}%`, cx, cy - 6);

      ctx.fillStyle = chartSub;
      ctx.font = '700 10.5px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      ctx.fillText('POLLED', cx, cy + 15);
    }

    // 2. Option Breakdown Horizontal Bar Graph (Admin)
    const bar = document.getElementById('option-bar-canvas');
    if (bar && options.length > 0) {
      const wrapW = Math.max(240, Math.floor(bar.parentElement.clientWidth || 420));
      const rowH = 38;
      const topPad = 10;
      const bottomPad = 14;
      const h = Math.max(150, topPad + options.length * rowH + bottomPad);
      bar.style.height = `${h}px`;
      bar.width = wrapW * dpr;
      bar.height = h * dpr;
      const ctx = bar.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, wrapW, h);

      const colors = isDarkTheme
        ? ['#60A5FA', '#818CF8', '#38BDF8', '#A78BFA', '#34D399', '#FBBF24', '#FB7185']
        : ['#1D4ED8', '#0284C7', '#4F46E5', '#7C3AED', '#059669', '#D97706', '#E11D48'];
      const maxScale = Math.max(1, ...options.map((o) => (o.limit ? Math.max(o.limit, o.count) : o.count)));
      const padX = 2;
      const barW = wrapW - padX * 2;

      options.forEach((opt, i) => {
        const y = topPad + i * rowH;
        const label = opt.label.length > 36 ? opt.label.slice(0, 33) + '...' : opt.label;
        const countTxt = `${opt.count}${opt.limit ? ` / ${opt.limit}` : ''} (${opt.percentOfPolled}%)${opt.isFull ? ' FULL' : ''}`;

        ctx.fillStyle = chartText;
        ctx.font = '600 12.5px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillText(label, padX, y);

        ctx.fillStyle = opt.isFull ? (isDarkTheme ? '#FDA4AF' : '#BE123C') : chartSub;
        ctx.font = '600 12px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
        ctx.textAlign = 'right';
        ctx.fillText(countTxt, wrapW - padX, y);

        // Bar track
        const ty = y + 19;
        const th = 11;
        ctx.fillStyle = chartTrack;
        roundRect(ctx, padX, ty, barW, th, 5);
        ctx.fill();

        const ratio = Math.min(1, opt.count / maxScale);
        if (ratio > 0) {
          ctx.fillStyle = opt.isFull ? '#D97706' : colors[i % colors.length];
          roundRect(ctx, padX, ty, Math.max(6, barW * ratio), th, 5);
          ctx.fill();
        }
      });
    }
  }

  function roundRect(ctx, x, y, w, h, r) {
    const rad = Math.min(r, h / 2, w / 2);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
  }

  // -------------------------------------------------------------------------
  // Auth Screen (Register Number / Admin ID Login — stays signed in!)
  // -------------------------------------------------------------------------
  function getInitials(name) {
    const parts = String(name || 'U').trim().split(/\s+/).filter(Boolean);
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }

  function renderJoinScreen() {
    const cls = state.joinClassroom;
    appEl.innerHTML = `
      <div class="auth-theme-bar">${themeToggleButtonHtml('join-theme-btn')}</div>
      <main class="auth-shell">
        <div class="auth-card">
          <div class="brand-row">
            <span class="lp-mark lp-mark-sm" aria-hidden="true"><i></i><i></i></span>
            <div>
              <h1 class="brand-title">LostPoll</h1>
              <p class="brand-subtitle">Student Classroom Invite · by Zenithway Solutions</p>
            </div>
          </div>

          ${state.joinLoading ? `
            <div class="empty-state mt-10"><div class="spinner"></div><p>Checking invite link…</p></div>
          ` : !cls ? `
            <div class="alert alert-error mt-10" role="alert">${esc(state.joinError || 'This classroom invite link is invalid or expired.')}</div>
            <button type="button" class="btn btn-primary btn-block" id="join-go-login-btn">Go to Sign in</button>
          ` : `
            <div class="join-cls-banner">
              <strong>${esc(cls.name)}${cls.section ? ` · ${esc(cls.section)}` : ''}</strong>
              Sign up below to join this classroom directly.
            </div>
            <form id="join-signup-form" novalidate>
              <div class="field">
                <label for="join-reg">Register Number</label>
                <input id="join-reg" class="input uppercase-input" type="text" autocomplete="username" placeholder="e.g. 927625BAM064" value="${esc(state.joinRegNo)}" required />
              </div>
              <div class="field">
                <label for="join-name">Full Name</label>
                <input id="join-name" class="input uppercase-input" type="text" autocomplete="name" placeholder="e.g. YOUR FULL NAME" value="${esc(state.joinName)}" required />
              </div>
              <div class="field">
                <label for="join-password">Create Password</label>
                <div class="pw-wrap">
                  <input id="join-password" class="input" type="${state.showJoinPw ? 'text' : 'password'}" autocomplete="new-password" placeholder="At least 6 characters" required />
                  <button type="button" class="pw-toggle" id="join-pw-toggle-btn">${state.showJoinPw ? 'Hide' : 'Show'}</button>
                </div>
              </div>
              <div class="field">
                <label for="join-confirm">Confirm Password</label>
                <input id="join-confirm" class="input" type="${state.showJoinPw ? 'text' : 'password'}" autocomplete="new-password" placeholder="Re-enter your password" required />
              </div>
              ${state.joinError ? `<div class="alert alert-error" role="alert">${esc(state.joinError)}</div>` : ''}
              <button type="submit" class="btn btn-primary btn-block" id="join-submit-btn">Join ${esc(cls.name)}</button>
            </form>
            <div class="login-help-toggle">
              <button type="button" class="btn btn-ghost btn-sm" id="join-go-login-btn">Already have an account? Sign in</button>
            </div>
          `}
        </div>
        <p class="auth-privacy-note">LostPoll by Zenithway Solutions · Separate isolated database tables per classroom</p>
      </main>
    `;

    const themeBtn = document.getElementById('join-theme-btn');
    if (themeBtn) themeBtn.addEventListener('click', toggleTheme);

    const goLogin = document.getElementById('join-go-login-btn');
    if (goLogin) {
      goLogin.addEventListener('click', () => {
        state.joinToken = null;
        state.joinClassroom = null;
        state.joinError = '';
        clearJoinUrlParam();
        render();
      });
    }

    const pwToggle = document.getElementById('join-pw-toggle-btn');
    if (pwToggle) {
      pwToggle.addEventListener('click', () => {
        state.joinRegNo = (document.getElementById('join-reg') || {}).value || '';
        state.joinName = (document.getElementById('join-name') || {}).value || '';
        const pwVal = (document.getElementById('join-password') || {}).value || '';
        const cfVal = (document.getElementById('join-confirm') || {}).value || '';
        state.showJoinPw = !state.showJoinPw;
        renderJoinScreen();
        const pEl = document.getElementById('join-password');
        const cEl = document.getElementById('join-confirm');
        if (pEl) pEl.value = pwVal;
        if (cEl) cEl.value = cfVal;
      });
    }

    const form = document.getElementById('join-signup-form');
    if (form) {
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const regNo = document.getElementById('join-reg').value.trim().toUpperCase();
        const name = document.getElementById('join-name').value.trim().toUpperCase();
        const password = document.getElementById('join-password').value;
        const confirmPw = document.getElementById('join-confirm').value;
        state.joinRegNo = regNo;
        state.joinName = name;
        state.joinError = '';

        if (regNo.length < 3) { state.joinError = 'Please enter a valid Register Number.'; renderJoinScreen(); return; }
        if (name.length < 2) { state.joinError = 'Please enter your full name.'; renderJoinScreen(); return; }
        if (password.length < 6) { state.joinError = 'Password must be at least 6 characters.'; renderJoinScreen(); return; }
        if (password !== confirmPw) { state.joinError = 'Passwords do not match.'; renderJoinScreen(); return; }

        const btn = document.getElementById('join-submit-btn');
        btn.disabled = true;
        btn.textContent = 'Joining…';
        try {
          const data = await api('POST', `/api/classrooms/join/${encodeURIComponent(state.joinToken)}`, { regNo, name, password });
          state.user = data.user;
          state.joinToken = null;
          state.joinClassroom = null;
          state.joinError = '';
          state.activeTab = 'open';
          state.drafts = {};
          clearJoinUrlParam();
          await refreshAuthedData();
          try {
            const me = await api('GET', '/api/auth/me');
            state.sessionExpiresAt = me.sessionExpiresAt || null;
          } catch { /* ignore */ }
          toast(data.message || 'Welcome to LostPoll!', 'success');
          render();
        } catch (err) {
          state.joinError = err.message;
          renderJoinScreen();
        }
      });
    }
  }

  function renderInviteCard(compact) {
    const token = state.user && state.user.joinToken;
    if (!token) return '';
    const url = buildJoinUrl(token);
    const clsLabel = state.user.classroomName || 'Classroom';
    return `
      <section class="invite-card ${compact ? 'invite-card-compact' : ''}">
        <div class="invite-head">
          <h2 class="invite-title">${ICONS.link} Student invite link</h2>
          ${state.user.classroomTablePrefix ? `<span class="table-prefix-pill" title="Isolated database tables for this classroom">${esc(state.user.classroomTablePrefix)}_*</span>` : ''}
        </div>
        ${compact ? '' : `<p class="invite-desc">Share this link on WhatsApp so students can sign up directly into <strong>${esc(clsLabel)}</strong>.</p>`}
        <div class="invite-row">
          <div class="invite-url-box" title="${esc(url)}">${esc(url)}</div>
          <div class="invite-actions">
            <button type="button" class="btn btn-primary btn-sm" data-copy-invite-url="${esc(url)}">${ICONS.copy} Copy link</button>
            <button type="button" class="btn btn-whatsapp btn-sm" data-share-invite-wa="${esc(url)}">WhatsApp</button>
            <button type="button" class="btn btn-secondary btn-sm" data-regen-invite>${ICONS.reset} New link</button>
          </div>
        </div>
      </section>
    `;
  }

  function bindInviteCardHandlers() {
    appEl.querySelectorAll('[data-copy-invite-url]').forEach((btn) => {
      btn.addEventListener('click', () => copyText(btn.dataset.copyInviteUrl, 'Student invite link copied!'));
    });
    appEl.querySelectorAll('[data-share-invite-wa]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const msg = `Join *${state.user.classroomName || 'LostPoll'}* on LostPoll (by Zenithway Solutions) to vote in classroom polls:\n${btn.dataset.shareInviteWa}`;
        copyText(msg, 'WhatsApp message copied!');
      });
    });
    appEl.querySelectorAll('[data-regen-invite]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        try {
          const data = await api('POST', '/api/admin/invite/regenerate');
          state.user.joinToken = data.joinToken;
          toast(data.message || 'New invite link generated!', 'success');
          render();
        } catch (err) {
          toast(err.message, 'error');
          btn.disabled = false;
        }
      });
    });
  }

  let heroCounterTimer = null;
  let heroReelTimer = null;

  function initHeroMotionCounter() {
    if (heroCounterTimer) { clearInterval(heroCounterTimer); heroCounterTimer = null; }
    if (heroReelTimer) { clearInterval(heroReelTimer); heroReelTimer = null; }

    const stage = document.getElementById('lp-mg-stage');
    const card = document.getElementById('lp-mg-card');
    const pctEl = document.getElementById('lp-mg-pct');
    const countEl = document.getElementById('lp-mg-count');
    if (!stage) return;

    const tabs = Array.from(stage.querySelectorAll('[data-mg-tab]'));
    const panels = Array.from(stage.querySelectorAll('[data-mg-panel]'));
    const prefersReduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let activeIdx = 0;
    let act0Started = Date.now();

    const setAct = (idx) => {
      activeIdx = idx;
      if (idx === 0) act0Started = Date.now();
      tabs.forEach((t, i) => {
        const on = i === idx;
        t.classList.toggle('is-active', on);
        t.setAttribute('aria-selected', on ? 'true' : 'false');
      });
      panels.forEach((p, i) => {
        const on = i === idx;
        p.classList.toggle('is-active', on);
        p.setAttribute('aria-hidden', on ? 'false' : 'true');
        if (on) {
          // Force crisp restart of CSS animations inside the activated act
          void p.offsetWidth;
        }
      });
    };

    tabs.forEach((t) => {
      t.addEventListener('click', () => {
        const next = Number(t.dataset.mgTab) || 0;
        setAct(next);
        if (heroReelTimer) {
          clearInterval(heroReelTimer);
          heroReelTimer = setInterval(() => {
            if (!document.body.contains(stage)) { clearInterval(heroReelTimer); heroReelTimer = null; return; }
            setAct((activeIdx + 1) % panels.length);
          }, 5200);
        }
      });
    });

    if (prefersReduced) {
      if (pctEl) pctEl.textContent = '100%';
      if (countEl) countEl.textContent = '62 / 62';
      setAct(0);
      return;
    }

    // Auto-cycle the 3-act motion reel smoothly
    heroReelTimer = setInterval(() => {
      if (!document.body.contains(stage)) {
        clearInterval(heroReelTimer);
        heroReelTimer = null;
        return;
      }
      setAct((activeIdx + 1) % panels.length);
    }, 5200);

    // Subtle desktop perspective tilt on the hero motion stage
    if (card && window.matchMedia && window.matchMedia('(pointer: fine)').matches) {
      stage.addEventListener('pointermove', (e) => {
        const r = stage.getBoundingClientRect();
        const nx = (e.clientX - r.left) / r.width - 0.5;
        const ny = (e.clientY - r.top) / r.height - 0.5;
        card.style.transform = `perspective(1100px) rotateX(${(-ny * 4.5).toFixed(2)}deg) rotateY(${(nx * 5.5).toFixed(2)}deg)`;
      });
      stage.addEventListener('pointerleave', () => {
        card.style.transform = '';
      });
    }

    // Live ticking counter synced to Act 1 (0 -> 62 / 62)
    if (pctEl && countEl) {
      const cycleMs = 5200;
      const total = 62;
      const tick = () => {
        if (!document.body.contains(pctEl)) {
          clearInterval(heroCounterTimer);
          heroCounterTimer = null;
          return;
        }
        if (activeIdx !== 0) return;
        const t = ((Date.now() - act0Started) % cycleMs) / cycleMs;
        let progress;
        if (t < 0.08) progress = 0;
        else if (t < 0.62) {
          const u = (t - 0.08) / 0.54;
          progress = 1 - Math.pow(1 - u, 3);
        } else {
          progress = 1;
        }
        pctEl.textContent = `${Math.round(progress * 100)}%`;
        countEl.textContent = `${Math.round(progress * total)} / ${total}`;
      };
      tick();
      heroCounterTimer = setInterval(tick, 65);
    }
  }

  let revealObserver = null;
  let landingHeroPlayed = false;

  function initLandingReveal() {
    if (revealObserver) {
      revealObserver.disconnect();
      revealObserver = null;
    }
    const landing = appEl.querySelector('.lp-landing');
    if (!landing) return;

    // Prevent replaying hero entrance when toggling Show/Hide password or theme
    if (landingHeroPlayed) {
      landing.classList.add('lp-no-hero-anim');
    } else {
      landingHeroPlayed = true;
    }

    const targets = landing.querySelectorAll('[data-reveal]');
    if (!targets.length) return;

    const prefersReduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced || typeof IntersectionObserver !== 'function') {
      targets.forEach((el) => el.classList.add('is-visible'));
      return;
    }

    landing.classList.add('lp-reveal-ready');
    revealObserver = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible');
            revealObserver.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.12, rootMargin: '0px 0px -32px 0px' }
    );

    targets.forEach((el) => revealObserver.observe(el));
  }

  function renderAuthScreen() {
    appEl.innerHTML = `
      <div class="lp-landing">
        <header class="lp-nav lp-nav-furns">
          <div class="lp-nav-inner">
            <a class="lp-nav-brand" href="#top" aria-label="LostPoll home">
              <span class="lp-mark lp-mark-sm" aria-hidden="true"><i></i><i></i></span>
              <span class="lp-nav-brand-text">LostPoll</span>
            </a>
            <nav class="lp-nav-links lp-nav-links-caps" aria-label="Primary">
              <a href="#login">Sign in</a>
              <a href="#launch-film">Film</a>
              <a href="#how-it-works">Features</a>
              <a href="#products">Products</a>
              <a href="#contact">Contact</a>
            </nav>
            <div class="lp-nav-end">
              ${themeToggleButtonHtml('auth-theme-btn')}
              <button type="button" class="lp-nav-cta lp-nav-cta-caps" id="hero-create-cls-btn">Create classroom</button>
            </div>
          </div>
        </header>

        <section class="lp-furns-hero" id="top">
          <div class="lp-furns-center">
            <div class="lp-furns-brand">
              <span class="lp-mark lp-mark-hero lp-mark-blink" aria-hidden="true"><i></i><i></i></span>
              <span class="lp-furns-wordmark">LostPoll</span>
            </div>

            <h1 class="lp-furns-tagline">
              <span>A Powerful</span>
              <span class="lp-word-rotor lp-furns-rotor" aria-live="off">
                <span class="lp-rotor-track">
                  <span>Real-Time</span>
                  <span>Isolated</span>
                  <span>Paperless</span>
                  <span>Real-Time</span>
                </span>
              </span>
              <span>Polling Solution.</span>
            </h1>

            <div class="lp-furns-badges" aria-label="Platform stack">
              <span class="lp-furns-badge lp-fb-edge" title="Live Edge Sync on Cloudflare">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>
              </span>
              <span class="lp-furns-badge lp-fb-db" title="Isolated PostgreSQL Tables per Classroom">
                <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"/><path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"/></svg>
              </span>
              <span class="lp-furns-badge lp-fb-pdf" title="Live Charts & Vector A4 PDF Reports">
                <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></svg>
              </span>
            </div>

            <div class="lp-furns-ctas">
              <button type="button" class="lp-furns-cta-primary lp-btn-shimmer" id="hero-signin-btn">Sign in now</button>
              <button type="button" class="lp-furns-cta-ghost" id="hero-watch-film-btn">Watch film</button>
            </div>
          </div>

          <!-- Angled Floating Device Showcase fanning across bottom edge (FURNS flat-lay inspired) -->
          <div class="lp-showcase-strip" id="lp-mg-stage" aria-hidden="true">
            <!-- Device 1: Far-left Tablet (Live Bar Results) -->
            <div class="lp-dev lp-dev-tablet-left">
              <div class="lp-dev-bezel">
                <div class="lp-dev-screen">
                  <div class="lp-ui-top">
                    <span class="lp-ui-brand"><i class="lp-ui-dot"></i>LostPoll</span>
                    <span class="lp-ui-tag">OPEN</span>
                  </div>
                  <div class="lp-ui-heading">Lab Viva Slot Sign-up</div>
                  <div class="lp-ui-bar-row"><span>Slot A</span><span class="lp-ui-track"><i class="lp-ui-fill lp-uf-1"></i></span></div>
                  <div class="lp-ui-bar-row"><span>Slot B</span><span class="lp-ui-track"><i class="lp-ui-fill lp-uf-2"></i></span></div>
                  <div class="lp-ui-bar-row"><span>Slot C</span><span class="lp-ui-track"><i class="lp-ui-fill lp-uf-3"></i></span></div>
                </div>
              </div>
            </div>

            <!-- Device 2: Mid-left Phone (Student Vote Recorded) -->
            <div class="lp-dev lp-dev-phone-left">
              <div class="lp-dev-bezel lp-dev-phone-bezel">
                <div class="lp-dev-notch"></div>
                <div class="lp-dev-screen">
                  <div class="lp-ui-top"><span class="lp-ui-brand">LostPoll</span></div>
                  <div class="lp-ui-ok-badge">✓ Recorded</div>
                  <div class="lp-ui-heading">Your vote</div>
                  <div class="lp-ui-opt lp-ui-opt-on">Slot A · 9 AM</div>
                  <div class="lp-ui-opt">Slot B · 11 AM</div>
                </div>
              </div>
            </div>

            <!-- Device 3: Center Tablet (Polled vs Unpolled Attendance Split) -->
            <div class="lp-dev lp-dev-tablet-center">
              <div class="lp-dev-bezel">
                <div class="lp-dev-screen">
                  <div class="lp-ui-top">
                    <span class="lp-ui-brand"><i class="lp-ui-dot"></i>AIML 2025-2029</span>
                    <span class="lp-ui-count" id="lp-mg-count">62 / 62</span>
                  </div>
                  <div class="lp-ui-split">
                    <div class="lp-ui-col lp-ui-col-g">
                      <div class="lp-ui-col-t">Polled</div>
                      <div class="lp-ui-row"><span>ABINIVESH D</span><b>✓</b></div>
                      <div class="lp-ui-row"><span>LAKSHITHA M R</span><b>✓</b></div>
                      <div class="lp-ui-row"><span>SHAHUL HAMEED</span><b>✓</b></div>
                    </div>
                    <div class="lp-ui-col lp-ui-col-b">
                      <div class="lp-ui-col-t">Completion</div>
                      <div class="lp-ui-donut-mini">
                        <svg viewBox="0 0 64 64">
                          <circle class="lp-ui-ring-bg" cx="32" cy="32" r="24" />
                          <circle class="lp-ui-ring-fg" cx="32" cy="32" r="24" />
                        </svg>
                        <span id="lp-mg-pct">100%</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <!-- Device 4: Mid-right Phone (Invite Link) -->
            <div class="lp-dev lp-dev-phone-right">
              <div class="lp-dev-bezel lp-dev-phone-bezel">
                <div class="lp-dev-notch"></div>
                <div class="lp-dev-screen">
                  <div class="lp-ui-top"><span class="lp-ui-brand">Invite</span></div>
                  <div class="lp-ui-heading">Student Link</div>
                  <div class="lp-ui-linkbox">?join=AIML2025</div>
                  <div class="lp-ui-cta-mini">Copy &amp; Share</div>
                </div>
              </div>
            </div>

            <!-- Device 5: Far-right Laptop (A4 PDF Report) -->
            <div class="lp-dev lp-dev-laptop-right">
              <div class="lp-dev-bezel">
                <div class="lp-dev-screen">
                  <div class="lp-ui-top">
                    <span class="lp-ui-brand">PDF Export</span>
                    <span class="lp-ui-pdf-pill">A4</span>
                  </div>
                  <div class="lp-ui-heading">Poll Summary Report</div>
                  <div class="lp-ui-pdf-lines">
                    <i class="lp-ui-pline lp-pl-1"></i>
                    <i class="lp-ui-pline lp-pl-2"></i>
                    <i class="lp-ui-pline lp-pl-3"></i>
                    <i class="lp-ui-pline lp-pl-4"></i>
                  </div>
                </div>
              </div>
              <div class="lp-dev-laptop-base"></div>
            </div>
          </div>
        </section>

        <section class="lp-section lp-login-section" id="login">
          <div class="lp-container">
            <div class="lp-login-band" data-reveal>
              <div class="lp-login-intro">
                <p class="lp-kicker">Portal Access</p>
                <h2 class="lp-section-title">Sign in to your classroom.</h2>
                <p class="lp-section-sub">
                  Students enter their Register Number for their first sign-in. Each classroom runs on isolated tables managed by its own admin.
                </p>
                <div class="lp-login-quick">
                  <div><strong>62 students</strong><span>AIML 2025-2029 roster ready</span></div>
                  <div><strong>30-day session</strong><span>Stay signed in safely</span></div>
                </div>
              </div>

              <div class="lp-login-card">
                <div class="lp-login-head">
                  <div class="lp-login-brand">
                    <span class="lp-mark lp-mark-sm lp-mark-blink" aria-hidden="true"><i></i><i></i></span>
                    <div>
                      <h2 class="lp-login-title">Sign in</h2>
                      <p class="lp-login-sub">AIML 2025-2029 and approved classrooms</p>
                    </div>
                  </div>
                </div>

                <form id="login-form" novalidate>
                  <div class="field">
                    <label for="login-reg">Register Number / Admin ID</label>
                    <input id="login-reg" class="input uppercase-input" type="text" autocomplete="username" placeholder="e.g. 927625BAM001" value="${esc(state.loginRegNo)}" required />
                  </div>
                  <div class="field">
                    <label for="login-password">Password</label>
                    <div class="pw-wrap">
                      <input id="login-password" class="input" type="${state.showLoginPw ? 'text' : 'password'}" autocomplete="current-password" placeholder="Enter your password" required />
                      <button type="button" class="pw-toggle" id="pw-toggle-btn">${state.showLoginPw ? 'Hide' : 'Show'}</button>
                    </div>
                  </div>
                  ${state.authError ? `<div class="alert alert-error" role="alert">${esc(state.authError)}</div>` : ''}
                  <button type="submit" class="btn btn-primary btn-block" id="login-submit-btn">Sign in</button>
                </form>

                <button type="button" class="btn btn-secondary btn-block mt-10" id="open-create-cls-btn">Request a new classroom</button>

                <div class="login-help-toggle">
                  <button type="button" class="btn btn-ghost btn-sm" id="toggle-login-help-btn">${state.showLoginHelp ? 'Hide sign-in help' : 'Sign-in help'}</button>
                </div>

                ${state.showLoginHelp ? `
                  <div class="login-details-panel">
                    <div class="login-details-row"><span><strong>Students</strong></span><span>Reg No as ID &amp; initial password</span></div>
                    <div class="login-details-row"><span><strong>Admins</strong></span><span>BAM057 · ELANKEERTHANA</span></div>
                    <div class="login-details-row"><span><strong>Sessions</strong></span><span>30 days (sign out anytime)</span></div>
                    <div class="login-details-row"><span><strong>Approvals</strong></span><span>SURYA V M (BAM057)</span></div>
                  </div>
                ` : ''}
              </div>
            </div>
          </div>
        </section>

        <section class="lp-section lp-film-section" id="launch-film">
          <div class="lp-container">
            <div class="lp-film-head lp-head-center" data-reveal>
              <p class="lp-kicker">Launch Film</p>
              <h2 class="lp-section-title">See LostPoll in action.</h2>
              <p class="lp-section-sub">
                From creating a poll and sharing a WhatsApp invite link to live completion charts and one-tap PDF reports.
              </p>
            </div>
            <div class="lp-film-bezel" data-reveal>
              <div class="lp-film-frame">
                <video
                  id="lostpoll-launch-video"
                  class="lp-film-video"
                  src="/media/lostpoll-launch-film.mp4"
                  poster="/icon-512.png"
                  controls
                  playsinline
                  preload="metadata"
                  aria-label="LostPoll by Zenithway Solutions launch film"
                >
                  Your browser does not support embedded video. <a href="/media/lostpoll-launch-film.mp4">Download the launch film</a>.
                </video>
              </div>
            </div>
          </div>
        </section>

        <section class="lp-section lp-section-alt" id="how-it-works">
          <div class="lp-container">
            <div class="lp-section-head lp-head-center" data-reveal>
              <p class="lp-kicker">Capabilities</p>
              <h2 class="lp-section-title">Built for clean, accountable polling.</h2>
              <p class="lp-section-sub">
                Everything college batches, clubs, and small teams need without spreadsheets or chat follow-ups.
              </p>
            </div>
            <div class="lp-feature-grid lp-feature-grid-cards">
              <article class="lp-feature-card" data-reveal>
                <span class="lp-cap-icon lp-ci-green" aria-hidden="true">
                  <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"/><path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"/></svg>
                </span>
                <h3>Separate tables per classroom</h3>
                <p>Each approved classroom receives its own dedicated PostgreSQL tables for students, polls, options, and responses.</p>
              </article>
              <article class="lp-feature-card" data-reveal>
                <span class="lp-cap-icon lp-ci-blue" aria-hidden="true">
                  <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
                </span>
                <h3>Polled &amp; unpolled lists</h3>
                <p>View responded and missing members in two separate searchable lists with one-click copy for reminders.</p>
              </article>
              <article class="lp-feature-card" data-reveal>
                <span class="lp-cap-icon lp-ci-dark" aria-hidden="true">
                  <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>
                </span>
                <h3>Student invite links</h3>
                <p>Admins share a single join link from their dashboard so new students register directly into the right classroom.</p>
              </article>
              <article class="lp-feature-card" data-reveal>
                <span class="lp-cap-icon lp-ci-blue" aria-hidden="true">
                  <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></svg>
                </span>
                <h3>Charts &amp; PDF reports</h3>
                <p>Completion donut charts, option bar graphs, CSV exports, and printable A4 PDF reports ready for faculty submission.</p>
              </article>
              <article class="lp-feature-card" data-reveal>
                <span class="lp-cap-icon lp-ci-dark" aria-hidden="true">
                  <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
                </span>
                <h3>Account security</h3>
                <p>PBKDF2 hashed passwords, mandatory password change on first login, strict 30-day sessions, and admin role management.</p>
              </article>
              <article class="lp-feature-card" data-reveal>
                <span class="lp-cap-icon lp-ci-green" aria-hidden="true">
                  <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>
                </span>
                <h3>Live synchronization</h3>
                <p>Vote counts, participant lists, charts, and pending classroom approvals stay up to date automatically.</p>
              </article>
            </div>
          </div>
        </section>

        <section class="lp-section" id="products">
          <div class="lp-container">
            <div class="lp-section-head lp-head-center" data-reveal>
              <p class="lp-kicker">Zenithway Solutions Products</p>
              <h2 class="lp-section-title">Software and utility tools built under Zenithway Solutions.</h2>
              <p class="lp-section-sub">
                Explore other active platforms created by Zenithway Solutions across digital identity, daily utilities, and operations.
              </p>
            </div>
            <div class="lp-product-grid">
              <article class="lp-product-card" data-reveal>
                <div>
                  <div class="lp-product-card-top">
                    <span class="lp-product-category">Classroom Polling</span>
                    <span class="lp-product-tag lp-product-tag-live">Current</span>
                  </div>
                  <h3 class="lp-product-name">LostPoll</h3>
                  <p class="lp-product-desc">Real-time classroom and team polling with isolated per-classroom tables, student invite links, completion graphs, and A4 PDF reports.</p>
                </div>
                <a class="lp-product-link" href="#login">Sign in to LostPoll</a>
              </article>

              <article class="lp-product-card" data-reveal>
                <div>
                  <div class="lp-product-card-top">
                    <span class="lp-product-category">NFC Smart Cards</span>
                    <span class="lp-product-tag">Live</span>
                  </div>
                  <h3 class="lp-product-name">SignTap</h3>
                  <p class="lp-product-desc">Laser-engraved NTAG216 NFC digital business and portfolio cards. Tap any smartphone to share verified contact details and links with no app required.</p>
                </div>
                <a class="lp-product-link" href="https://nfc.signbridge.click" target="_blank" rel="noopener noreferrer">nfc.signbridge.click</a>
              </article>

              <article class="lp-product-card" data-reveal>
                <div>
                  <div class="lp-product-card-top">
                    <span class="lp-product-category">Browser Utility Hub</span>
                    <span class="lp-product-tag">Live</span>
                  </div>
                  <h3 class="lp-product-name">ToolSaga</h3>
                  <p class="lp-product-desc">Free, browser-private Indian daily utilities with zero login: exam photo and PDF resizer, passport photo maker, EMI/GST/CGPA/land calculators, ATS resume builder, GST invoices, gold and fuel rates, and govt exam alerts.</p>
                </div>
                <a class="lp-product-link" href="https://toolsaga.in" target="_blank" rel="noopener noreferrer">toolsaga.in</a>
              </article>

              <article class="lp-product-card" data-reveal>
                <div>
                  <div class="lp-product-card-top">
                    <span class="lp-product-category">Agri-Tech Platform</span>
                    <span class="lp-product-tag">Zenithway Solutions</span>
                  </div>
                  <h3 class="lp-product-name">FarmCargo</h3>
                  <p class="lp-product-desc">Agricultural procurement intelligence platform built within the Zenithway Solutions ecosystem.</p>
                </div>
                <a class="lp-product-link" href="https://signbridge.click" target="_blank" rel="noopener noreferrer">signbridge.click</a>
              </article>

              <article class="lp-product-card lp-product-card-wide" data-reveal>
                <div>
                  <div class="lp-product-card-top">
                    <span class="lp-product-category">Engineering Studio</span>
                    <span class="lp-product-tag">AI · Cloud · IoT</span>
                  </div>
                  <h3 class="lp-product-name">Zenithway Solutions Studio</h3>
                  <p class="lp-product-desc">Custom web software, AI automation workflows, cloud infrastructure, and embedded IoT systems designed from concept to production.</p>
                </div>
                <a class="lp-product-link" href="https://signbridge.click" target="_blank" rel="noopener noreferrer">signbridge.click</a>
              </article>
            </div>
          </div>
        </section>

        <footer class="lp-contact-band" id="contact">
          <div class="lp-container">
            <div class="lp-contact-grid">
              <div data-reveal>
                <p class="lp-kicker lp-kicker-light">Contact</p>
                <h2 class="lp-contact-title">Get in touch with Zenithway Solutions.</h2>
                <p class="lp-contact-sub">
                  For classroom onboarding, SignTap NFC card orders, ToolSaga feedback, or custom software projects, reach out directly.
                </p>
              </div>
              <div class="lp-contact-table">
                <a class="lp-contact-item" data-reveal href="https://signbridge.click" target="_blank" rel="noopener noreferrer">
                  <span>Website</span>
                  <strong>signbridge.click</strong>
                </a>
                <a class="lp-contact-item" data-reveal href="https://nfc.signbridge.click" target="_blank" rel="noopener noreferrer">
                  <span>SignTap NFC</span>
                  <strong>nfc.signbridge.click</strong>
                </a>
                <a class="lp-contact-item" data-reveal href="https://toolsaga.in" target="_blank" rel="noopener noreferrer">
                  <span>ToolSaga</span>
                  <strong>toolsaga.in</strong>
                </a>
                <a class="lp-contact-item" data-reveal href="mailto:signbridge.aiauto@gmail.com">
                  <span>Email</span>
                  <strong class="allow-select">signbridge.aiauto@gmail.com</strong>
                </a>
                <a class="lp-contact-item" data-reveal href="tel:+919842253267">
                  <span>Phone</span>
                  <strong class="allow-select">+91 98422 53267</strong>
                </a>
              </div>
            </div>
            <div class="lp-footer-bottom">
              <span class="lp-footer-brand-row">
                <span class="lp-mark lp-mark-sm lp-mark-footer" aria-hidden="true"><i></i><i></i></span>
                <span>© 2026 Zenithway Solutions · LostPoll</span>
              </span>
              <span>
                <a href="https://signbridge.click" target="_blank" rel="noopener noreferrer">signbridge.click</a>
                ·
                <a href="https://nfc.signbridge.click" target="_blank" rel="noopener noreferrer">SignTap</a>
                ·
                <a href="https://toolsaga.in" target="_blank" rel="noopener noreferrer">ToolSaga</a>
              </span>
            </div>
          </div>
        </footer>
      </div>
    `;

    const authThemeBtn = document.getElementById('auth-theme-btn');
    if (authThemeBtn) authThemeBtn.addEventListener('click', toggleTheme);

    initLandingReveal();
    initHeroMotionCounter();

    const pwToggle = document.getElementById('pw-toggle-btn');
    if (pwToggle) {
      pwToggle.addEventListener('click', () => {
        const pwVal = document.getElementById('login-password').value;
        state.loginRegNo = document.getElementById('login-reg').value;
        state.showLoginPw = !state.showLoginPw;
        renderAuthScreen();
        document.getElementById('login-password').value = pwVal;
      });
    }

    const helpBtn = document.getElementById('toggle-login-help-btn');
    if (helpBtn) {
      helpBtn.addEventListener('click', () => {
        const pwVal = document.getElementById('login-password').value;
        state.loginRegNo = document.getElementById('login-reg').value;
        state.showLoginHelp = !state.showLoginHelp;
        renderAuthScreen();
        document.getElementById('login-password').value = pwVal;
      });
    }

    const openCreateModal = () => {
      state.modal = { type: 'create-classroom', error: '', successMsg: '' };
      renderModal();
    };
    const createClsBtn = document.getElementById('open-create-cls-btn');
    if (createClsBtn) createClsBtn.addEventListener('click', openCreateModal);
    const heroCreateClsBtn = document.getElementById('hero-create-cls-btn');
    if (heroCreateClsBtn) heroCreateClsBtn.addEventListener('click', openCreateModal);

    const heroSigninBtn = document.getElementById('hero-signin-btn');
    if (heroSigninBtn) {
      heroSigninBtn.addEventListener('click', () => {
        const loginSec = document.getElementById('login');
        if (loginSec) loginSec.scrollIntoView({ behavior: 'smooth', block: 'center' });
        setTimeout(() => {
          const inp = document.getElementById('login-reg');
          if (inp) inp.focus({ preventScroll: true });
        }, 420);
      });
    }

    const watchFilmBtn = document.getElementById('hero-watch-film-btn');
    if (watchFilmBtn) {
      watchFilmBtn.addEventListener('click', () => {
        const filmSection = document.getElementById('launch-film');
        const video = document.getElementById('lostpoll-launch-video');
        if (filmSection) filmSection.scrollIntoView({ behavior: 'smooth', block: 'center' });
        if (video && typeof video.play === 'function') {
          setTimeout(() => {
            video.play().catch(() => { /* user can tap native play control */ });
          }, 350);
        }
      });
    }

    document.getElementById('login-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const regNo = document.getElementById('login-reg').value.trim().toUpperCase();
      const password = document.getElementById('login-password').value;
      state.loginRegNo = regNo;
      state.authError = '';
      const btn = document.getElementById('login-submit-btn');
      btn.disabled = true;
      btn.textContent = 'Signing in…';
      try {
        const data = await api('POST', '/api/auth/login', { regNo, password });
        state.user = data.user;
        state.activeTab = 'open';
        state.drafts = {};
        if (state.user.mustChangePassword) {
          state.modal = { type: 'force-change-password', error: '' };
          toast('Please set your new password to continue.', 'warning');
        } else {
          await refreshAuthedData();
          try {
            const me = await api('GET', '/api/auth/me');
            state.sessionExpiresAt = me.sessionExpiresAt || null;
          } catch { /* ignore */ }
          toast(`Welcome back, ${data.user.name}!`, 'success');
        }
        render();
      } catch (err) {
        state.authError = err.message;
        render();
      }
    });
  }

  // -------------------------------------------------------------------------
  // Main App Shell
  // -------------------------------------------------------------------------
  function renderAppShell() {
    const isAdmin = state.user.role === 'admin';
    const isSuper = Boolean(state.user.isSuperAdmin);
    const openCount = state.polls.filter((p) => !p.isClosed).length;
    const pendingClsCount = isSuper ? state.classrooms.filter((c) => c.status === 'pending').length : 0;
    const pendingCount = isAdmin
      ? openCount
      : state.polls.filter((p) => !p.isClosed && !p.myResponse).length;

    const tabs = isAdmin
      ? [
          { id: 'open', label: 'Open polls', icon: ICONS.polls, badge: openCount || null },
          { id: 'students', label: 'Students', icon: ICONS.users, badge: null },
          ...(isSuper ? [{ id: 'classrooms', label: 'Classrooms', icon: ICONS.archive, badge: pendingClsCount || null }] : []),
          { id: 'account', label: 'Account', icon: ICONS.user, badge: null }
        ]
      : [
          { id: 'open', label: 'Open polls', icon: ICONS.polls, badge: pendingCount || null },
          { id: 'closed', label: 'Closed', icon: ICONS.archive, badge: null },
          { id: 'account', label: 'Account', icon: ICONS.user, badge: null }
        ];

    const navActive = state.activeTab === 'participants' ? 'open' : state.activeTab;

    let bodyHtml = '';
    if (state.activeTab === 'open') {
      bodyHtml = isAdmin ? renderAdminPollsView() : renderStudentOpenPollsView();
    } else if (state.activeTab === 'closed' && !isAdmin) {
      bodyHtml = renderStudentClosedPollsView();
    } else if (state.activeTab === 'participants') {
      bodyHtml = renderParticipantsView();
    } else if (state.activeTab === 'students' && isAdmin) {
      bodyHtml = renderAdminStudentsView();
    } else if (state.activeTab === 'classrooms' && isSuper) {
      bodyHtml = renderSuperClassroomsView();
    } else {
      bodyHtml = renderAccountView();
    }

    appEl.innerHTML = `
      <header class="topbar">
        <div class="topbar-inner">
          <div class="brand-row">
            <span class="lp-mark lp-mark-sm" aria-hidden="true"><i></i><i></i></span>
            <div>
              <div class="brand-title">LostPoll</div>
              <div class="brand-cls-tag">${esc(state.user.classroomName || 'AIML 2025-2029')} · by Zenithway Solutions</div>
            </div>
          </div>
          <div class="topbar-user">
            ${themeToggleButtonHtml('header-theme-btn')}
            <span class="avatar-circle" aria-hidden="true">${esc(getInitials(state.user.name))}</span>
            <span class="topbar-name">${esc(state.user.name)}</span>
            <span class="badge ${isSuper ? 'badge-warning' : isAdmin ? 'badge-primary' : 'badge-neutral'}">${isSuper ? 'Super Admin' : isAdmin ? 'Admin' : esc(state.user.regNo)}</span>
            <button type="button" class="btn btn-ghost btn-sm topbar-logout" id="header-logout-btn">Sign out</button>
          </div>
        </div>
        <nav class="desktop-nav" aria-label="Primary">
          ${tabs.map((t) => `
            <button type="button" class="nav-tab ${navActive === t.id ? 'active' : ''}" data-tab="${t.id}">
              ${t.icon}
              <span>${esc(t.label)}</span>
              ${t.badge ? `<span class="badge ${navActive === t.id ? 'badge-primary' : 'badge-warning'}">${t.badge}</span>` : ''}
            </button>
          `).join('')}
        </nav>
      </header>

      <main class="main-content">
        ${bodyHtml}
        <footer class="product-footer">LostPoll by Zenithway Solutions · <a href="https://signbridge.click" target="_blank" rel="noopener noreferrer">signbridge.click</a> · <a href="https://nfc.signbridge.click" target="_blank" rel="noopener noreferrer">SignTap</a> · <a href="https://toolsaga.in" target="_blank" rel="noopener noreferrer">ToolSaga</a></footer>
      </main>

      <nav class="bottom-nav" aria-label="Mobile navigation">
        ${tabs.map((t) => `
          <button type="button" class="bottom-nav-btn ${navActive === t.id ? 'active' : ''}" data-tab="${t.id}">
            ${t.icon}
            <span>${esc(t.label)}${t.badge ? ` (${t.badge})` : ''}</span>
          </button>
        `).join('')}
      </nav>
    `;

    appEl.querySelectorAll('[data-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.activeTab = btn.dataset.tab;
        render();
        window.scrollTo({ top: 0, behavior: 'instant' });
      });
    });

    const headerThemeBtn = document.getElementById('header-theme-btn');
    if (headerThemeBtn) headerThemeBtn.addEventListener('click', toggleTheme);

    const headerLogout = document.getElementById('header-logout-btn');
    if (headerLogout) {
      headerLogout.addEventListener('click', performLogout);
    }

    if (state.activeTab === 'open') {
      if (isAdmin) bindAdminPollsHandlers();
      else bindStudentPollsHandlers();
    } else if (state.activeTab === 'closed' && !isAdmin) {
      bindOpenParticipantsButtons();
    } else if (state.activeTab === 'participants') {
      bindParticipantsHandlers();
    } else if (state.activeTab === 'students' && isAdmin) {
      bindAdminStudentsHandlers();
    } else if (state.activeTab === 'classrooms' && isSuper) {
      bindSuperClassroomsHandlers();
    } else if (state.activeTab === 'account') {
      bindAccountHandlers();
    }
  }

  // -------------------------------------------------------------------------
  // Student Views
  // -------------------------------------------------------------------------
  function renderStudentOpenPollsView() {
    const openPolls = state.polls.filter((p) => !p.isClosed);
    const pending = openPolls.filter((p) => !p.myResponse).length;

    const header = `
      <div class="page-header">
        <div>
          <h1 class="page-title">Open polls</h1>
          <p class="page-subtitle">Welcome back, ${esc(state.user.name)} · ${esc(state.user.classroomName || 'AIML 2025-2029')}</p>
        </div>
        <div class="header-actions">
          ${liveBadgeHtml()}
          ${openPolls.length > 0 && pending === 0 ? '<span class="badge badge-success">All recorded</span>' : ''}
        </div>
      </div>
      <div class="stats-strip">
        <div class="stat-tile">
          <div class="stat-tile-value stat-tile-accent">${openPolls.length}</div>
          <div class="stat-tile-label">Open polls</div>
        </div>
        <div class="stat-tile">
          <div class="stat-tile-value ${pending > 0 ? 'stat-tile-warn' : ''}">${pending}</div>
          <div class="stat-tile-label">Pending your vote</div>
        </div>
      </div>
    `;

    if (openPolls.length === 0) {
      return `${header}
        <div class="empty-state empty-state-success">
          <div class="empty-state-icon">${ICONS.check}</div>
          <h3>No open polls right now</h3>
          <p>When your class admin posts a new poll or sign-up, it will appear here right away.</p>
        </div>
      `;
    }

    return `${header}<div class="card-stack">${openPolls.map((p) => renderStudentPollCard(p, true)).join('')}</div>`;
  }

  function renderStudentClosedPollsView() {
    const closedPolls = state.polls.filter((p) => p.isClosed);
    const header = `
      <div class="page-header">
        <div>
          <h1 class="page-title">Closed polls</h1>
          <p class="page-subtitle">Past polls with final polled and unpolled lists.</p>
        </div>
      </div>
    `;
    if (closedPolls.length === 0) {
      return `${header}
        <div class="empty-state">
          <div class="empty-state-icon">${ICONS.archive}</div>
          <h3>No closed polls yet</h3>
          <p>Completed polls and sign-ups will appear here after they close.</p>
        </div>
      `;
    }
    return `${header}<div class="card-stack">${closedPolls.map((p) => renderStudentPollCard(p, false)).join('')}</div>`;
  }

  function renderStudentPollCard(poll, isInteractive) {
    const recorded = Boolean(poll.myResponse);
    const savedIds = poll.myResponse ? poll.myResponse.optionIds : [];
    const draftIds = state.drafts[poll.id] || savedIds;
    const dl = deadlineStatus(poll);
    const sum = poll.summary || { totalStudents: 0, polledCount: 0, unpolledCount: 0 };
    const pct = sum.totalStudents > 0 ? Math.round((sum.polledCount / sum.totalStudents) * 100) : 0;
    const isDirty = JSON.stringify([...draftIds].sort()) !== JSON.stringify([...savedIds].sort());

    const optionHtml = poll.options.map((opt) => {
      const checked = draftIds.includes(opt.id);
      const disabled = !isInteractive || (opt.isFull && !checked);
      let limitBadge = '';
      if (opt.limit !== null) {
        if (opt.isFull) limitBadge = '<span class="badge badge-danger">Full</span>';
        else if (opt.spotsLeft === 1) limitBadge = '<span class="badge badge-warning">1 spot left</span>';
        else limitBadge = `<span class="badge badge-neutral">${opt.spotsLeft} left</span>`;
      }
      return `
        <label class="option-item ${checked ? 'selected' : ''} ${disabled ? 'disabled' : ''}">
          <span class="option-item-left">
            <input
              type="${poll.allowMultiple ? 'checkbox' : 'radio'}"
              name="poll_${esc(poll.id)}"
              value="${esc(opt.id)}"
              data-poll-id="${esc(poll.id)}"
              data-multi="${poll.allowMultiple ? '1' : '0'}"
              ${checked ? 'checked' : ''}
              ${disabled ? 'disabled' : ''}
            />
            <span class="option-label">${esc(opt.label)}</span>
          </span>
          ${limitBadge}
        </label>
      `;
    }).join('');

    const mySelectedLabels = poll.options.filter((o) => savedIds.includes(o.id)).map((o) => o.label).join(', ');

    return `
      <article class="card">
        <div class="poll-card-top">
          <div class="poll-badges">
            ${recorded
              ? `<span class="badge badge-success">${ICONS.check} Response recorded</span>`
              : isInteractive
                ? '<span class="badge badge-warning">Not polled yet</span>'
                : '<span class="badge badge-neutral">Unpolled</span>'}
            ${poll.allowMultiple ? '<span class="badge badge-neutral">Multiple choice</span>' : ''}
          </div>
          <span class="badge ${dl.cls}">${esc(dl.text)}</span>
        </div>

        <h2 class="poll-title">${esc(poll.title)}</h2>
        ${poll.description ? `<p class="poll-desc">${esc(poll.description)}</p>` : ''}

        <div class="option-list" role="${poll.allowMultiple ? 'group' : 'radiogroup'}" aria-label="${esc(poll.title)}">
          ${optionHtml}
        </div>

        ${isInteractive ? `
          <div class="poll-actions">
            <button type="button" class="btn btn-primary" data-submit-poll="${esc(poll.id)}" ${draftIds.length === 0 || (recorded && !isDirty) ? 'disabled' : ''}>
              ${recorded ? 'Update response' : 'Submit response'}
            </button>
            ${recorded ? `<button type="button" class="btn btn-ghost btn-sm" data-clear-poll="${esc(poll.id)}">Clear response</button>` : ''}
          </div>
          <div class="poll-recorded-note">
            ${recorded
              ? `<span>Saved: <strong>${esc(mySelectedLabels)}</strong> · ${esc(formatDateTime(poll.myResponse.updatedAt))}. Editable until the poll closes.</span>`
              : '<span>Choose an option and tap <strong>Submit response</strong>. You can change it until the poll closes.</span>'}
          </div>
        ` : `
          <div class="poll-recorded-note">
            ${recorded
              ? `<span>Your choice: <strong>${esc(mySelectedLabels)}</strong> (${esc(formatDateTime(poll.myResponse.updatedAt))})</span>`
              : '<span>This poll closed before you responded.</span>'}
          </div>
        `}

        <div class="admin-stat-line">
          <span><strong>${sum.polledCount} / ${sum.totalStudents}</strong> polled (${pct}%)</span>
          <span class="badge ${sum.unpolledCount === 0 && sum.totalStudents > 0 ? 'badge-success' : 'badge-danger'}">
            ${sum.unpolledCount === 0 && sum.totalStudents > 0 ? 'All polled' : `${sum.unpolledCount} unpolled`}
          </span>
        </div>
        <div class="progress-track">
          <div class="progress-fill ${sum.unpolledCount === 0 && sum.totalStudents > 0 ? 'progress-fill-success' : ''}" data-width="${pct}"></div>
        </div>
        <div class="admin-card-actions">
          <button type="button" class="btn btn-soft btn-sm" data-view-participants="${esc(poll.id)}">${ICONS.users} Polled &amp; Unpolled list</button>
        </div>
      </article>
    `;
  }

  function bindStudentPollsHandlers() {
    appEl.querySelectorAll('input[data-poll-id]').forEach((inp) => {
      inp.addEventListener('change', () => {
        const pollId = inp.dataset.pollId;
        const multi = inp.dataset.multi === '1';
        const current = new Set(state.drafts[pollId] || []);
        if (multi) { if (inp.checked) current.add(inp.value); else current.delete(inp.value); }
        else { current.clear(); current.add(inp.value); }
        state.drafts[pollId] = [...current];
        render();
      });
    });

    appEl.querySelectorAll('[data-submit-poll]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const pollId = btn.dataset.submitPoll;
        const optionIds = state.drafts[pollId] || [];
        if (!optionIds.length) { toast('Please select an option first.', 'error'); return; }
        btn.disabled = true;
        btn.textContent = 'Saving…';
        try {
          const data = await api('POST', `/api/polls/${encodeURIComponent(pollId)}/respond`, { optionIds });
          const idx = state.polls.findIndex((p) => p.id === pollId);
          if (idx >= 0) state.polls[idx] = data.poll;
          state.drafts[pollId] = [...data.poll.myResponse.optionIds];
          toast(data.message || 'Response recorded!', 'success');
          render();
        } catch (err) {
          toast(err.message, 'error');
          await refreshAuthedData().catch(() => {});
          render();
        }
      });
    });

    appEl.querySelectorAll('[data-clear-poll]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const pollId = btn.dataset.clearPoll;
        btn.disabled = true;
        try {
          const data = await api('DELETE', `/api/polls/${encodeURIComponent(pollId)}/respond`);
          const idx = state.polls.findIndex((p) => p.id === pollId);
          if (idx >= 0) state.polls[idx] = data.poll;
          state.drafts[pollId] = [];
          toast('Your response was removed.');
          render();
        } catch (err) {
          toast(err.message, 'error');
          render();
        }
      });
    });

    bindOpenParticipantsButtons();
  }

  function bindOpenParticipantsButtons() {
    appEl.querySelectorAll('[data-view-participants]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const pollId = btn.dataset.viewParticipants;
        btn.disabled = true;
        try {
          const data = await api('GET', `/api/polls/${encodeURIComponent(pollId)}/participants`);
          state.participantsPollId = pollId;
          state.participantsData = data;
          state.participantsSearch = '';
          state.activeTab = 'participants';
          render();
          window.scrollTo({ top: 0, behavior: 'instant' });
        } catch (err) {
          toast(err.message, 'error');
          btn.disabled = false;
        }
      });
    });
  }

  // -------------------------------------------------------------------------
  // Admin: Open Polls List (Admins can also vote directly from "Polled list" or own card)
  // -------------------------------------------------------------------------
  function renderAdminPollsView() {
    const filtered = state.polls.filter((p) => {
      if (state.adminPollFilter === 'open') return !p.isClosed;
      if (state.adminPollFilter === 'closed') return p.isClosed;
      return true;
    });
    const openCount = state.polls.filter((p) => !p.isClosed).length;
    const closedCount = state.polls.filter((p) => p.isClosed).length;
    const studentCount = state.students.filter((s) => s.active && s.inRoster !== false).length;
    const isSuper = Boolean(state.user.isSuperAdmin);
    const pendingClsCount = isSuper ? state.classrooms.filter((c) => c.status === 'pending').length : 0;

    return `
      <div class="page-header">
        <div>
          <h1 class="page-title">Open polls</h1>
          <p class="page-subtitle">${esc(state.user.classroomName || 'AIML 2025-2029')} · Classroom dashboard</p>
        </div>
        <div class="header-actions">
          ${liveBadgeHtml()}
          <button type="button" class="btn btn-primary" id="create-poll-btn">${ICONS.plus} Create poll</button>
        </div>
      </div>

      ${renderInviteCard(true)}

      <div class="stats-strip stats-strip-4">
        <div class="stat-tile">
          <div class="stat-tile-value stat-tile-accent">${openCount}</div>
          <div class="stat-tile-label">Open polls</div>
        </div>
        <div class="stat-tile">
          <div class="stat-tile-value">${studentCount}</div>
          <div class="stat-tile-label">Active students</div>
        </div>
        <div class="stat-tile">
          <div class="stat-tile-value">${closedCount}</div>
          <div class="stat-tile-label">Closed polls</div>
        </div>
        <div class="stat-tile">
          <div class="stat-tile-value ${pendingClsCount > 0 ? 'stat-tile-warn' : ''}">${isSuper ? pendingClsCount : state.polls.length}</div>
          <div class="stat-tile-label">${isSuper ? 'Pending classes' : 'Total polls'}</div>
        </div>
      </div>

      <div class="toolbar">
        <div class="chip-group" role="tablist">
          <button type="button" class="chip ${state.adminPollFilter === 'open' ? 'active' : ''}" data-poll-filter="open">Open (${openCount})</button>
          <button type="button" class="chip ${state.adminPollFilter === 'closed' ? 'active' : ''}" data-poll-filter="closed">Closed (${closedCount})</button>
          <button type="button" class="chip ${state.adminPollFilter === 'all' ? 'active' : ''}" data-poll-filter="all">All (${state.polls.length})</button>
        </div>
      </div>

      ${filtered.length === 0 ? `
        <div class="empty-state">
          <div class="empty-state-icon">${ICONS.polls}</div>
          <h3>${state.adminPollFilter === 'closed' ? 'No closed polls yet' : 'No open polls yet'}</h3>
          <p>Create a poll or sign-up sheet to start tracking polled and unpolled students.</p>
          ${state.adminPollFilter !== 'closed' ? `<button type="button" class="btn btn-primary" id="empty-create-poll-btn">${ICONS.plus} Create poll</button>` : ''}
        </div>
      ` : `<div class="card-stack">${filtered.map(renderAdminPollCard).join('')}</div>`}
    `;
  }

  function renderAdminPollCard(poll) {
    const sum = poll.summary || { totalStudents: 0, polledCount: 0, unpolledCount: 0 };
    const pct = sum.totalStudents > 0 ? Math.round((sum.polledCount / sum.totalStudents) * 100) : 0;
    const dl = deadlineStatus(poll);
    const hasLimits = poll.options.some((o) => o.limit !== null);
    const inRoster = state.user.inRoster !== false;
    const recorded = Boolean(poll.myResponse);

    return `
      <article class="card">
        <div class="poll-card-top">
          <div class="poll-badges">
            <span class="badge ${poll.isClosed ? 'badge-neutral' : 'badge-success'}">${poll.isClosed ? 'Closed' : 'Open'}</span>
            ${hasLimits ? '<span class="badge badge-primary">Limited spots</span>' : ''}
            ${poll.allowMultiple ? '<span class="badge badge-neutral">Multiple choice</span>' : ''}
            ${inRoster && recorded ? `<span class="badge badge-success">${ICONS.check} You polled</span>` : ''}
          </div>
          <span class="badge ${dl.cls}">${esc(dl.text)}</span>
        </div>

        <h2 class="poll-title">${esc(poll.title)}</h2>
        ${poll.description ? `<p class="poll-desc">${esc(poll.description)}</p>` : ''}

        <div class="admin-stat-line">
          <span><strong>${sum.polledCount} of ${sum.totalStudents}</strong> polled (${pct}%)</span>
          <span class="badge ${sum.unpolledCount === 0 && sum.totalStudents > 0 ? 'badge-success' : 'badge-danger'}">
            ${sum.unpolledCount === 0 && sum.totalStudents > 0 ? 'All polled' : `${sum.unpolledCount} unpolled`}
          </span>
        </div>
        <div class="progress-track">
          <div class="progress-fill ${sum.unpolledCount === 0 && sum.totalStudents > 0 ? 'progress-fill-success' : ''}" data-width="${pct}"></div>
        </div>

        <div class="admin-card-actions">
          <button type="button" class="btn btn-primary btn-sm" data-view-participants="${esc(poll.id)}">${ICONS.chart} View results</button>
          <button type="button" class="btn btn-pdf btn-sm" data-quick-pdf="${esc(poll.id)}">${ICONS.download} PDF</button>
          ${inRoster && !poll.isClosed ? `<button type="button" class="btn btn-soft btn-sm" data-admin-vote="${esc(poll.id)}">${recorded ? 'Change my vote' : 'Submit my vote'}</button>` : ''}
          <div class="admin-card-actions-right">
            <button type="button" class="btn btn-secondary btn-sm" data-edit-poll="${esc(poll.id)}">${ICONS.edit} Edit</button>
            <button type="button" class="btn btn-secondary btn-sm" data-toggle-poll="${esc(poll.id)}" data-next-status="${poll.status === 'open' ? 'closed' : 'open'}">
              ${poll.status === 'open' ? 'Close' : 'Reopen'}
            </button>
            <button type="button" class="btn btn-danger-ghost btn-sm" data-delete-poll="${esc(poll.id)}" aria-label="Delete poll">${ICONS.trash}</button>
          </div>
        </div>
      </article>
    `;
  }

  function bindAdminPollsHandlers() {
    const createBtn = document.getElementById('create-poll-btn');
    const emptyCreateBtn = document.getElementById('empty-create-poll-btn');
    if (createBtn) createBtn.addEventListener('click', () => openPollModal(null));
    if (emptyCreateBtn) emptyCreateBtn.addEventListener('click', () => openPollModal(null));

    appEl.querySelectorAll('[data-poll-filter]').forEach((btn) => {
      btn.addEventListener('click', () => { state.adminPollFilter = btn.dataset.pollFilter; render(); });
    });

    bindOpenParticipantsButtons();
    bindInviteCardHandlers();

    appEl.querySelectorAll('[data-quick-pdf]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const pollId = btn.dataset.quickPdf;
        btn.disabled = true;
        try {
          const data = await api('GET', `/api/polls/${encodeURIComponent(pollId)}/participants`);
          window.ClassPollPDF.downloadPollPdf(data);
          toast('PDF report downloaded!', 'success');
        } catch (err) {
          toast(err.message, 'error');
        } finally {
          btn.disabled = false;
        }
      });
    });

    appEl.querySelectorAll('[data-admin-vote]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const poll = state.polls.find((p) => p.id === btn.dataset.adminVote);
        if (poll) {
          state.modal = {
            type: 'admin-vote',
            poll,
            selected: poll.myResponse ? [...poll.myResponse.optionIds] : [],
            error: ''
          };
          render();
        }
      });
    });

    appEl.querySelectorAll('[data-edit-poll]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const poll = state.polls.find((p) => p.id === btn.dataset.editPoll);
        if (poll) openPollModal(poll);
      });
    });

    appEl.querySelectorAll('[data-toggle-poll]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const pollId = btn.dataset.togglePoll;
        const nextStatus = btn.dataset.nextStatus;
        btn.disabled = true;
        try {
          await api('POST', `/api/admin/polls/${encodeURIComponent(pollId)}/status`, { status: nextStatus });
          await refreshAuthedData();
          toast(nextStatus === 'closed' ? 'Poll closed.' : 'Poll reopened!', 'success');
          render();
        } catch (err) {
          toast(err.message, 'error');
          render();
        }
      });
    });

    appEl.querySelectorAll('[data-delete-poll]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const poll = state.polls.find((p) => p.id === btn.dataset.deletePoll);
        if (poll) { state.modal = { type: 'confirm-delete-poll', poll }; render(); }
      });
    });
  }

  // -------------------------------------------------------------------------
  // Shared Polled & Unpolled View (VISIBLE SEPARATELY FOR ALL USERS!)
  // -------------------------------------------------------------------------
  function renderParticipantsView() {
    const data = state.participantsData;
    if (!data) return '<div class="empty-state"><p>Loading list…</p></div>';
    const isAdmin = state.user.role === 'admin';
    const { poll, totals, polled, unpolled, options } = data;
    const q = state.participantsSearch.trim().toLowerCase();

    const filteredPolled = polled.filter(
      (r) => !q || r.regNo.toLowerCase().includes(q) || r.name.toLowerCase().includes(q) || (r.optionLabels || []).join(' ').toLowerCase().includes(q)
    );
    const filteredUnpolled = unpolled.filter(
      (m) => !q || m.regNo.toLowerCase().includes(q) || m.name.toLowerCase().includes(q)
    );

    const polledHtml = polled.length === 0
      ? '<p class="field-hint mt-10">No students have polled yet.</p>'
      : filteredPolled.length === 0
        ? `<p class="field-hint mt-10">No polled students match "${esc(state.participantsSearch)}".</p>`
        : filteredPolled.map((r) => `
          <div class="list-row">
            <div class="list-row-main">
              <div class="list-row-name">${esc(r.name)}</div>
              <div class="list-row-sub reg-no-text">${esc(r.regNo)} · ${esc(formatDateTime(r.updatedAt))}</div>
            </div>
            ${data.includeChoices && r.optionLabels ? `<div class="list-row-meta"><span class="badge badge-primary">${esc(r.optionLabels.join(', '))}</span></div>` : '<span class="badge badge-success">Polled</span>'}
          </div>
        `).join('');

    const unpolledHtml = unpolled.length === 0
      ? '<div class="empty-state empty-state-success mt-10"><div class="empty-state-icon">' + ICONS.check + '</div><h3>Everyone has polled!</h3><p>All ' + totals.totalStudents + ' students submitted their response.</p></div>'
      : filteredUnpolled.length === 0
        ? `<p class="field-hint mt-10">No unpolled students match "${esc(state.participantsSearch)}".</p>`
        : filteredUnpolled.map((m) => `
          <div class="list-row">
            <div class="list-row-main">
              <div class="list-row-name">${esc(m.name)}</div>
              <div class="list-row-sub reg-no-text">${esc(m.regNo)}</div>
            </div>
            <span class="badge badge-danger">Unpolled</span>
          </div>
        `).join('');

    return `
      <button type="button" class="back-link" id="part-back-btn">${ICONS.back} Back to open polls</button>

      <div class="page-header">
        <div>
          <h1 class="page-title">${esc(poll.title)}</h1>
          <p class="page-subtitle">
            <span class="badge ${poll.isClosed ? 'badge-neutral' : 'badge-success'}">${poll.isClosed ? 'Closed' : 'Open'}</span>
            ${poll.deadline ? ` · ${esc(formatDateTime(poll.deadline))}` : ''}
          </p>
        </div>
        <div class="header-actions">
          ${liveBadgeHtml()}
          <button type="button" class="btn btn-secondary btn-sm" id="part-refresh-btn">Refresh</button>
        </div>
      </div>

      <div class="kpi-grid">
        <div class="kpi-card">
          <div class="kpi-value">${totals.totalStudents}</div>
          <div class="kpi-label">Total students</div>
        </div>
        <div class="kpi-card kpi-success">
          <div class="kpi-value">${totals.polledCount}</div>
          <div class="kpi-label">Polled (${totals.responseRate}%)</div>
        </div>
        <div class="kpi-card ${totals.unpolledCount > 0 ? 'kpi-danger' : 'kpi-success'}">
          <div class="kpi-value">${totals.unpolledCount}</div>
          <div class="kpi-label">Unpolled</div>
        </div>
      </div>

      <div class="export-bar">
        ${isAdmin ? `<button type="button" class="btn btn-pdf btn-sm" id="download-pdf-btn">${ICONS.download} Download PDF Report</button>` : ''}
        <button type="button" class="btn btn-soft btn-sm" id="copy-unpolled-btn" ${unpolled.length === 0 ? 'disabled' : ''}>${ICONS.copy} Copy unpolled list (${unpolled.length})</button>
        ${isAdmin ? `
          <button type="button" class="btn btn-soft btn-sm" id="copy-summary-btn">${ICONS.copy} Copy summary</button>
          <button type="button" class="btn btn-secondary btn-sm" id="export-csv-btn">${ICONS.download} Export CSV</button>
        ` : ''}
      </div>

      <section class="charts-grid ${isAdmin && options ? 'charts-grid-2' : ''}">
        <div class="chart-card">
          <h2 class="section-title">Completion chart</h2>
          <div class="donut-wrap">
            <canvas id="completion-donut-canvas" class="donut-canvas" aria-label="Polled vs unpolled chart"></canvas>
            <div class="chart-legend">
              <span class="legend-item"><span class="legend-dot legend-dot-polled"></span>Polled (${totals.polledCount})</span>
              <span class="legend-item"><span class="legend-dot legend-dot-unpolled"></span>Unpolled (${totals.unpolledCount})</span>
            </div>
          </div>
        </div>

        ${isAdmin && options ? `
          <div class="chart-card">
            <h2 class="section-title">Option breakdown graph</h2>
            <div class="bar-canvas-wrap">
              <canvas id="option-bar-canvas" class="bar-canvas" aria-label="Option votes bar graph"></canvas>
            </div>
          </div>
        ` : ''}
      </section>

      <div class="field">
        <input id="part-search-input" class="input" type="search" placeholder="Search both lists by Register Number or Name…" value="${esc(state.participantsSearch)}" />
      </div>

      <div class="split-lists">
        <section class="split-list-card">
          <div class="split-list-head split-list-head-polled">
            <h2 class="split-list-title">Polled students</h2>
            <span class="badge badge-success">${polled.length}</span>
          </div>
          <div class="split-list-body">${polledHtml}</div>
        </section>

        <section class="split-list-card">
          <div class="split-list-head split-list-head-unpolled">
            <h2 class="split-list-title">Unpolled students</h2>
            <span class="badge badge-danger">${unpolled.length}</span>
          </div>
          <div class="split-list-body">${unpolledHtml}</div>
        </section>
      </div>
    `;
  }

  function bindParticipantsHandlers() {
    document.getElementById('part-back-btn').addEventListener('click', () => {
      state.activeTab = 'open';
      render();
    });

    document.getElementById('part-refresh-btn').addEventListener('click', async () => {
      try {
        state.participantsData = await api('GET', `/api/polls/${encodeURIComponent(state.participantsPollId)}/participants`);
        toast('Updated!');
        render();
      } catch (err) {
        toast(err.message, 'error');
      }
    });

    const search = document.getElementById('part-search-input');
    search.addEventListener('input', () => {
      state.participantsSearch = search.value;
      render();
      const next = document.getElementById('part-search-input');
      if (next) { next.focus(); next.setSelectionRange(next.value.length, next.value.length); }
    });

    const copyUnpolled = document.getElementById('copy-unpolled-btn');
    if (copyUnpolled) {
      copyUnpolled.addEventListener('click', () => {
        const d = state.participantsData;
        const lines = [
          `Unpolled list for "${d.poll.title}" (${d.unpolled.length}):`,
          ...d.unpolled.map((m) => `${m.regNo} - ${m.name}`)
        ];
        copyText(lines.join('\n'), 'Unpolled list copied!');
      });
    }

    const copySum = document.getElementById('copy-summary-btn');
    if (copySum) {
      copySum.addEventListener('click', () => {
        const d = state.participantsData;
        const lines = [
          `*${d.poll.title}*`,
          `Total: ${d.totals.totalStudents} | Polled: ${d.totals.polledCount} | Unpolled: ${d.totals.unpolledCount}`,
          '',
          'Breakdown:'
        ];
        for (const o of d.options || []) lines.push(`- ${o.label}: ${o.count}${o.limit ? `/${o.limit}` : ''}`);
        if (d.unpolled.length > 0) {
          lines.push('', `Unpolled (${d.unpolled.length}):`);
          for (const m of d.unpolled) lines.push(`- ${m.regNo} ${m.name}`);
        } else {
          lines.push('', 'Everyone has polled!');
        }
        copyText(lines.join('\n'), 'Summary copied (ready for WhatsApp)!');
      });
    }

    const pdfBtn = document.getElementById('download-pdf-btn');
    if (pdfBtn) {
      pdfBtn.addEventListener('click', () => {
        try {
          window.ClassPollPDF.downloadPollPdf(state.participantsData);
          toast('PDF report downloaded!', 'success');
        } catch (err) {
          toast('Could not generate PDF: ' + err.message, 'error');
        }
      });
    }

    const csvBtn = document.getElementById('export-csv-btn');
    if (csvBtn) {
      csvBtn.addEventListener('click', async () => {
        const pollId = state.participantsPollId;
        if (state.mode === 'preview') {
          const data = await api('GET', `/api/admin/polls/${encodeURIComponent(pollId)}/export?format=csv`);
          triggerDownload(data.csv, data.filename, 'text/csv;charset=utf-8');
          toast('CSV downloaded!', 'success');
          return;
        }
        window.location.href = `/api/admin/polls/${encodeURIComponent(pollId)}/export?format=csv`;
        toast('CSV download started!', 'success');
      });
    }
  }

  // -------------------------------------------------------------------------
  // Admin: Student Accounts View
  // -------------------------------------------------------------------------
  function renderAdminStudentsView() {
    const q = state.studentSearch.trim().toLowerCase();
    const filtered = state.students.filter(
      (s) => !q || s.name.toLowerCase().includes(q) || s.regNo.toLowerCase().includes(q)
    );
    const rosterCount = state.students.filter((s) => s.active && s.inRoster !== false).length;

    return `
      <div class="page-header">
        <div>
          <h1 class="page-title">Students &amp; Admins</h1>
          <p class="page-subtitle">${rosterCount} students counted in class polls · Admins: BAM057 &amp; ELANKEERTHANA.</p>
        </div>
        <div class="action-row">
          <button type="button" class="btn btn-secondary btn-sm" id="bulk-import-btn">Bulk import</button>
          <button type="button" class="btn btn-primary btn-sm" id="add-student-btn">${ICONS.plus} Add student</button>
        </div>
      </div>

      ${renderInviteCard(false)}

      <section class="card">
        <div class="field">
          <input id="student-search-input" class="input" type="search" placeholder="Search by Register Number or Name…" value="${esc(state.studentSearch)}" />
        </div>

        ${filtered.length === 0 ? `
          <div class="empty-state"><h3>No matching accounts</h3><p>Try a different register number or name.</p></div>
        ` : filtered.map((s) => `
          <div class="list-row">
            <div class="list-row-main">
              <div class="list-row-name">
                ${esc(s.name)}
                ${s.role === 'admin' ? '<span class="badge badge-primary">Admin</span>' : ''}
                ${!s.inRoster ? '<span class="badge badge-neutral">Not in roster</span>' : ''}
                ${!s.active ? '<span class="badge badge-danger">Inactive</span>' : ''}
              </div>
              <div class="list-row-sub reg-no-text">
                ${esc(s.regNo)}${(s.aliases || []).length ? ` (also ${esc(s.aliases.join(', '))})` : ''}
                · ${s.hasCustomPassword ? 'Custom password' : 'Default (change on login)'}
              </div>
            </div>
            <div class="action-row-sm">
              ${s.id !== state.user.id ? `
                <button type="button" class="btn ${s.role === 'admin' ? 'btn-secondary' : 'btn-admin-promote'} btn-sm" data-toggle-role="${esc(s.id)}" data-next-role="${s.role === 'admin' ? 'student' : 'admin'}">
                  ${s.role === 'admin' ? 'Remove Admin' : 'Make Admin'}
                </button>
              ` : ''}
              <button type="button" class="btn btn-soft btn-sm" data-reset-pw="${esc(s.id)}" title="Reset password (prompts change on next login)">${ICONS.reset} Reset PW</button>
              <button type="button" class="btn btn-secondary btn-sm" data-edit-student="${esc(s.id)}">${ICONS.edit} Edit</button>
              ${s.id !== state.user.id ? `<button type="button" class="btn btn-danger-ghost btn-sm" data-delete-student="${esc(s.id)}" aria-label="Remove account">${ICONS.trash}</button>` : ''}
            </div>
          </div>
        `).join('')}
      </section>
    `;
  }

  function bindAdminStudentsHandlers() {
    bindInviteCardHandlers();
    document.getElementById('add-student-btn').addEventListener('click', () => {
      state.modal = { type: 'student-form', student: null, error: '' };
      render();
    });
    document.getElementById('bulk-import-btn').addEventListener('click', () => {
      state.modal = { type: 'bulk-import', error: '', result: null };
      render();
    });

    const search = document.getElementById('student-search-input');
    search.addEventListener('input', () => {
      state.studentSearch = search.value;
      render();
      const next = document.getElementById('student-search-input');
      if (next) { next.focus(); next.setSelectionRange(next.value.length, next.value.length); }
    });

    appEl.querySelectorAll('[data-edit-student]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const s = state.students.find((u) => u.id === btn.dataset.editStudent);
        if (s) { state.modal = { type: 'student-form', student: s, error: '' }; render(); }
      });
    });

    appEl.querySelectorAll('[data-toggle-role]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.toggleRole;
        const nextRole = btn.dataset.nextRole;
        btn.disabled = true;
        try {
          const data = await api('POST', `/api/admin/students/${encodeURIComponent(id)}/role`, { role: nextRole });
          await refreshAuthedData();
          toast(data.message, 'success');
          render();
        } catch (err) {
          toast(err.message, 'error');
          btn.disabled = false;
        }
      });
    });

    appEl.querySelectorAll('[data-reset-pw]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const s = state.students.find((u) => u.id === btn.dataset.resetPw);
        if (!s) return;
        btn.disabled = true;
        try {
          const data = await api('POST', `/api/admin/students/${encodeURIComponent(s.id)}/reset-password`);
          await refreshAuthedData();
          toast(data.message, 'success');
          render();
        } catch (err) {
          toast(err.message, 'error');
          btn.disabled = false;
        }
      });
    });

    appEl.querySelectorAll('[data-delete-student]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const s = state.students.find((u) => u.id === btn.dataset.deleteStudent);
        if (s) { state.modal = { type: 'confirm-delete-student', student: s }; render(); }
      });
    });
  }

  // -------------------------------------------------------------------------
  // Super Admin: Classroom Approvals (SURYA V M / BAM057 ONLY)
  // -------------------------------------------------------------------------
  function renderSuperClassroomsView() {
    const pending = state.classrooms.filter((c) => c.status === 'pending');
    const others = state.classrooms.filter((c) => c.status !== 'pending');

    return `
      <div class="page-header">
        <div>
          <h1 class="page-title">Classrooms</h1>
          <p class="page-subtitle">Approve or reject new classroom requests. Only SURYA V M (BAM057) has access.</p>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" id="super-refresh-btn">Refresh</button>
      </div>

      <section class="card mb-14">
        <h2 class="section-title">Pending approval (${pending.length})</h2>
        ${pending.length === 0 ? '<p class="field-hint">No pending classroom requests right now.</p>' : pending.map((c) => `
          <div class="list-row">
            <div class="list-row-main">
              <div class="list-row-name">${esc(c.name)} ${c.section ? `<span class="badge badge-neutral">${esc(c.section)}</span>` : ''} <span class="badge badge-warning">Pending</span></div>
              <div class="list-row-sub">Requested by <strong>${esc(c.requestedByName)}</strong> (<span class="reg-no-text">${esc(c.requestedByRegNo)}</span>)</div>
            </div>
            <div class="action-row-sm">
              <button type="button" class="btn btn-primary btn-sm" data-cls-decision="approved" data-cls-id="${esc(c.id)}">Approve</button>
              <button type="button" class="btn btn-danger-ghost btn-sm" data-cls-decision="rejected" data-cls-id="${esc(c.id)}">Reject</button>
            </div>
          </div>
        `).join('')}
      </section>

      <section class="card">
        <h2 class="section-title">All classrooms (${others.length})</h2>
        ${others.length === 0 ? '<p class="field-hint">No classrooms yet.</p>' : others.map((c) => `
          <div class="list-row">
            <div class="list-row-main">
              <div class="list-row-name">
                ${esc(c.name)}
                ${c.section ? `<span class="badge badge-neutral">${esc(c.section)}</span>` : ''}
                <span class="badge ${c.status === 'approved' ? 'badge-success' : 'badge-danger'}">${esc(c.status)}</span>
              </div>
              <div class="list-row-sub">
                Admin: ${esc(c.requestedByName)} (<span class="reg-no-text">${esc(c.requestedByRegNo)}</span>) · ${c.studentCount} students · ${c.pollCount} polls
                ${c.tablePrefix ? ` · <span class="table-prefix-pill">${esc(c.tablePrefix)}_*</span>` : ''}
              </div>
            </div>
            <div class="action-row-sm">
              ${c.status === 'approved' && c.joinToken ? `<button type="button" class="btn btn-soft btn-sm" data-copy-cls-invite="${esc(buildJoinUrl(c.joinToken))}">${ICONS.copy} Invite link</button>` : ''}
              ${c.id !== 'cls_aiml_2025_2029' ? `
                <button type="button" class="btn btn-secondary btn-sm" data-cls-decision="${c.status === 'approved' ? 'rejected' : 'approved'}" data-cls-id="${esc(c.id)}">
                  ${c.status === 'approved' ? 'Deactivate' : 'Approve'}
                </button>
              ` : '<span class="badge badge-primary">Primary</span>'}
            </div>
          </div>
        `).join('')}
      </section>
    `;
  }

  function bindSuperClassroomsHandlers() {
    appEl.querySelectorAll('[data-copy-cls-invite]').forEach((btn) => {
      btn.addEventListener('click', () => copyText(btn.dataset.copyClsInvite, 'Classroom invite link copied!'));
    });

    const refresh = document.getElementById('super-refresh-btn');
    if (refresh) {
      refresh.addEventListener('click', async () => {
        try {
          const data = await api('GET', '/api/super/classrooms');
          state.classrooms = data.classrooms || [];
          render();
          toast('Classrooms refreshed.');
        } catch (err) {
          toast(err.message, 'error');
        }
      });
    }

    appEl.querySelectorAll('[data-cls-decision]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.clsId;
        const decision = btn.dataset.clsDecision;
        btn.disabled = true;
        try {
          const data = await api('POST', `/api/super/classrooms/${encodeURIComponent(id)}/decision`, { decision });
          const clsData = await api('GET', '/api/super/classrooms');
          state.classrooms = clsData.classrooms || [];
          toast(data.message, 'success');
          render();
        } catch (err) {
          toast(err.message, 'error');
          btn.disabled = false;
        }
      });
    });
  }

  // -------------------------------------------------------------------------
  // Account View
  // -------------------------------------------------------------------------
  async function performLogout() {
    try { await api('POST', '/api/auth/logout'); } catch { /* ignore */ }
    state.user = null;
    state.sessionExpiresAt = null;
    state.polls = [];
    state.students = [];
    state.drafts = {};
    state.participantsData = null;
    state.modal = null;
    state.authError = '';
    state.activeTab = 'open';
    landingHeroPlayed = false;
    toast('Signed out.');
    render();
  }

  function renderAccountView() {
    const isAdmin = state.user.role === 'admin';
    const expiryText = state.sessionExpiresAt ? formatDateTime(state.sessionExpiresAt) : '30 days from sign-in';
    return `
      <div class="page-header">
        <div>
          <h1 class="page-title">Account</h1>
          <p class="page-subtitle">Your session stays active for 30 days. You can sign out anytime.</p>
        </div>
      </div>

      <section class="card mb-14">
        <div class="kv-row"><span class="kv-label">Appearance</span><span class="kv-val">${themeToggleButtonHtml('account-theme-btn')}</span></div>
        <div class="kv-row"><span class="kv-label">Name</span><span class="kv-val">${esc(state.user.name)}</span></div>
        <div class="kv-row"><span class="kv-label">Classroom</span><span class="kv-val">${esc(state.user.classroomName || 'AIML 2025-2029')}${state.user.classroomSection ? ` · ${esc(state.user.classroomSection)}` : ''}</span></div>
        <div class="kv-row"><span class="kv-label">Register Number / ID</span><span class="kv-val reg-no-text">${esc(state.user.regNo)}</span></div>
        <div class="kv-row"><span class="kv-label">Role</span><span class="kv-val"><span class="badge ${isAdmin ? 'badge-primary' : 'badge-neutral'}">${isAdmin ? 'Admin' : 'Student'}</span></span></div>
        <div class="kv-row"><span class="kv-label">Session expires</span><span class="kv-val">${esc(expiryText)}</span></div>
      </section>

      <section class="card mb-14">
        <h2 class="section-title">Change password</h2>
        <p class="field-hint mb-12">Update your personal password anytime below.</p>
        <form id="change-pw-form" novalidate>
          <div class="field">
            <label for="cur-pw">Current password</label>
            <input id="cur-pw" class="input" type="password" autocomplete="current-password" required />
          </div>
          <div class="field">
            <label for="new-pw">New password</label>
            <input id="new-pw" class="input" type="password" autocomplete="new-password" placeholder="At least 6 characters" required />
          </div>
          <div class="field">
            <label for="confirm-pw">Confirm new password</label>
            <input id="confirm-pw" class="input" type="password" autocomplete="new-password" required />
          </div>
          <div id="pw-form-error" class="alert alert-error hidden" role="alert"></div>
          <button type="submit" class="btn btn-primary" id="save-pw-btn">Update password</button>
        </form>
      </section>

      <section class="card">
        <h2 class="section-title">Sign out</h2>
        <p class="field-hint mb-12">Sign out now, or your login will automatically expire after 30 days.</p>
        <button type="button" class="btn btn-danger" id="logout-btn">Sign out</button>
      </section>
    `;
  }

  function bindAccountHandlers() {
    const accTheme = document.getElementById('account-theme-btn');
    if (accTheme) accTheme.addEventListener('click', toggleTheme);

    const pwForm = document.getElementById('change-pw-form');
    if (pwForm) {
      pwForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const errEl = document.getElementById('pw-form-error');
        const curPw = document.getElementById('cur-pw').value;
        const newPw = document.getElementById('new-pw').value;
        const confirmPw = document.getElementById('confirm-pw').value;
        errEl.classList.add('hidden');
        if (newPw !== confirmPw) {
          errEl.textContent = 'The two new passwords do not match.';
          errEl.classList.remove('hidden');
          return;
        }
        const btn = document.getElementById('save-pw-btn');
        btn.disabled = true;
        try {
          const data = await api('POST', '/api/auth/change-password', { currentPassword: curPw, newPassword: newPw });
          state.user = data.user;
          toast('Password updated!', 'success');
          render();
        } catch (err) {
          errEl.textContent = err.message;
          errEl.classList.remove('hidden');
          btn.disabled = false;
        }
      });
    }

    document.getElementById('logout-btn').addEventListener('click', performLogout);
  }

  // -------------------------------------------------------------------------
  // Modals
  // -------------------------------------------------------------------------
  function openPollModal(poll) {
    state.modal = {
      type: 'poll-form',
      editingId: poll ? poll.id : null,
      title: poll ? poll.title : '',
      description: poll ? poll.description : '',
      allowMultiple: poll ? poll.allowMultiple : false,
      deadline: poll && poll.deadline ? toDatetimeLocalValue(poll.deadline) : '',
      options: poll
        ? poll.options.map((o) => ({ id: o.id, label: o.label, limit: o.limit ?? '' }))
        : [{ id: null, label: '', limit: '' }, { id: null, label: '', limit: '' }],
      error: ''
    };
    render();
  }

  function closeModal() {
    state.modal = null;
    renderModal();
  }

  function renderModal() {
    const m = state.modal;
    if (!m) { modalRoot.innerHTML = ''; return; }

    let content = '';
    if (m.type === 'create-classroom') {
      content = `
        <div class="modal-header">
          <h2 class="modal-title">Create a new classroom</h2>
          <button type="button" class="btn btn-ghost btn-sm" data-close-modal aria-label="Close">${ICONS.close}</button>
        </div>
        ${m.successMsg ? `
          <div class="alert alert-success">${esc(m.successMsg)}</div>
          <div class="modal-footer">
            <button type="button" class="btn btn-primary" data-close-modal>Done</button>
          </div>
        ` : `
          <p class="field-hint mb-12">Request a new classroom space. Once <strong>SURYA V M (BAM057)</strong> approves it, you can sign in and add your own students and polls.</p>
          <form id="create-cls-form" novalidate>
            <div class="field">
              <label for="cc-name">Classroom / Department Name</label>
              <input id="cc-name" class="input" type="text" placeholder="e.g. CSE 2025-2029" required />
            </div>
            <div class="field">
              <label for="cc-section">Section (optional)</label>
              <input id="cc-section" class="input uppercase-input" type="text" placeholder="e.g. A or B" />
            </div>
            <div class="field">
              <label for="cc-admin-name">Your Full Name (Admin)</label>
              <input id="cc-admin-name" class="input uppercase-input" type="text" placeholder="e.g. CLASS REP NAME" required />
            </div>
            <div class="field">
              <label for="cc-admin-reg">Your Admin Login ID</label>
              <input id="cc-admin-reg" class="input uppercase-input" type="text" placeholder="e.g. CSEAADMIN01" required />
            </div>
            <div class="field">
              <label for="cc-pw">Choose Password</label>
              <input id="cc-pw" class="input" type="password" placeholder="At least 6 characters" required />
            </div>
            ${m.error ? `<div class="alert alert-error" role="alert">${esc(m.error)}</div>` : ''}
            <div class="modal-footer">
              <button type="button" class="btn btn-secondary" data-close-modal>Cancel</button>
              <button type="submit" class="btn btn-primary" id="cc-save-btn">Request classroom</button>
            </div>
          </form>
        `}
      `;
    } else if (m.type === 'force-change-password') {
      content = `
        <div class="modal-header">
          <h2 class="modal-title">Change your password</h2>
        </div>
        <div class="alert alert-warning">
          Welcome, <strong>${esc(state.user.name)}</strong>! Before continuing, please create a new personal password (your login will stay active for <strong>30 days</strong>).
        </div>
        <form id="force-pw-modal-form" novalidate>
          <div class="field">
            <label for="fpw-new">New password</label>
            <input id="fpw-new" class="input" type="password" autocomplete="new-password" placeholder="At least 6 characters (not your ID)" required />
            <p class="field-hint">Must be at least 6 characters and different from <strong>${esc(state.user.regNo)}</strong>${(state.user.aliases || []).length ? ` and <strong>${esc(state.user.aliases.join(', '))}</strong>` : ''}.</p>
          </div>
          <div class="field">
            <label for="fpw-confirm">Confirm new password</label>
            <input id="fpw-confirm" class="input" type="password" autocomplete="new-password" placeholder="Re-enter your new password" required />
          </div>
          ${m.error ? `<div class="alert alert-error" role="alert">${esc(m.error)}</div>` : ''}
          <div class="modal-footer">
            <button type="button" class="btn btn-ghost" id="fpw-logout-btn">Sign out</button>
            <button type="submit" class="btn btn-primary" id="fpw-save-btn">Save password &amp; continue</button>
          </div>
        </form>
      `;
    } else if (m.type === 'poll-form') {
      content = `
        <div class="modal-header">
          <h2 class="modal-title">${m.editingId ? 'Edit poll' : 'Create poll or sign-up'}</h2>
          <button type="button" class="btn btn-ghost btn-sm" data-close-modal aria-label="Close">${ICONS.close}</button>
        </div>
        <form id="poll-modal-form" novalidate>
          <div class="field">
            <label for="pm-title">Title</label>
            <input id="pm-title" class="input" type="text" placeholder="e.g. Lab Viva Slot Sign-up" value="${esc(m.title)}" required />
          </div>
          <div class="field">
            <label for="pm-desc">Description (optional)</label>
            <textarea id="pm-desc" class="textarea" placeholder="Add instructions for students…">${esc(m.description)}</textarea>
          </div>
          <div class="field">
            <label for="pm-deadline">Deadline (optional)</label>
            <input id="pm-deadline" class="input" type="datetime-local" value="${esc(m.deadline)}" />
          </div>
          <label class="checkbox-row">
            <input id="pm-multi" type="checkbox" ${m.allowMultiple ? 'checked' : ''} />
            <span>Allow students to select multiple options</span>
          </label>
          <div class="field mt-10">
            <label>Response options</label>
            <div class="option-builder-header"><span>Option label</span><span>Max limit</span><span></span></div>
            <div>
              ${m.options.map((opt, idx) => `
                <div class="option-builder-row">
                  <input class="input" type="text" data-opt-idx="${idx}" data-opt-field="label" placeholder="Option ${idx + 1}" value="${esc(opt.label)}" />
                  <input class="input" type="number" min="1" max="1000" data-opt-idx="${idx}" data-opt-field="limit" placeholder="Any" value="${esc(opt.limit)}" />
                  <button type="button" class="btn btn-danger-ghost btn-sm" data-remove-opt="${idx}" ${m.options.length <= 2 ? 'disabled' : ''} aria-label="Remove">${ICONS.close}</button>
                </div>
              `).join('')}
            </div>
            <button type="button" class="btn btn-secondary btn-sm" id="pm-add-opt-btn">${ICONS.plus} Add option</button>
          </div>
          ${m.error ? `<div class="alert alert-error" role="alert">${esc(m.error)}</div>` : ''}
          <div class="modal-footer">
            <button type="button" class="btn btn-secondary" data-close-modal>Cancel</button>
            <button type="submit" class="btn btn-primary" id="pm-save-btn">${m.editingId ? 'Save changes' : 'Publish poll'}</button>
          </div>
        </form>
      `;
    } else if (m.type === 'admin-vote') {
      const p = m.poll;
      content = `
        <div class="modal-header">
          <h2 class="modal-title">Your vote — ${esc(p.title)}</h2>
          <button type="button" class="btn btn-ghost btn-sm" data-close-modal aria-label="Close">${ICONS.close}</button>
        </div>
        <div class="option-list">
          ${p.options.map((o) => {
            const checked = m.selected.includes(o.id);
            const disabled = o.isFull && !checked;
            return `
              <label class="option-item ${checked ? 'selected' : ''} ${disabled ? 'disabled' : ''}">
                <span class="option-item-left">
                  <input type="${p.allowMultiple ? 'checkbox' : 'radio'}" name="av_opt" value="${esc(o.id)}" data-av-opt ${checked ? 'checked' : ''} ${disabled ? 'disabled' : ''} />
                  <span class="option-label">${esc(o.label)}</span>
                </span>
                ${o.limit !== null ? `<span class="badge ${o.isFull ? 'badge-danger' : 'badge-neutral'}">${o.isFull ? 'Full' : `${o.spotsLeft} left`}</span>` : ''}
              </label>
            `;
          }).join('')}
        </div>
        ${m.error ? `<div class="alert alert-error mt-10" role="alert">${esc(m.error)}</div>` : ''}
        <div class="modal-footer">
          <button type="button" class="btn btn-secondary" data-close-modal>Cancel</button>
          <button type="button" class="btn btn-primary" id="av-save-btn" ${m.selected.length === 0 ? 'disabled' : ''}>Submit response</button>
        </div>
      `;
    } else if (m.type === 'confirm-delete-poll') {
      content = `
        <div class="modal-header">
          <h2 class="modal-title">Delete poll?</h2>
          <button type="button" class="btn btn-ghost btn-sm" data-close-modal aria-label="Close">${ICONS.close}</button>
        </div>
        <p class="poll-desc">Permanently delete <strong>${esc(m.poll.title)}</strong> and all its responses?</p>
        <div class="modal-footer">
          <button type="button" class="btn btn-secondary" data-close-modal>Cancel</button>
          <button type="button" class="btn btn-danger" id="confirm-del-poll-btn">Delete poll</button>
        </div>
      `;
    } else if (m.type === 'student-form') {
      const s = m.student;
      content = `
        <div class="modal-header">
          <h2 class="modal-title">${s ? 'Edit account' : 'Add student'}</h2>
          <button type="button" class="btn btn-ghost btn-sm" data-close-modal aria-label="Close">${ICONS.close}</button>
        </div>
        <form id="student-modal-form" novalidate>
          <div class="field">
            <label for="sm-reg">Register Number / ID</label>
            <input id="sm-reg" class="input uppercase-input" type="text" placeholder="e.g. 927625BAM023" value="${esc(s ? s.regNo : '')}" required />
          </div>
          <div class="field">
            <label for="sm-name">Full Name</label>
            <input id="sm-name" class="input uppercase-input" type="text" placeholder="e.g. STUDENT NAME" value="${esc(s ? s.name : '')}" required />
          </div>
          <div class="field">
            <label for="sm-role">Role</label>
            <select id="sm-role" class="select">
              <option value="student" ${!s || s.role === 'student' ? 'selected' : ''}>Student</option>
              <option value="admin" ${s && s.role === 'admin' ? 'selected' : ''}>Admin</option>
            </select>
          </div>
          <label class="checkbox-row">
            <input id="sm-roster" type="checkbox" ${!s || s.inRoster !== false ? 'checked' : ''} />
            <span>Include in class poll totals (Polled / Unpolled)</span>
          </label>
          ${s ? `
            <label class="checkbox-row">
              <input id="sm-active" type="checkbox" ${s.active ? 'checked' : ''} />
              <span>Account active</span>
            </label>
          ` : ''}
          <div class="field mt-8">
            <label for="sm-pw">Admin password (admins only, optional)</label>
            <input id="sm-pw" class="input" type="password" placeholder="Leave blank for default admin password or Register No" />
            <p class="field-hint">Students always use their Register Number. Admins use the default admin password unless customized here.</p>
          </div>
          ${m.error ? `<div class="alert alert-error" role="alert">${esc(m.error)}</div>` : ''}
          <div class="modal-footer">
            <button type="button" class="btn btn-secondary" data-close-modal>Cancel</button>
            <button type="submit" class="btn btn-primary" id="sm-save-btn">${s ? 'Save account' : 'Add student'}</button>
          </div>
        </form>
      `;
    } else if (m.type === 'bulk-import') {
      content = `
        <div class="modal-header">
          <h2 class="modal-title">Bulk import students</h2>
          <button type="button" class="btn btn-ghost btn-sm" data-close-modal aria-label="Close">${ICONS.close}</button>
        </div>
        <form id="bulk-form" novalidate>
          <div class="field">
            <label for="bulk-text">Paste one student per line (RegisterNumber, Name)</label>
            <textarea id="bulk-text" class="textarea textarea-tall" placeholder="927625BAM023, STUDENT ONE&#10;927625BAM047, STUDENT TWO&#10;927625BAM054, STUDENT THREE"></textarea>
            <p class="field-hint">Works with Excel/Sheets copy-paste (tab, comma, or space separated). Initial password defaults to each student's Register Number.</p>
          </div>
          ${m.error ? `<div class="alert alert-error" role="alert">${esc(m.error)}</div>` : ''}
          ${m.result ? `<div class="alert alert-success">Added <strong>${m.result.added}</strong> student(s). Skipped <strong>${m.result.skipped}</strong> duplicate(s).${m.result.errors.length ? `<br/>Issues: ${esc(m.result.errors.slice(0, 4).join('; '))}` : ''}</div>` : ''}
          <div class="modal-footer">
            <button type="button" class="btn btn-secondary" data-close-modal>Close</button>
            <button type="submit" class="btn btn-primary" id="bulk-save-btn">Import students</button>
          </div>
        </form>
      `;
    } else if (m.type === 'confirm-delete-student') {
      content = `
        <div class="modal-header">
          <h2 class="modal-title">Remove account?</h2>
          <button type="button" class="btn btn-ghost btn-sm" data-close-modal aria-label="Close">${ICONS.close}</button>
        </div>
        <p class="poll-desc">Remove <strong>${esc(m.student.name)}</strong> (<span class="reg-no-text">${esc(m.student.regNo)}</span>) and their responses?</p>
        <div class="modal-footer">
          <button type="button" class="btn btn-secondary" data-close-modal>Cancel</button>
          <button type="button" class="btn btn-danger" id="confirm-del-student-btn">Remove account</button>
        </div>
      `;
    }

    modalRoot.innerHTML = `<div class="modal-backdrop" id="modal-backdrop"><div class="modal" role="dialog" aria-modal="true">${content}</div></div>`;
    if (m.type !== 'force-change-password') {
      document.getElementById('modal-backdrop').addEventListener('click', (e) => {
        if (e.target.id === 'modal-backdrop') closeModal();
      });
      modalRoot.querySelectorAll('[data-close-modal]').forEach((b) => b.addEventListener('click', closeModal));
    }
    bindModalHandlers(m);
  }

  function syncPollModalDraft() {
    const m = state.modal;
    if (!m || m.type !== 'poll-form') return;
    const t = document.getElementById('pm-title');
    const d = document.getElementById('pm-desc');
    const dl = document.getElementById('pm-deadline');
    const ml = document.getElementById('pm-multi');
    if (t) m.title = t.value;
    if (d) m.description = d.value;
    if (dl) m.deadline = dl.value;
    if (ml) m.allowMultiple = ml.checked;
    modalRoot.querySelectorAll('[data-opt-idx]').forEach((inp) => {
      const idx = Number(inp.dataset.optIdx);
      if (m.options[idx]) m.options[idx][inp.dataset.optField] = inp.value;
    });
  }

  function bindModalHandlers(m) {
    if (m.type === 'create-classroom') {
      const form = document.getElementById('create-cls-form');
      if (form) {
        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          m.error = '';
          const payload = {
            name: document.getElementById('cc-name').value.trim(),
            section: document.getElementById('cc-section').value.trim().toUpperCase(),
            adminName: document.getElementById('cc-admin-name').value.trim().toUpperCase(),
            adminRegNo: document.getElementById('cc-admin-reg').value.trim().toUpperCase(),
            password: document.getElementById('cc-pw').value
          };
          const btn = document.getElementById('cc-save-btn');
          btn.disabled = true;
          btn.textContent = 'Submitting…';
          try {
            const data = await api('POST', '/api/classrooms/request', payload);
            m.successMsg = data.message;
            renderModal();
          } catch (err) {
            m.error = err.message;
            renderModal();
          }
        });
      }
    } else if (m.type === 'force-change-password') {
      document.getElementById('fpw-logout-btn').addEventListener('click', performLogout);
      document.getElementById('force-pw-modal-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const newPassword = document.getElementById('fpw-new').value;
        const confirmPassword = document.getElementById('fpw-confirm').value;
        m.error = '';
        if (newPassword.length < 6) { m.error = 'New password must be at least 6 characters long.'; renderModal(); return; }
        if (newPassword !== confirmPassword) { m.error = 'The two passwords do not match.'; renderModal(); return; }
        const btn = document.getElementById('fpw-save-btn');
        btn.disabled = true;
        btn.textContent = 'Saving…';
        try {
          const data = await api('POST', '/api/auth/set-initial-password', { newPassword });
          state.user = data.user;
          state.modal = null;
          await refreshAuthedData();
          try {
            const me = await api('GET', '/api/auth/me');
            state.sessionExpiresAt = me.sessionExpiresAt || null;
          } catch { /* ignore */ }
          toast('Password updated! You stay signed in for 30 days.', 'success');
          render();
        } catch (err) {
          m.error = err.message;
          renderModal();
        }
      });
    } else if (m.type === 'poll-form') {
      document.getElementById('pm-add-opt-btn').addEventListener('click', () => {
        syncPollModalDraft();
        m.options.push({ id: null, label: '', limit: '' });
        renderModal();
      });
      modalRoot.querySelectorAll('[data-remove-opt]').forEach((btn) => {
        btn.addEventListener('click', () => {
          syncPollModalDraft();
          if (m.options.length > 2) m.options.splice(Number(btn.dataset.removeOpt), 1);
          renderModal();
        });
      });
      document.getElementById('poll-modal-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        syncPollModalDraft();
        m.error = '';
        const payload = {
          title: m.title,
          description: m.description,
          allowMultiple: m.allowMultiple,
          deadline: m.deadline ? new Date(m.deadline).toISOString() : null,
          options: m.options.map((o) => ({ id: o.id || undefined, label: o.label, limit: o.limit === '' ? null : Number(o.limit) }))
        };
        document.getElementById('pm-save-btn').disabled = true;
        try {
          if (m.editingId) {
            await api('PUT', `/api/admin/polls/${encodeURIComponent(m.editingId)}`, payload);
            toast('Poll updated!', 'success');
          } else {
            await api('POST', '/api/admin/polls', payload);
            toast('Poll published!', 'success');
            state.adminPollFilter = 'open';
          }
          state.modal = null;
          await refreshAuthedData();
          render();
        } catch (err) {
          m.error = err.message;
          renderModal();
        }
      });
    } else if (m.type === 'admin-vote') {
      modalRoot.querySelectorAll('[data-av-opt]').forEach((inp) => {
        inp.addEventListener('change', () => {
          if (m.poll.allowMultiple) {
            const set = new Set(m.selected);
            if (inp.checked) set.add(inp.value); else set.delete(inp.value);
            m.selected = [...set];
          } else {
            m.selected = [inp.value];
          }
          renderModal();
        });
      });
      document.getElementById('av-save-btn').addEventListener('click', async () => {
        try {
          await api('POST', `/api/polls/${encodeURIComponent(m.poll.id)}/respond`, { optionIds: m.selected });
          state.modal = null;
          await refreshAuthedData();
          toast('Your vote has been recorded!', 'success');
          render();
        } catch (err) {
          m.error = err.message;
          renderModal();
        }
      });
    } else if (m.type === 'confirm-delete-poll') {
      document.getElementById('confirm-del-poll-btn').addEventListener('click', async () => {
        try {
          await api('DELETE', `/api/admin/polls/${encodeURIComponent(m.poll.id)}`);
          state.modal = null;
          await refreshAuthedData();
          toast('Poll deleted.');
          render();
        } catch (err) {
          toast(err.message, 'error');
          closeModal();
        }
      });
    } else if (m.type === 'student-form') {
      document.getElementById('student-modal-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        m.error = '';
        const activeEl = document.getElementById('sm-active');
        const payload = {
          regNo: document.getElementById('sm-reg').value.trim().toUpperCase(),
          name: document.getElementById('sm-name').value.trim().toUpperCase(),
          role: document.getElementById('sm-role').value,
          inRoster: document.getElementById('sm-roster').checked,
          password: document.getElementById('sm-pw').value || undefined
        };
        if (activeEl) payload.active = activeEl.checked;
        document.getElementById('sm-save-btn').disabled = true;
        try {
          if (m.student) {
            await api('PUT', `/api/admin/students/${encodeURIComponent(m.student.id)}`, payload);
            toast('Account updated!', 'success');
          } else {
            await api('POST', '/api/admin/students', payload);
            toast('Student added!', 'success');
          }
          state.modal = null;
          await refreshAuthedData();
          render();
        } catch (err) {
          m.error = err.message;
          renderModal();
        }
      });
    } else if (m.type === 'bulk-import') {
      document.getElementById('bulk-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        m.error = '';
        document.getElementById('bulk-save-btn').disabled = true;
        try {
          m.result = await api('POST', '/api/admin/students/bulk', { text: document.getElementById('bulk-text').value });
          await refreshAuthedData();
          render();
        } catch (err) {
          m.error = err.message;
          renderModal();
        }
      });
    } else if (m.type === 'confirm-delete-student') {
      document.getElementById('confirm-del-student-btn').addEventListener('click', async () => {
        try {
          await api('DELETE', `/api/admin/students/${encodeURIComponent(m.student.id)}`);
          state.modal = null;
          await refreshAuthedData();
          toast('Account removed.');
          render();
        } catch (err) {
          toast(err.message, 'error');
          closeModal();
        }
      });
    }
  }

  window.addEventListener('resize', () => {
    if (state.activeTab === 'participants' && state.participantsData) drawCharts();
  });

  if ('serviceWorker' in navigator && window.location.protocol === 'https:') {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js').catch(() => { /* ignore */ });
    });
  }

  init();
})();
