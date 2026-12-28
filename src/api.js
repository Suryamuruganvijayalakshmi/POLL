// Cloudflare Pages Functions API Backend — ClassPoll (2025 BAM) + Supabase
// Handles all /api/* requests using Web Standard APIs (zero npm dependencies).

const COOKIE_NAME = 'cp_session';
const PBKDF2_ITERATIONS = 100000;
const DEFAULT_SESSION_TTL_DAYS = 30;
const FALLBACK_ADMIN_PW = 'AIML@2029';

function getAdminDefaultPassword(env) {
  return (env && env.ADMIN_DEFAULT_PASSWORD) ? String(env.ADMIN_DEFAULT_PASSWORD) : FALLBACK_ADMIN_PW;
}

// ---------------------------------------------------------------------------
// Utility & Web Crypto Helpers
// ---------------------------------------------------------------------------
function bytesToHex(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

function hexToBytes(hex) {
  if (!hex || hex.length % 2 !== 0) return new Uint8Array(0);
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

function randomBase64Url(numBytes) {
  const arr = new Uint8Array(numBytes);
  crypto.getRandomValues(arr);
  let bin = '';
  for (let i = 0; i < arr.length; i++) bin += String.fromCharCode(arr[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function genId(prefix) {
  const arr = new Uint8Array(6);
  crypto.getRandomValues(arr);
  return `${prefix}_${bytesToHex(arr)}`;
}

async function sha256Hex(text) {
  const data = new TextEncoder().encode(String(text));
  const buf = await crypto.subtle.digest('SHA-256', data);
  return bytesToHex(new Uint8Array(buf));
}

async function hashPassword(password) {
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations: PBKDF2_ITERATIONS, hash: 'SHA-256' },
    key,
    256
  );
  return `pbkdf2$${PBKDF2_ITERATIONS}$${bytesToHex(salt)}$${bytesToHex(new Uint8Array(bits))}`;
}

async function verifyPassword(password, storedHash) {
  if (!password || typeof password !== 'string' || !storedHash || typeof storedHash !== 'string') return false;
  const parts = storedHash.split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2') return false;
  const iterations = Number(parts[1]);
  const salt = hexToBytes(parts[2]);
  const expected = hexToBytes(parts[3]);
  if (!Number.isInteger(iterations) || iterations < 1000 || salt.length === 0 || expected.length === 0) return false;
  try {
    const enc = new TextEncoder();
    const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits(
      { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
      key,
      expected.length * 8
    );
    return timingSafeEqual(new Uint8Array(bits), expected);
  } catch {
    return false;
  }
}

function normalizeRegNo(raw) {
  if (typeof raw !== 'string') return '';
  return raw.trim().toUpperCase().replace(/\s+/g, '');
}

function matchesDefaultId(user, rawPassword) {
  const normPw = normalizeRegNo(rawPassword);
  if (!normPw) return false;
  if (normPw === user.reg_no) return true;
  if (Array.isArray(user.aliases) && user.aliases.some((a) => normalizeRegNo(a) === normPw)) return true;
  return false;
}

function validateNewPassword(newPassword, user, env) {
  if (typeof newPassword !== 'string') return 'Please enter a new password.';
  if (newPassword.length < 6) return 'New password must be at least 6 characters long.';
  if (newPassword.length > 128) return 'New password must be 128 characters or fewer.';
  if (matchesDefaultId(user, newPassword)) {
    return 'Your new password must be different from your Register Number / Admin ID.';
  }
  if (user.role === 'admin' && newPassword === getAdminDefaultPassword(env)) {
    return 'Please choose a new password different from the default admin password.';
  }
  return null;
}

function csvCell(value) {
  let str = value == null ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(str)) str = `'${str}`;
  return `"${str.replace(/"/g, '""')}"`;
}

// ---------------------------------------------------------------------------
// HTTP & Cookie Helpers
// ---------------------------------------------------------------------------
function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'no-referrer',
      ...extraHeaders
    }
  });
}

function parseCookies(request) {
  const header = request.headers.get('Cookie') || '';
  const out = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) out[k] = decodeURIComponent(v);
  }
  return out;
}

function isHttps(request) {
  try {
    return new URL(request.url).protocol === 'https:';
  } catch {
    return true;
  }
}

function buildSessionCookie(request, token, maxAgeSec) {
  const parts = [
    `${COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSec}`
  ];
  if (isHttps(request)) parts.push('Secure');
  return parts.join('; ');
}

function getSessionTtlMs(env) {
  const days = Number(env.SESSION_TTL_DAYS) || DEFAULT_SESSION_TTL_DAYS;
  return days * 24 * 60 * 60 * 1000;
}

async function readJson(request) {
  try {
    const text = await request.text();
    if (!text) return {};
    return JSON.parse(text);
  } catch {
    throw Object.assign(new Error('Invalid JSON request body.'), { status: 400 });
  }
}

// ---------------------------------------------------------------------------
// Supabase REST Client (uses service_role key strictly server-side)
// ---------------------------------------------------------------------------
function getSupabaseConfig(env) {
  const url = (env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const key = (env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_SECRET_KEY || '').trim();
  if (!url || !key) {
    throw Object.assign(
      new Error('Server is missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY environment variables.'),
      { status: 500 }
    );
  }
  return { url, key };
}

async function sb(env, path, opts = {}) {
  const { url, key } = getSupabaseConfig(env);
  const headers = {
    apikey: key,
    'User-Agent': 'ClassPoll-Worker/1.0',
    // New sb_secret_* keys are NOT JWTs — only pass Authorization: Bearer for legacy JWT service_role keys
    ...(key.startsWith('sb_secret_') ? {} : { Authorization: `Bearer ${key}` }),
    ...(opts.headers || {})
  };
  let body;
  if (opts.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(opts.body);
  }
  const res = await fetch(`${url}/rest/v1/${path}`, {
    method: opts.method || 'GET',
    headers,
    body
  });
  if (res.status === 204) return null;
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (!res.ok) {
    const msg = data && typeof data === 'object' ? (data.message || data.error || data.hint) : null;
    console.error('[Supabase error]', res.status, path, msg || text);
    const err = new Error('Database error. Please try again.');
    err.status = res.status >= 500 ? 502 : res.status;
    err.pgCode = data && typeof data === 'object' ? data.code : null;
    throw err;
  }
  return data;
}

// ---------------------------------------------------------------------------
// Domain Helpers
// ---------------------------------------------------------------------------
function slugCode(name, section) {
  const raw = `${name}${section ? '-' + section : ''}`.toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/^-|-$/g, '');
  return raw.slice(0, 32) || `CLS-${Date.now().toString(36).toUpperCase()}`;
}

function sanitizeUserSelf(u, classroom = null) {
  return {
    id: u.id,
    classroomId: u.classroom_id,
    classroomName: classroom ? classroom.name : 'AIML 2025-2029',
    classroomSection: classroom ? (classroom.section || '') : 'BAM',
    regNo: u.reg_no,
    aliases: u.aliases || [],
    name: u.name,
    role: u.role,
    isSuperAdmin: Boolean(u.is_super_admin),
    inRoster: u.in_roster !== false,
    mustChangePassword: Boolean(u.must_change_password || !u.password_hash),
    hasCustomPassword: Boolean(u.password_hash && !u.must_change_password),
    createdAt: u.created_at
  };
}

function sanitizeUserAdmin(u) {
  return {
    id: u.id,
    classroomId: u.classroom_id,
    regNo: u.reg_no,
    aliases: u.aliases || [],
    name: u.name,
    role: u.role,
    isSuperAdmin: Boolean(u.is_super_admin),
    inRoster: u.in_roster !== false,
    active: Boolean(u.active),
    mustChangePassword: Boolean(u.must_change_password || !u.password_hash),
    hasCustomPassword: Boolean(u.password_hash && !u.must_change_password),
    createdAt: u.created_at
  };
}

async function getClassroomById(env, classroomId) {
  if (!classroomId) return null;
  const rows = await sb(env, `classrooms?id=eq.${encodeURIComponent(classroomId)}&limit=1`);
  return Array.isArray(rows) && rows.length > 0 ? rows[0] : null;
}

function isPollEffectivelyClosed(poll) {
  if (poll.status !== 'open') return true;
  if (poll.deadline) {
    const ms = Date.parse(poll.deadline);
    if (!Number.isNaN(ms) && ms <= Date.now()) return true;
  }
  return false;
}

async function findUserByLoginId(env, rawId) {
  const norm = normalizeRegNo(rawId);
  if (!norm) return null;
  const exact = await sb(env, `class_users?reg_no=eq.${encodeURIComponent(norm)}&limit=1`);
  if (Array.isArray(exact) && exact.length > 0) return exact[0];
  // Check aliases array (e.g. BAM057 -> 927625BAM057)
  const aliasFilter = encodeURIComponent(`{${norm}}`);
  const byAlias = await sb(env, `class_users?aliases=cs.${aliasFilter}&limit=1`);
  if (Array.isArray(byAlias) && byAlias.length > 0) return byAlias[0];
  return null;
}

async function getSession(env, request) {
  const cookies = parseCookies(request);
  const token = cookies[COOKIE_NAME];
  if (!token) return null;
  const tokenHash = await sha256Hex(token);
  const rows = await sb(env, `sessions?token_hash=eq.${encodeURIComponent(tokenHash)}&limit=1`);
  if (!Array.isArray(rows) || rows.length === 0) return null;
  const session = rows[0];
  if (Date.parse(session.expires_at) <= Date.now()) {
    await sb(env, `sessions?token_hash=eq.${encodeURIComponent(tokenHash)}`, { method: 'DELETE' });
    return null;
  }
  const users = await sb(env, `class_users?id=eq.${encodeURIComponent(session.user_id)}&limit=1`);
  if (!Array.isArray(users) || users.length === 0 || !users[0].active) {
    await sb(env, `sessions?token_hash=eq.${encodeURIComponent(tokenHash)}`, { method: 'DELETE' });
    return null;
  }
  // Strict 30-day session expiry (no sliding renewal) — users must sign in again after 30 days
  return { tokenHash, session, user: users[0] };
}

async function createSessionCookie(env, request, userId) {
  const token = randomBase64Url(32);
  const tokenHash = await sha256Hex(token);
  const ttlMs = getSessionTtlMs(env);
  const expiresAt = new Date(Date.now() + ttlMs).toISOString();
  await sb(env, 'sessions', {
    method: 'POST',
    body: { token_hash: tokenHash, user_id: userId, expires_at: expiresAt }
  });
  return buildSessionCookie(request, token, Math.floor(ttlMs / 1000));
}

async function revokeUserSessions(env, userId, exceptHash = null) {
  let query = `sessions?user_id=eq.${encodeURIComponent(userId)}`;
  if (exceptHash) query += `&token_hash=neq.${encodeURIComponent(exceptHash)}`;
  await sb(env, query, { method: 'DELETE' });
}

async function loadAllPollsForUser(env, user) {
  const cls = encodeURIComponent(user.classroom_id);
  const [polls, options, responses, roster] = await Promise.all([
    sb(env, `polls?select=*&classroom_id=eq.${cls}&order=created_at.desc`),
    sb(env, 'poll_options?select=*&order=sort_order.asc'),
    sb(env, 'poll_responses?select=*'),
    sb(env, `class_users?select=id,reg_no,name&classroom_id=eq.${cls}&active=eq.true&in_roster=eq.true`)
  ]);

  const rosterIds = new Set((roster || []).map((s) => s.id));
  const optsByPoll = new Map();
  for (const o of options || []) {
    if (!optsByPoll.has(o.poll_id)) optsByPoll.set(o.poll_id, []);
    optsByPoll.get(o.poll_id).push(o);
  }
  const respByPoll = new Map();
  for (const r of responses || []) {
    if (!respByPoll.has(r.poll_id)) respByPoll.set(r.poll_id, []);
    respByPoll.get(r.poll_id).push(r);
  }

  const isAdmin = user.role === 'admin';
  const serialized = (polls || []).map((poll) => {
    const pOpts = optsByPoll.get(poll.id) || [];
    const pResps = respByPoll.get(poll.id) || [];
    const myResp = pResps.find((r) => r.user_id === user.id) || null;
    const mySet = new Set(myResp ? myResp.option_ids || [] : []);
    const counts = {};
    const polledIds = new Set();

    for (const r of pResps) {
      if (!rosterIds.has(r.user_id)) continue;
      polledIds.add(r.user_id);
      for (const oid of r.option_ids || []) {
        counts[oid] = (counts[oid] || 0) + 1;
      }
    }

    const closed = isPollEffectivelyClosed(poll);
    const totalStudents = rosterIds.size;
    return {
      id: poll.id,
      title: poll.title,
      description: poll.description || '',
      allowMultiple: Boolean(poll.allow_multiple),
      status: poll.status,
      isClosed: closed,
      deadlinePassed: Boolean(poll.deadline && Date.parse(poll.deadline) <= Date.now()),
      deadline: poll.deadline || null,
      options: pOpts.map((o) => {
        const c = counts[o.id] || 0;
        const hasLimit = typeof o.option_limit === 'number' && o.option_limit > 0;
        const obj = {
          id: o.id,
          label: o.label,
          limit: hasLimit ? o.option_limit : null,
          isFull: hasLimit && c >= o.option_limit && !mySet.has(o.id)
        };
        if (hasLimit) obj.spotsLeft = Math.max(0, o.option_limit - c);
        if (isAdmin) obj.count = c;
        return obj;
      }),
      myResponse: myResp
        ? {
            optionIds: myResp.option_ids || [],
            submittedAt: myResp.submitted_at,
            updatedAt: myResp.updated_at
          }
        : null,
      summary: {
        totalStudents,
        polledCount: polledIds.size,
        unpolledCount: Math.max(0, totalStudents - polledIds.size),
        respondedCount: polledIds.size,
        missingCount: Math.max(0, totalStudents - polledIds.size)
      },
      createdAt: poll.created_at,
      updatedAt: poll.updated_at
    };
  });

  serialized.sort((a, b) => {
    const ac = a.isClosed ? 1 : 0;
    const bc = b.isClosed ? 1 : 0;
    if (ac !== bc) return ac - bc;
    if (!ac && a.deadline && b.deadline) return Date.parse(a.deadline) - Date.parse(b.deadline);
    return Date.parse(b.createdAt) - Date.parse(a.createdAt);
  });

  return serialized;
}

async function buildSinglePollForUser(env, pollId, user) {
  const all = await loadAllPollsForUser(env, user);
  return all.find((p) => p.id === pollId) || null;
}

async function buildPollParticipants(env, pollId, classroomId, includeChoices) {
  const cls = encodeURIComponent(classroomId);
  const [polls, options, responses, students] = await Promise.all([
    sb(env, `polls?id=eq.${encodeURIComponent(pollId)}&classroom_id=eq.${cls}&limit=1`),
    sb(env, `poll_options?poll_id=eq.${encodeURIComponent(pollId)}&order=sort_order.asc`),
    sb(env, `poll_responses?poll_id=eq.${encodeURIComponent(pollId)}`),
    sb(env, `class_users?select=id,reg_no,name&classroom_id=eq.${cls}&active=eq.true&in_roster=eq.true&order=reg_no.asc`)
  ]);

  if (!Array.isArray(polls) || polls.length === 0) return null;
  const poll = polls[0];
  const optMap = new Map((options || []).map((o) => [o.id, o]));
  const respByUser = new Map();
  const studentSet = new Set((students || []).map((s) => s.id));
  const counts = {};

  for (const r of responses || []) {
    if (!studentSet.has(r.user_id)) continue;
    respByUser.set(r.user_id, r);
    for (const oid of r.option_ids || []) {
      counts[oid] = (counts[oid] || 0) + 1;
    }
  }

  const polled = [];
  const unpolled = [];
  for (const s of students || []) {
    const r = respByUser.get(s.id);
    if (r) {
      const entry = {
        userId: s.id,
        regNo: s.reg_no,
        name: s.name,
        submittedAt: r.submitted_at,
        updatedAt: r.updated_at
      };
      if (includeChoices) {
        entry.optionIds = r.option_ids || [];
        entry.optionLabels = (r.option_ids || []).map((id) => optMap.get(id)?.label || 'Removed option');
      }
      polled.push(entry);
    } else {
      unpolled.push({ userId: s.id, regNo: s.reg_no, name: s.name });
    }
  }

  const out = {
    poll: {
      id: poll.id,
      title: poll.title,
      description: poll.description || '',
      allowMultiple: Boolean(poll.allow_multiple),
      status: poll.status,
      isClosed: isPollEffectivelyClosed(poll),
      deadline: poll.deadline || null,
      createdAt: poll.created_at,
      updatedAt: poll.updated_at
    },
    totals: {
      totalStudents: (students || []).length,
      polledCount: polled.length,
      unpolledCount: unpolled.length,
      responseRate: (students || []).length > 0 ? Math.round((polled.length / students.length) * 100) : 0
    },
    includeChoices,
    polled,
    unpolled
  };

  if (includeChoices) {
    out.options = (options || []).map((o) => {
      const count = counts[o.id] || 0;
      const limit = typeof o.option_limit === 'number' && o.option_limit > 0 ? o.option_limit : null;
      return {
        id: o.id,
        label: o.label,
        limit,
        count,
        percentOfPolled: polled.length > 0 ? Math.round((count / polled.length) * 100) : 0,
        isFull: limit !== null && count >= limit
      };
    });
  }

  return out;
}

function validatePollPayload(body, existingOptionIds = new Set()) {
  const title = typeof body.title === 'string' ? body.title.trim() : '';
  if (title.length < 3 || title.length > 140) return { error: 'Title must be between 3 and 140 characters.' };
  const description = typeof body.description === 'string' ? body.description.trim() : '';
  if (description.length > 1000) return { error: 'Description must be 1,000 characters or fewer.' };
  const allowMultiple = Boolean(body.allowMultiple);

  let deadline = null;
  if (body.deadline !== undefined && body.deadline !== null && String(body.deadline).trim() !== '') {
    const parsed = Date.parse(String(body.deadline));
    if (Number.isNaN(parsed)) return { error: 'Please enter a valid deadline date and time.' };
    deadline = new Date(parsed).toISOString();
  }

  if (!Array.isArray(body.options) || body.options.length < 2) return { error: 'Please include at least 2 response options.' };
  if (body.options.length > 25) return { error: 'You can add up to 25 response options per poll.' };

  const seen = new Set();
  const options = [];
  for (let i = 0; i < body.options.length; i++) {
    const rawOpt = body.options[i];
    const label = typeof rawOpt === 'string' ? rawOpt.trim() : typeof rawOpt?.label === 'string' ? rawOpt.label.trim() : '';
    if (!label) return { error: 'Every response option needs a label.' };
    if (label.length > 160) return { error: `Option "${label.slice(0, 24)}..." is too long.` };
    const lower = label.toLowerCase();
    if (seen.has(lower)) return { error: `Duplicate option "${label}". Please make each option unique.` };
    seen.add(lower);

    let limit = null;
    const rawLimit = rawOpt && typeof rawOpt === 'object' ? rawOpt.limit : null;
    if (rawLimit !== null && rawLimit !== undefined && String(rawLimit).trim() !== '') {
      const n = Number(rawLimit);
      if (!Number.isInteger(n) || n < 1 || n > 1000) {
        return { error: `Limit for "${label}" must be a whole number between 1 and 1,000.` };
      }
      limit = n;
    }

    const optId = rawOpt && typeof rawOpt === 'object' && typeof rawOpt.id === 'string' && existingOptionIds.has(rawOpt.id)
      ? rawOpt.id
      : genId('opt');

    options.push({ id: optId, label, option_limit: limit, sort_order: i });
  }

  return { value: { title, description, allow_multiple: allowMultiple, deadline, options } };
}

// ---------------------------------------------------------------------------
// Main Cloudflare Pages Function Handler
// ---------------------------------------------------------------------------
export async function onRequest(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const pathname = url.pathname;
  const method = request.method.toUpperCase();

  try {
    // Public health check
    if (method === 'GET' && pathname === '/api/health') {
      const hasConfig = Boolean(env.SUPABASE_URL && (env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_SECRET_KEY));
      if (!hasConfig) {
        return json({ ok: false, mode: 'cloudflare', error: 'SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is not set in Cloudflare Variables and Secrets.' }, 503);
      }
      try {
        const roster = await sb(env, 'class_users?select=id&active=eq.true&in_roster=eq.true');
        return json({
          ok: true,
          mode: 'cloudflare-supabase',
          className: 'AIML 2025-2029',
          totalStudents: Array.isArray(roster) ? roster.length : 0
        });
      } catch (err) {
        if (err && err.pgCode === 'PGRST205') {
          return json({ ok: false, mode: 'cloudflare', error: 'Database tables not created yet. Run supabase/schema.sql in Supabase SQL Editor.' }, 503);
        }
        if (err && err.pgCode === '42501') {
          return json({ ok: false, mode: 'cloudflare', error: 'Database permission denied for service_role. Run the GRANT statements in Supabase SQL Editor.' }, 503);
        }
        return json({ ok: false, mode: 'cloudflare', error: 'Supabase connection failed. Check SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.' }, 502);
      }
    }

    // Public endpoint: request a new classroom (pending SURYA V M / BAM057 approval)
    if (method === 'POST' && pathname === '/api/classrooms/request') {
      const body = await readJson(request);
      const name = typeof body.name === 'string' ? body.name.trim() : '';
      const section = typeof body.section === 'string' ? body.section.trim() : '';
      const adminName = typeof body.adminName === 'string' ? body.adminName.trim().toUpperCase() : '';
      const adminRegNo = normalizeRegNo(body.adminRegNo || '');
      const password = typeof body.password === 'string' ? body.password : '';

      if (name.length < 3 || name.length > 80) return json({ error: 'Classroom name must be 3–80 characters.' }, 400);
      if (section.length > 24) return json({ error: 'Section must be 24 characters or fewer.' }, 400);
      if (adminName.length < 2 || adminName.length > 80) return json({ error: 'Your name must be 2–80 characters.' }, 400);
      if (adminRegNo.length < 3 || adminRegNo.length > 40) return json({ error: 'Admin Login ID must be 3–40 characters.' }, 400);
      if (password.length < 6 || password.length > 128) return json({ error: 'Password must be at least 6 characters.' }, 400);
      if (await findUserByLoginId(env, adminRegNo)) {
        return json({ error: `Login ID "${adminRegNo}" is already registered. Please choose another ID.` }, 409);
      }

      const classroomId = genId('cls');
      let code = slugCode(name, section);
      const existingCode = await sb(env, `classrooms?code=eq.${encodeURIComponent(code)}&limit=1`);
      if (Array.isArray(existingCode) && existingCode.length > 0) {
        code = `${code.slice(0, 26)}-${classroomId.slice(-4).toUpperCase()}`;
      }

      const passwordHash = await hashPassword(password);
      await sb(env, 'classrooms', {
        method: 'POST',
        body: {
          id: classroomId,
          name,
          section,
          code,
          status: 'pending',
          requested_by_name: adminName,
          requested_by_reg_no: adminRegNo
        }
      });

      await sb(env, 'class_users', {
        method: 'POST',
        body: {
          id: genId('usr'),
          classroom_id: classroomId,
          reg_no: adminRegNo,
          aliases: [],
          name: adminName,
          role: 'admin',
          is_super_admin: false,
          in_roster: false,
          active: false, // Activated automatically once SURYA V M approves!
          password_hash: passwordHash,
          must_change_password: false
        }
      });

      return json({
        ok: true,
        message: `Classroom "${name}" requested! Once SURYA V M (BAM057) approves it, you can sign in with "${adminRegNo}".`
      }, 201);
    }

    // Login
    if (method === 'POST' && pathname === '/api/auth/login') {
      const body = await readJson(request);
      const regNo = normalizeRegNo(body.regNo || body.username || '');
      const password = typeof body.password === 'string' ? body.password : '';
      if (!regNo) return json({ error: 'Please enter your Register Number (or Admin ID).' }, 400);
      if (!password) return json({ error: 'Please enter your password.' }, 400);

      const user = await findUserByLoginId(env, regNo);
      if (!user) {
        return json({ error: 'Register Number or password is incorrect.' }, 401);
      }

      const classroom = await getClassroomById(env, user.classroom_id);
      if (classroom && classroom.status === 'pending') {
        return json({ error: `Classroom "${classroom.name}" is waiting for approval from SURYA V M (BAM057).` }, 403);
      }
      if (classroom && classroom.status === 'rejected') {
        return json({ error: `Classroom request "${classroom.name}" was not approved.` }, 403);
      }
      if (!user.active) {
        return json({ error: 'This account is inactive. Please contact your classroom admin.' }, 403);
      }

      let ok = false;
      const needsInitialChange = Boolean(user.must_change_password || !user.password_hash);
      if (user.password_hash && !user.must_change_password) {
        ok = await verifyPassword(password, user.password_hash);
      } else if (user.role === 'admin') {
        const defPw = getAdminDefaultPassword(env);
        const a = new TextEncoder().encode(password);
        const b = new TextEncoder().encode(defPw);
        ok = a.length === b.length && timingSafeEqual(a, b);
      } else {
        ok = matchesDefaultId(user, password);
      }

      if (!ok) {
        return json({
          error: user.password_hash && !user.must_change_password
            ? 'Register Number or password is incorrect.'
            : user.role === 'admin'
              ? 'Invalid admin password.'
              : 'Invalid password. For your first login, use your Register Number as both ID and password.'
        }, 401);
      }

      const cookie = await createSessionCookie(env, request, user.id);
      const safe = sanitizeUserSelf(user, classroom);
      safe.mustChangePassword = needsInitialChange;
      return json({ user: safe }, 200, { 'Set-Cookie': cookie });
    }

    // Logout
    if (method === 'POST' && pathname === '/api/auth/logout') {
      const cookies = parseCookies(request);
      const token = cookies[COOKIE_NAME];
      if (token) {
        try {
          const tokenHash = await sha256Hex(token);
          await sb(env, `sessions?token_hash=eq.${encodeURIComponent(tokenHash)}`, { method: 'DELETE' });
        } catch { /* ignore */ }
      }
      return json({ ok: true }, 200, { 'Set-Cookie': buildSessionCookie(request, '', 0) });
    }

    // All routes below require authentication
    const auth = await getSession(env, request);
    if (!auth) return json({ error: 'Please sign in to continue.' }, 401);
    const { user, tokenHash } = auth;
    const mustChange = Boolean(user.must_change_password || !user.password_hash);

    const userClassroom = await getClassroomById(env, user.classroom_id);

    if (method === 'GET' && pathname === '/api/auth/me') {
      return json({
        user: sanitizeUserSelf(user, userClassroom),
        sessionExpiresAt: auth.session.expires_at
      });
    }

    // Mandatory password setup right after new/default login
    if (method === 'POST' && pathname === '/api/auth/set-initial-password') {
      if (!mustChange) {
        return json({ error: 'Your password is already set. Use Change password in Account.' }, 400);
      }
      const body = await readJson(request);
      const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';
      const errMsg = validateNewPassword(newPassword, user, env);
      if (errMsg) return json({ error: errMsg }, 400);

      const passwordHash = await hashPassword(newPassword);
      const updated = await sb(env, `class_users?id=eq.${encodeURIComponent(user.id)}`, {
        method: 'PATCH',
        headers: { Prefer: 'return=representation' },
        body: {
          password_hash: passwordHash,
          must_change_password: false,
          updated_at: new Date().toISOString()
        }
      });
      await revokeUserSessions(env, user.id, tokenHash);
      const nextUser = Array.isArray(updated) && updated[0]
        ? updated[0]
        : { ...user, password_hash: passwordHash, must_change_password: false };
      return json({ ok: true, user: sanitizeUserSelf(nextUser), message: 'Password updated! Welcome to ClassPoll.' });
    }

    // Server-enforced block until password popup is completed
    if (mustChange) {
      return json(
        { error: 'Please set a new password before continuing.', code: 'PASSWORD_CHANGE_REQUIRED' },
        403
      );
    }

    // Optional later password change (both students and admins)
    if (method === 'POST' && pathname === '/api/auth/change-password') {
      const body = await readJson(request);
      const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
      const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';
      const curOk = await verifyPassword(currentPassword, user.password_hash);
      if (!curOk) return json({ error: 'Your current password is incorrect.' }, 400);
      const errMsg = validateNewPassword(newPassword, user, env);
      if (errMsg) return json({ error: errMsg }, 400);

      const passwordHash = await hashPassword(newPassword);
      const updated = await sb(env, `class_users?id=eq.${encodeURIComponent(user.id)}`, {
        method: 'PATCH',
        headers: { Prefer: 'return=representation' },
        body: {
          password_hash: passwordHash,
          must_change_password: false,
          updated_at: new Date().toISOString()
        }
      });
      await revokeUserSessions(env, user.id, tokenHash);
      const nextUser = Array.isArray(updated) && updated[0] ? updated[0] : { ...user, password_hash: passwordHash, must_change_password: false };
      return json({ ok: true, user: sanitizeUserSelf(nextUser), message: 'Password updated successfully.' });
    }

    // List polls
    if (method === 'GET' && pathname === '/api/polls') {
      const polls = await loadAllPollsForUser(env, user);
      return json({ polls });
    }

    // Separate Polled & Unpolled lists (visible to ALL logged-in users in this classroom!)
    const partMatch = pathname.match(/^\/api\/polls\/([^/]+)\/participants$/);
    if (partMatch && method === 'GET') {
      const pollId = decodeURIComponent(partMatch[1]);
      const data = await buildPollParticipants(env, pollId, user.classroom_id, user.role === 'admin');
      if (!data) return json({ error: 'Poll not found.' }, 404);
      return json(data);
    }

    // Submit / update response via atomic Postgres RPC
    const respMatch = pathname.match(/^\/api\/polls\/([^/]+)\/respond$/);
    if (respMatch && method === 'POST') {
      const pollId = decodeURIComponent(respMatch[1]);
      const body = await readJson(request);
      const rawIds = Array.isArray(body.optionIds) ? body.optionIds : body.optionId ? [body.optionId] : [];
      const rpcRes = await sb(env, 'rpc/submit_poll_response', {
        method: 'POST',
        body: {
          p_poll_id: pollId,
          p_user_id: user.id,
          p_option_ids: rawIds
        }
      });
      if (!rpcRes || !rpcRes.ok) {
        return json({ error: (rpcRes && rpcRes.error) || 'Could not submit response.' }, (rpcRes && rpcRes.status) || 400);
      }
      const poll = await buildSinglePollForUser(env, pollId, user);
      return json({ ok: true, poll, message: rpcRes.message || 'Your response has been recorded!' });
    }

    // Withdraw own response before poll closes
    if (respMatch && method === 'DELETE') {
      const pollId = decodeURIComponent(respMatch[1]);
      const polls = await sb(env, `polls?id=eq.${encodeURIComponent(pollId)}&limit=1`);
      if (!Array.isArray(polls) || polls.length === 0) return json({ error: 'Poll not found.' }, 404);
      if (isPollEffectivelyClosed(polls[0])) return json({ error: 'This poll is closed.' }, 409);
      await sb(env, `poll_responses?poll_id=eq.${encodeURIComponent(pollId)}&user_id=eq.${encodeURIComponent(user.id)}`, {
        method: 'DELETE'
      });
      const poll = await buildSinglePollForUser(env, pollId, user);
      return json({ ok: true, poll, message: 'Your response was removed.' });
    }

    // -----------------------------------------------------------------------
    // Super Admin routes (SURYA V M / BAM057 ONLY — approves new classrooms)
    // -----------------------------------------------------------------------
    if (pathname.startsWith('/api/super/')) {
      if (!user.is_super_admin) {
        return json({ error: 'Only SURYA V M (BAM057) can approve or manage classrooms.' }, 403);
      }

      if (method === 'GET' && pathname === '/api/super/classrooms') {
        const [classrooms, allUsers, allPolls] = await Promise.all([
          sb(env, 'classrooms?select=*&order=created_at.desc'),
          sb(env, 'class_users?select=id,classroom_id,in_roster,active'),
          sb(env, 'polls?select=id,classroom_id')
        ]);
        const stuCounts = {};
        const pollCounts = {};
        for (const u of allUsers || []) {
          if (u.in_roster && u.active) stuCounts[u.classroom_id] = (stuCounts[u.classroom_id] || 0) + 1;
        }
        for (const p of allPolls || []) {
          pollCounts[p.classroom_id] = (pollCounts[p.classroom_id] || 0) + 1;
        }
        const statusOrder = { pending: 0, approved: 1, rejected: 2 };
        const list = (classrooms || []).map((c) => ({
          id: c.id,
          name: c.name,
          section: c.section || '',
          code: c.code,
          status: c.status,
          requestedByName: c.requested_by_name,
          requestedByRegNo: c.requested_by_reg_no,
          studentCount: stuCounts[c.id] || 0,
          pollCount: pollCounts[c.id] || 0,
          createdAt: c.created_at,
          approvedAt: c.approved_at
        })).sort((a, b) => (statusOrder[a.status] ?? 9) - (statusOrder[b.status] ?? 9));

        return json({ classrooms: list });
      }

      const decMatch = pathname.match(/^\/api\/super\/classrooms\/([^/]+)\/decision$/);
      if (decMatch && method === 'POST') {
        const classroomId = decodeURIComponent(decMatch[1]);
        const body = await readJson(request);
        const decision = body.decision === 'approved' ? 'approved' : body.decision === 'rejected' ? 'rejected' : null;
        if (!decision) return json({ error: 'Decision must be "approved" or "rejected".' }, 400);
        if (classroomId === 'cls_aiml_2025_2029' && decision === 'rejected') {
          return json({ error: 'Cannot reject the primary AIML 2025-2029 classroom.' }, 409);
        }

        const cls = await getClassroomById(env, classroomId);
        if (!cls) return json({ error: 'Classroom not found.' }, 404);

        await sb(env, `classrooms?id=eq.${encodeURIComponent(classroomId)}`, {
          method: 'PATCH',
          body: {
            status: decision,
            approved_by: user.reg_no,
            approved_at: new Date().toISOString(),
            updated_at: new Date().toISOString()
          }
        });

        // Activate or deactivate the requesting classroom admin account
        if (cls.requested_by_reg_no) {
          await sb(env, `class_users?classroom_id=eq.${encodeURIComponent(classroomId)}&reg_no=eq.${encodeURIComponent(cls.requested_by_reg_no)}`, {
            method: 'PATCH',
            body: { active: decision === 'approved', updated_at: new Date().toISOString() }
          });
        }

        return json({
          ok: true,
          status: decision,
          message: decision === 'approved'
            ? `Classroom "${cls.name}" approved! Its admin can now sign in.`
            : `Classroom "${cls.name}" rejected.`
        });
      }

      return json({ error: 'Super admin endpoint not found.' }, 404);
    }

    // -----------------------------------------------------------------------
    // Admin-only routes (strictly scoped to user.classroom_id)
    // -----------------------------------------------------------------------
    if (pathname.startsWith('/api/admin/')) {
      if (user.role !== 'admin') {
        return json({ error: 'Only classroom admins can perform this action.' }, 403);
      }
      const clsId = user.classroom_id;
      const clsEnc = encodeURIComponent(clsId);

      if (method === 'POST' && pathname === '/api/admin/polls') {
        const body = await readJson(request);
        const val = validatePollPayload(body);
        if (val.error) return json({ error: val.error }, 400);
        const pollId = genId('poll');
        const nowIso = new Date().toISOString();
        await sb(env, 'polls', {
          method: 'POST',
          body: {
            id: pollId,
            classroom_id: clsId,
            title: val.value.title,
            description: val.value.description,
            allow_multiple: val.value.allow_multiple,
            status: 'open',
            deadline: val.value.deadline,
            created_by: user.id,
            created_at: nowIso,
            updated_at: nowIso
          }
        });
        await sb(env, 'poll_options', {
          method: 'POST',
          body: val.value.options.map((o) => ({ ...o, poll_id: pollId }))
        });
        const poll = await buildSinglePollForUser(env, pollId, user);
        return json({ poll }, 201);
      }

      const adminPollMatch = pathname.match(/^\/api\/admin\/polls\/([^/]+)$/);
      if (adminPollMatch && method === 'PUT') {
        const pollId = decodeURIComponent(adminPollMatch[1]);
        const existingPolls = await sb(env, `polls?id=eq.${encodeURIComponent(pollId)}&classroom_id=eq.${clsEnc}&limit=1`);
        if (!Array.isArray(existingPolls) || existingPolls.length === 0) return json({ error: 'Poll not found.' }, 404);
        const existingOpts = await sb(env, `poll_options?poll_id=eq.${encodeURIComponent(pollId)}`);
        const existingOptIds = new Set((existingOpts || []).map((o) => o.id));

        const body = await readJson(request);
        const val = validatePollPayload(body, existingOptIds);
        if (val.error) return json({ error: val.error }, 400);

        await sb(env, `polls?id=eq.${encodeURIComponent(pollId)}`, {
          method: 'PATCH',
          body: {
            title: val.value.title,
            description: val.value.description,
            allow_multiple: val.value.allow_multiple,
            deadline: val.value.deadline,
            updated_at: new Date().toISOString()
          }
        });

        // Upsert kept/new options and delete removed options
        const newOptIds = new Set(val.value.options.map((o) => o.id));
        const removedIds = [...existingOptIds].filter((id) => !newOptIds.has(id));
        await sb(env, 'poll_options', {
          method: 'POST',
          headers: { Prefer: 'resolution=merge-duplicates' },
          body: val.value.options.map((o) => ({ ...o, poll_id: pollId }))
        });
        for (const remId of removedIds) {
          await sb(env, `poll_options?id=eq.${encodeURIComponent(remId)}&poll_id=eq.${encodeURIComponent(pollId)}`, {
            method: 'DELETE'
          });
        }
        // Clean removed option IDs out of existing responses
        if (removedIds.length > 0) {
          const resps = await sb(env, `poll_responses?poll_id=eq.${encodeURIComponent(pollId)}`);
          for (const r of resps || []) {
            const filtered = (r.option_ids || []).filter((id) => newOptIds.has(id));
            if (filtered.length === (r.option_ids || []).length) continue;
            if (filtered.length === 0) {
              await sb(env, `poll_responses?id=eq.${encodeURIComponent(r.id)}`, { method: 'DELETE' });
            } else {
              await sb(env, `poll_responses?id=eq.${encodeURIComponent(r.id)}`, {
                method: 'PATCH',
                body: { option_ids: filtered }
              });
            }
          }
        }

        const poll = await buildSinglePollForUser(env, pollId, user);
        return json({ poll });
      }

      if (adminPollMatch && method === 'DELETE') {
        const pollId = decodeURIComponent(adminPollMatch[1]);
        await sb(env, `polls?id=eq.${encodeURIComponent(pollId)}&classroom_id=eq.${clsEnc}`, { method: 'DELETE' });
        return json({ ok: true });
      }

      const statusMatch = pathname.match(/^\/api\/admin\/polls\/([^/]+)\/status$/);
      if (statusMatch && method === 'POST') {
        const pollId = decodeURIComponent(statusMatch[1]);
        const existingPolls = await sb(env, `polls?id=eq.${encodeURIComponent(pollId)}&classroom_id=eq.${clsEnc}&limit=1`);
        if (!Array.isArray(existingPolls) || existingPolls.length === 0) return json({ error: 'Poll not found.' }, 404);
        const existing = existingPolls[0];
        const body = await readJson(request);
        if (body.status !== 'open' && body.status !== 'closed') return json({ error: 'Invalid status.' }, 400);

        const patch = { status: body.status, updated_at: new Date().toISOString() };
        if (body.status === 'open' && existing.deadline && Date.parse(existing.deadline) <= Date.now()) {
          patch.deadline = null;
        }
        await sb(env, `polls?id=eq.${encodeURIComponent(pollId)}&classroom_id=eq.${clsEnc}`, { method: 'PATCH', body: patch });
        const poll = await buildSinglePollForUser(env, pollId, user);
        return json({ poll });
      }

      const exportMatch = pathname.match(/^\/api\/admin\/polls\/([^/]+)\/export$/);
      if (exportMatch && method === 'GET') {
        const pollId = decodeURIComponent(exportMatch[1]);
        const data = await buildPollParticipants(env, pollId, clsId, true);
        if (!data) return json({ error: 'Poll not found.' }, 404);
        const lines = [['Register Number', 'Name', 'Status', 'Selection', 'Updated At'].map(csvCell).join(',')];
        for (const r of data.polled) {
          lines.push([r.regNo, r.name, 'Polled', r.optionLabels.join('; '), r.updatedAt].map(csvCell).join(','));
        }
        for (const m of data.unpolled) {
          lines.push([m.regNo, m.name, 'Unpolled', '', ''].map(csvCell).join(','));
        }
        const safeName = data.poll.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'poll-results';
        return new Response('\uFEFF' + lines.join('\r\n'), {
          status: 200,
          headers: {
            'Content-Type': 'text/csv; charset=utf-8',
            'Content-Disposition': `attachment; filename="${safeName}.csv"`,
            'Cache-Control': 'no-store'
          }
        });
      }

      // List accounts (scoped to this classroom)
      if (method === 'GET' && pathname === '/api/admin/students') {
        const rows = await sb(env, `class_users?select=*&classroom_id=eq.${clsEnc}&order=in_roster.asc,reg_no.asc`);
        return json({ students: (rows || []).map(sanitizeUserAdmin) });
      }

      // Add single account
      if (method === 'POST' && pathname === '/api/admin/students') {
        const body = await readJson(request);
        const regNo = normalizeRegNo(body.regNo || '');
        const name = typeof body.name === 'string' ? body.name.trim().toUpperCase() : '';
        const role = body.role === 'admin' ? 'admin' : 'student';
        const inRoster = body.inRoster !== undefined ? Boolean(body.inRoster) : role === 'student';
        const customPw = typeof body.password === 'string' && body.password ? body.password : null;

        if (regNo.length < 3 || regNo.length > 40) return json({ error: 'Register Number / ID must be 3–40 characters.' }, 400);
        if (name.length < 2 || name.length > 100) return json({ error: 'Name must be 2–100 characters.' }, 400);
        if (await findUserByLoginId(env, regNo)) return json({ error: `"${regNo}" already exists.` }, 409);

        let passwordHash = null;
        let mustChangePassword = true;
        if (customPw) {
          if (customPw.length < 6) return json({ error: 'Password must be at least 6 characters.' }, 400);
          passwordHash = await hashPassword(customPw);
          mustChangePassword = false;
        }

        const inserted = await sb(env, 'class_users', {
          method: 'POST',
          headers: { Prefer: 'return=representation' },
          body: {
            id: genId('usr'),
            classroom_id: clsId,
            reg_no: regNo,
            aliases: [],
            name,
            role,
            is_super_admin: false,
            in_roster: inRoster,
            active: true,
            password_hash: passwordHash,
            must_change_password: mustChangePassword
          }
        });
        return json({ student: sanitizeUserAdmin(inserted[0]) }, 201);
      }

      // Bulk import
      if (method === 'POST' && pathname === '/api/admin/students/bulk') {
        const body = await readJson(request);
        const lines = String(body.text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
        if (lines.length === 0) return json({ error: 'Paste at least one line: RegisterNumber, Name' }, 400);
        if (lines.length > 500) return json({ error: 'You can import up to 500 students at a time.' }, 400);

        const existingRows = await sb(env, 'class_users?select=reg_no,aliases');
        const existingSet = new Set();
        for (const row of existingRows || []) {
          existingSet.add(row.reg_no);
          for (const a of row.aliases || []) existingSet.add(a);
        }

        const toInsert = [];
        let skipped = 0;
        const errors = [];
        lines.forEach((line, idx) => {
          if (idx === 0 && /^register/i.test(line)) return;
          let parts;
          if (/[,;\t]/.test(line)) parts = line.split(/[,;\t]/).map((p) => p.trim().replace(/^["']|["']$/g, ''));
          else {
            const m = line.match(/^(\S+)\s+(.+)$/);
            parts = m ? [m[1], m[2]] : [line];
          }
          if (parts.length < 2 || !parts[1]) {
            errors.push(`Line ${idx + 1}: missing name`);
            return;
          }
          const regNo = normalizeRegNo(parts[0]);
          const name = parts[1].trim().toUpperCase();
          if (regNo.length < 3 || name.length < 2) {
            errors.push(`Line ${idx + 1}: invalid register number or name`);
            return;
          }
          if (existingSet.has(regNo)) {
            skipped += 1;
            return;
          }
          existingSet.add(regNo);
          toInsert.push({
            id: genId('usr'),
            classroom_id: clsId,
            reg_no: regNo,
            aliases: [],
            name: name.slice(0, 100),
            role: 'student',
            is_super_admin: false,
            in_roster: true,
            active: true,
            password_hash: null,
            must_change_password: true
          });
        });

        if (toInsert.length > 0) {
          await sb(env, 'class_users', { method: 'POST', body: toInsert });
        }
        return json({ added: toInsert.length, skipped, errors });
      }

      // Update account (scoped to this classroom)
      const studentMatch = pathname.match(/^\/api\/admin\/students\/([^/]+)$/);
      if (studentMatch && method === 'PUT') {
        const id = decodeURIComponent(studentMatch[1]);
        const rows = await sb(env, `class_users?id=eq.${encodeURIComponent(id)}&classroom_id=eq.${clsEnc}&limit=1`);
        if (!Array.isArray(rows) || rows.length === 0) return json({ error: 'Account not found.' }, 404);
        const target = rows[0];

        const body = await readJson(request);
        const regNo = body.regNo !== undefined ? normalizeRegNo(String(body.regNo)) : target.reg_no;
        const name = body.name !== undefined ? String(body.name).trim().toUpperCase() : target.name;
        const role = body.role !== undefined ? (body.role === 'admin' ? 'admin' : 'student') : target.role;
        const active = body.active !== undefined ? Boolean(body.active) : target.active;
        const inRoster = body.inRoster !== undefined ? Boolean(body.inRoster) : target.in_roster;

        if (regNo.length < 3 || name.length < 2) return json({ error: 'Please enter a valid Register Number and Name.' }, 400);
        const conflict = await sb(env, `class_users?reg_no=eq.${encodeURIComponent(regNo)}&id=neq.${encodeURIComponent(id)}&limit=1`);
        if (Array.isArray(conflict) && conflict.length > 0) return json({ error: `"${regNo}" is already taken.` }, 409);

        if (target.role === 'admin' && target.active && !(role === 'admin' && active)) {
          const otherAdmins = await sb(env, `class_users?role=eq.admin&active=eq.true&classroom_id=eq.${clsEnc}&id=neq.${encodeURIComponent(id)}&select=id`);
          if (!Array.isArray(otherAdmins) || otherAdmins.length === 0) {
            return json({ error: 'Cannot remove admin access from the last active admin.' }, 409);
          }
        }

        const patch = { reg_no: regNo, name, role, active, in_roster: inRoster, updated_at: new Date().toISOString() };
        if (role === 'student' && target.role === 'admin') {
          patch.password_hash = null;
          patch.must_change_password = false;
        } else if (role === 'admin' && body.password && typeof body.password === 'string') {
          if (body.password.length < 6) return json({ error: 'Password must be at least 6 characters.' }, 400);
          patch.password_hash = await hashPassword(body.password);
          patch.must_change_password = false;
          await revokeUserSessions(env, id, id === user.id ? tokenHash : null);
        }
        if (!active) await revokeUserSessions(env, id);

        const updated = await sb(env, `class_users?id=eq.${encodeURIComponent(id)}`, {
          method: 'PATCH',
          headers: { Prefer: 'return=representation' },
          body: patch
        });
        return json({ student: sanitizeUserAdmin(updated[0]) });
      }

      // One-click promote / demote Admin role (scoped to this classroom)
      const roleMatch = pathname.match(/^\/api\/admin\/students\/([^/]+)\/role$/);
      if (roleMatch && method === 'POST') {
        const id = decodeURIComponent(roleMatch[1]);
        const rows = await sb(env, `class_users?id=eq.${encodeURIComponent(id)}&classroom_id=eq.${clsEnc}&limit=1`);
        if (!Array.isArray(rows) || rows.length === 0) return json({ error: 'Account not found.' }, 404);
        const target = rows[0];
        const body = await readJson(request);
        const nextRole = body.role === 'admin' ? 'admin' : 'student';

        if (target.role === 'admin' && nextRole === 'student') {
          if (id === user.id) return json({ error: 'You cannot remove your own admin role while signed in.' }, 409);
          const otherAdmins = await sb(env, `class_users?role=eq.admin&active=eq.true&classroom_id=eq.${clsEnc}&id=neq.${encodeURIComponent(id)}&select=id`);
          if (!Array.isArray(otherAdmins) || otherAdmins.length === 0) {
            return json({ error: 'Cannot remove admin access from the last active admin.' }, 409);
          }
        }

        const updated = await sb(env, `class_users?id=eq.${encodeURIComponent(id)}`, {
          method: 'PATCH',
          headers: { Prefer: 'return=representation' },
          body: {
            role: nextRole,
            password_hash: null,
            must_change_password: true,
            updated_at: new Date().toISOString()
          }
        });
        if (id !== user.id) await revokeUserSessions(env, id);
        return json({
          student: sanitizeUserAdmin(updated[0]),
          message: nextRole === 'admin'
            ? `${target.name} is now an Admin (password: ${getAdminDefaultPassword(env)}, will change password on login).`
            : `${target.name} is now a Student (uses Register Number on next login, then sets a password).`
        });
      }

      // Reset password -> clears password and triggers change-password popup on next login
      const resetMatch = pathname.match(/^\/api\/admin\/students\/([^/]+)\/reset-password$/);
      if (resetMatch && method === 'POST') {
        const id = decodeURIComponent(resetMatch[1]);
        const rows = await sb(env, `class_users?id=eq.${encodeURIComponent(id)}&classroom_id=eq.${clsEnc}&limit=1`);
        if (!Array.isArray(rows) || rows.length === 0) return json({ error: 'Account not found.' }, 404);
        const target = rows[0];
        await sb(env, `class_users?id=eq.${encodeURIComponent(id)}`, {
          method: 'PATCH',
          body: { password_hash: null, must_change_password: true, updated_at: new Date().toISOString() }
        });
        await revokeUserSessions(env, id, id === user.id ? tokenHash : null);
        return json({
          ok: true,
          regNo: target.reg_no,
          message: `Password reset for ${target.reg_no}. They must set a new password on their next sign-in.`
        });
      }

      // Delete account (scoped to this classroom)
      if (studentMatch && method === 'DELETE') {
        const id = decodeURIComponent(studentMatch[1]);
        if (id === user.id) return json({ error: 'You cannot delete your own account while signed in.' }, 409);
        const rows = await sb(env, `class_users?id=eq.${encodeURIComponent(id)}&classroom_id=eq.${clsEnc}&limit=1`);
        if (!Array.isArray(rows) || rows.length === 0) return json({ error: 'Account not found.' }, 404);
        if (rows[0].role === 'admin' && rows[0].active) {
          const otherAdmins = await sb(env, `class_users?role=eq.admin&active=eq.true&classroom_id=eq.${clsEnc}&id=neq.${encodeURIComponent(id)}&select=id`);
          if (!Array.isArray(otherAdmins) || otherAdmins.length === 0) {
            return json({ error: 'Cannot delete the last active admin account.' }, 409);
          }
        }
        await sb(env, `class_users?id=eq.${encodeURIComponent(id)}`, { method: 'DELETE' });
        return json({ ok: true });
      }

      return json({ error: 'Admin endpoint not found.' }, 404);
    }

    return json({ error: 'API endpoint not found.' }, 404);
  } catch (err) {
    const status = err && Number.isInteger(err.status) ? err.status : 500;
    if (status >= 500) console.error('[ClassPoll API error]', err);
    return json({ error: status >= 500 ? 'Something went wrong on the server. Please try again.' : err.message }, status);
  }
}
