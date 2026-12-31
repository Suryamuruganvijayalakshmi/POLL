// LostPoll by Zenithway Solutions — Pure PostgreSQL API Handler
// Zero Supabase dependency! Works with Cloudflare Hyperdrive or DATABASE_URL
// on ANY PostgreSQL 14+ server (pgAdmin / local, Neon, Railway, Render, VPS).
//
// Isolated Multi-Classroom Architecture:
//   Global registry: public.classrooms, public.auth_directory, public.sessions
//   Per-classroom:   <prefix>_students, <prefix>_polls, <prefix>_poll_options, <prefix>_poll_responses

import { query, queryOne, queryAll, withPg, quoteIdent, getConnectionString } from './db.js';

const COOKIE_NAME = 'cp_session';
const PBKDF2_ITERATIONS = 100000;
const DEFAULT_SESSION_TTL_DAYS = 30;
const FALLBACK_ADMIN_PW = 'AIML@2029';
const SAFE_PREFIX_RE = /^[a-z][a-z0-9_]{2,34}$/;

function getAdminDefaultPassword(env) {
  return (env && env.ADMIN_DEFAULT_PASSWORD) ? String(env.ADMIN_DEFAULT_PASSWORD) : FALLBACK_ADMIN_PW;
}

function tableNames(prefix) {
  if (!prefix || !SAFE_PREFIX_RE.test(prefix)) {
    throw Object.assign(new Error('Invalid classroom table identifier.'), { status: 500 });
  }
  return {
    students: quoteIdent(`${prefix}_students`),
    polls: quoteIdent(`${prefix}_polls`),
    options: quoteIdent(`${prefix}_poll_options`),
    responses: quoteIdent(`${prefix}_poll_responses`),
    prefix
  };
}

function makeTablePrefix(name, section) {
  const base = `${name}_${section || ''}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .replace(/_{2,}/g, '_');
  const trimmed = (/^[a-z]/.test(base) ? base : `c_${base}`).slice(0, 26).replace(/_+$/g, '');
  const rand = new Uint8Array(2);
  crypto.getRandomValues(rand);
  return `${trimmed}_${bytesToHex(rand)}`;
}

function makeJoinToken() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const arr = new Uint8Array(8);
  crypto.getRandomValues(arr);
  let out = '';
  for (let i = 0; i < arr.length; i++) out += chars[arr[i] % chars.length];
  return out;
}

// ---------------------------------------------------------------------------
// Utility & Web Crypto Helpers
// ---------------------------------------------------------------------------
function bytesToHex(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i++) out += bytes[i].toString(16).padStart(2, '0');
  return out;
}

function hexToBytes(hex) {
  if (!hex || hex.length % 2 !== 0) return new Uint8Array(0);
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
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

function normalizeToken(raw) {
  if (typeof raw !== 'string') return '';
  return raw.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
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

function slugCode(name, section) {
  const raw = `${name}${section ? '-' + section : ''}`.toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/^-|-$/g, '');
  return raw.slice(0, 32) || `CLS-${Date.now().toString(36).toUpperCase()}`;
}

function csvCell(value) {
  let str = value == null ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(str)) str = `'${str}`;
  return `"${str.replace(/"/g, '""')}"`;
}

function toIso(v) {
  if (!v) return null;
  if (v instanceof Date) return v.toISOString();
  const ms = Date.parse(v);
  return Number.isNaN(ms) ? null : new Date(ms).toISOString();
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
  try { return new URL(request.url).protocol === 'https:'; } catch { return true; }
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
  const days = Number(env && env.SESSION_TTL_DAYS) || DEFAULT_SESSION_TTL_DAYS;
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
// Domain Helpers
// ---------------------------------------------------------------------------
function sanitizeUserSelf(u, classroom) {
  const isAdmin = u.role === 'admin';
  return {
    id: u.id,
    classroomId: classroom.id,
    classroomName: classroom.name,
    classroomSection: classroom.section || '',
    classroomTablePrefix: classroom.table_prefix,
    joinToken: isAdmin ? classroom.join_token : null,
    regNo: u.reg_no,
    aliases: u.aliases || [],
    name: u.name,
    role: u.role,
    isSuperAdmin: Boolean(u.is_super_admin),
    inRoster: u.in_roster !== false,
    mustChangePassword: Boolean(u.must_change_password || !u.password_hash),
    hasCustomPassword: Boolean(u.password_hash && !u.must_change_password),
    createdAt: toIso(u.created_at)
  };
}

function sanitizeUserAdmin(u, classroomId) {
  return {
    id: u.id,
    classroomId,
    regNo: u.reg_no,
    aliases: u.aliases || [],
    name: u.name,
    role: u.role,
    isSuperAdmin: Boolean(u.is_super_admin),
    inRoster: u.in_roster !== false,
    active: Boolean(u.active),
    mustChangePassword: Boolean(u.must_change_password || !u.password_hash),
    hasCustomPassword: Boolean(u.password_hash && !u.must_change_password),
    createdAt: toIso(u.created_at)
  };
}

function isPollEffectivelyClosed(poll) {
  if (poll.status !== 'open') return true;
  if (poll.deadline) {
    const ms = Date.parse(toIso(poll.deadline));
    if (!Number.isNaN(ms) && ms <= Date.now()) return true;
  }
  return false;
}

async function getClassroomById(env, classroomId) {
  return queryOne(env, 'SELECT * FROM public.classrooms WHERE id = $1 LIMIT 1', [classroomId]);
}

async function getClassroomByJoinToken(env, rawToken) {
  const token = normalizeToken(rawToken);
  if (!token) return null;
  return queryOne(env, 'SELECT * FROM public.classrooms WHERE join_token = $1 LIMIT 1', [token]);
}

async function lookupAuthDirectory(env, rawId) {
  const norm = normalizeRegNo(rawId);
  if (!norm) return null;
  return queryOne(env, 'SELECT * FROM public.auth_directory WHERE login_id = $1 LIMIT 1', [norm]);
}

async function getSession(env, request) {
  const cookies = parseCookies(request);
  const token = cookies[COOKIE_NAME];
  if (!token) return null;
  const tokenHash = await sha256Hex(token);

  return withPg(env, async (client) => {
    const sRes = await client.query('SELECT * FROM public.sessions WHERE token_hash = $1 LIMIT 1', [tokenHash]);
    if (sRes.rows.length === 0) return null;
    const session = sRes.rows[0];
    if (Date.parse(toIso(session.expires_at)) <= Date.now()) {
      await client.query('DELETE FROM public.sessions WHERE token_hash = $1', [tokenHash]);
      return null;
    }

    const cRes = await client.query('SELECT * FROM public.classrooms WHERE id = $1 LIMIT 1', [session.classroom_id]);
    const classroom = cRes.rows[0];
    if (!classroom || classroom.status !== 'approved') {
      await client.query('DELETE FROM public.sessions WHERE token_hash = $1', [tokenHash]);
      return null;
    }

    const T = tableNames(classroom.table_prefix);
    const uRes = await client.query(`SELECT * FROM public.${T.students} WHERE id = $1 LIMIT 1`, [session.user_id]);
    const user = uRes.rows[0];
    if (!user || !user.active) {
      await client.query('DELETE FROM public.sessions WHERE token_hash = $1', [tokenHash]);
      return null;
    }
    return { tokenHash, session, classroom, tables: T, user };
  });
}

async function createSessionCookie(env, request, classroomId, userId) {
  const token = randomBase64Url(32);
  const tokenHash = await sha256Hex(token);
  const ttlMs = getSessionTtlMs(env);
  const expiresAt = new Date(Date.now() + ttlMs).toISOString();
  await query(
    env,
    'INSERT INTO public.sessions (token_hash, classroom_id, user_id, expires_at) VALUES ($1, $2, $3, $4)',
    [tokenHash, classroomId, userId, expiresAt]
  );
  return buildSessionCookie(request, token, Math.floor(ttlMs / 1000));
}

async function revokeUserSessions(env, classroomId, userId, exceptHash = null) {
  if (exceptHash) {
    await query(
      env,
      'DELETE FROM public.sessions WHERE classroom_id = $1 AND user_id = $2 AND token_hash <> $3',
      [classroomId, userId, exceptHash]
    );
  } else {
    await query(env, 'DELETE FROM public.sessions WHERE classroom_id = $1 AND user_id = $2', [classroomId, userId]);
  }
}

async function loadAllPollsForUser(env, T, user) {
  return withPg(env, async (client) => {
    const [pollsRes, optsRes, respsRes, rosterRes] = await Promise.all([
      client.query(`SELECT * FROM public.${T.polls} ORDER BY created_at DESC`),
      client.query(`SELECT * FROM public.${T.options} ORDER BY sort_order ASC`),
      client.query(`SELECT * FROM public.${T.responses}`),
      client.query(`SELECT id, reg_no, name FROM public.${T.students} WHERE active = true AND in_roster = true`)
    ]);

    const rosterIds = new Set(rosterRes.rows.map((s) => s.id));
    const optsByPoll = new Map();
    for (const o of optsRes.rows) {
      if (!optsByPoll.has(o.poll_id)) optsByPoll.set(o.poll_id, []);
      optsByPoll.get(o.poll_id).push(o);
    }
    const respByPoll = new Map();
    for (const r of respsRes.rows) {
      if (!respByPoll.has(r.poll_id)) respByPoll.set(r.poll_id, []);
      respByPoll.get(r.poll_id).push(r);
    }

    const isAdmin = user.role === 'admin';
    const serialized = pollsRes.rows.map((poll) => {
      const pOpts = optsByPoll.get(poll.id) || [];
      const pResps = respByPoll.get(poll.id) || [];
      const myResp = pResps.find((r) => r.user_id === user.id) || null;
      const mySet = new Set(myResp ? myResp.option_ids || [] : []);
      const counts = {};
      const polledIds = new Set();

      for (const r of pResps) {
        if (!rosterIds.has(r.user_id)) continue;
        polledIds.add(r.user_id);
        for (const oid of r.option_ids || []) counts[oid] = (counts[oid] || 0) + 1;
      }

      const closed = isPollEffectivelyClosed(poll);
      const totalStudents = rosterIds.size;
      const deadlineIso = toIso(poll.deadline);
      return {
        id: poll.id,
        title: poll.title,
        description: poll.description || '',
        allowMultiple: Boolean(poll.allow_multiple),
        status: poll.status,
        isClosed: closed,
        deadlinePassed: Boolean(deadlineIso && Date.parse(deadlineIso) <= Date.now()),
        deadline: deadlineIso,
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
          ? { optionIds: myResp.option_ids || [], submittedAt: toIso(myResp.submitted_at), updatedAt: toIso(myResp.updated_at) }
          : null,
        summary: {
          totalStudents,
          polledCount: polledIds.size,
          unpolledCount: Math.max(0, totalStudents - polledIds.size),
          respondedCount: polledIds.size,
          missingCount: Math.max(0, totalStudents - polledIds.size)
        },
        createdAt: toIso(poll.created_at),
        updatedAt: toIso(poll.updated_at)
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
  });
}

async function buildSinglePollForUser(env, T, pollId, user) {
  const all = await loadAllPollsForUser(env, T, user);
  return all.find((p) => p.id === pollId) || null;
}

async function buildPollParticipants(env, T, pollId, includeChoices) {
  return withPg(env, async (client) => {
    const [pollsRes, optsRes, respsRes, studentsRes] = await Promise.all([
      client.query(`SELECT * FROM public.${T.polls} WHERE id = $1 LIMIT 1`, [pollId]),
      client.query(`SELECT * FROM public.${T.options} WHERE poll_id = $1 ORDER BY sort_order ASC`, [pollId]),
      client.query(`SELECT * FROM public.${T.responses} WHERE poll_id = $1`, [pollId]),
      client.query(`SELECT id, reg_no, name FROM public.${T.students} WHERE active = true AND in_roster = true ORDER BY reg_no ASC`)
    ]);
    if (pollsRes.rows.length === 0) return null;
    const poll = pollsRes.rows[0];
    const optMap = new Map(optsRes.rows.map((o) => [o.id, o]));
    const respByUser = new Map();
    const studentSet = new Set(studentsRes.rows.map((s) => s.id));
    const counts = {};

    for (const r of respsRes.rows) {
      if (!studentSet.has(r.user_id)) continue;
      respByUser.set(r.user_id, r);
      for (const oid of r.option_ids || []) counts[oid] = (counts[oid] || 0) + 1;
    }

    const polled = [];
    const unpolled = [];
    for (const s of studentsRes.rows) {
      const r = respByUser.get(s.id);
      if (r) {
        const entry = { userId: s.id, regNo: s.reg_no, name: s.name, submittedAt: toIso(r.submitted_at), updatedAt: toIso(r.updated_at) };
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
        deadline: toIso(poll.deadline),
        createdAt: toIso(poll.created_at),
        updatedAt: toIso(poll.updated_at)
      },
      totals: {
        totalStudents: studentsRes.rows.length,
        polledCount: polled.length,
        unpolledCount: unpolled.length,
        responseRate: studentsRes.rows.length > 0 ? Math.round((polled.length / studentsRes.rows.length) * 100) : 0
      },
      includeChoices,
      polled,
      unpolled
    };

    if (includeChoices) {
      out.options = optsRes.rows.map((o) => {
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
  });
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
// Main Request Handler
// ---------------------------------------------------------------------------
export async function onRequest(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const pathname = url.pathname;
  const method = request.method.toUpperCase();

  try {
    // Public health check
    if (method === 'GET' && pathname === '/api/health') {
      if (!getConnectionString(env)) {
        return json({
          ok: false,
          mode: 'postgresql',
          error: 'DATABASE_URL (or Cloudflare Hyperdrive binding) is not set. Configure your PostgreSQL connection in Variables and Secrets.'
        }, 503);
      }
      try {
        const row = await queryOne(env, "SELECT count(*)::int AS count FROM public.classrooms WHERE status = 'approved'");
        return json({
          ok: true,
          mode: 'postgresql-isolated',
          classrooms: row ? row.count : 0
        });
      } catch (err) {
        if (err && err.code === '42P01') {
          return json({ ok: false, mode: 'postgresql', error: 'Database tables not created yet. Run postgres/schema.sql in pgAdmin.' }, 503);
        }
        return json({ ok: false, mode: 'postgresql', error: 'Could not connect to PostgreSQL. Check DATABASE_URL or Hyperdrive.' }, 502);
      }
    }

    // Public: look up classroom info for a student invite/join link
    const joinInfoMatch = pathname.match(/^\/api\/classrooms\/join\/([^/]+)$/);
    if (joinInfoMatch && method === 'GET') {
      const token = decodeURIComponent(joinInfoMatch[1]);
      const cls = await getClassroomByJoinToken(env, token);
      if (!cls || cls.status !== 'approved') {
        return json({ error: 'This classroom invite link is invalid or expired.' }, 404);
      }
      return json({
        classroom: { id: cls.id, name: cls.name, section: cls.section || '', code: cls.code }
      });
    }

    // Public: student self-signup directly into that classroom's own PostgreSQL table
    if (joinInfoMatch && method === 'POST') {
      const token = decodeURIComponent(joinInfoMatch[1]);
      const cls = await getClassroomByJoinToken(env, token);
      if (!cls || cls.status !== 'approved') {
        return json({ error: 'This classroom invite link is invalid or expired.' }, 404);
      }
      const body = await readJson(request);
      const regNo = normalizeRegNo(body.regNo || '');
      const name = typeof body.name === 'string' ? body.name.trim().toUpperCase() : '';
      const password = typeof body.password === 'string' ? body.password : '';

      if (regNo.length < 3 || regNo.length > 40) return json({ error: 'Register Number must be 3–40 characters.' }, 400);
      if (name.length < 2 || name.length > 100) return json({ error: 'Full Name must be 2–100 characters.' }, 400);
      if (password.length < 6 || password.length > 128) return json({ error: 'Password must be at least 6 characters.' }, 400);
      if (normalizeRegNo(password) === regNo) {
        return json({ error: 'Please choose a password different from your Register Number.' }, 400);
      }
      if (await lookupAuthDirectory(env, regNo)) {
        return json({ error: `Register Number "${regNo}" is already registered. Please sign in instead.` }, 409);
      }

      const T = tableNames(cls.table_prefix);
      const userId = genId('usr');
      const passwordHash = await hashPassword(password);

      const inserted = await withPg(env, async (client) => {
        await client.query('BEGIN');
        try {
          const uRes = await client.query(
            `INSERT INTO public.${T.students} (id, reg_no, aliases, name, role, is_super_admin, in_roster, active, password_hash, must_change_password)
             VALUES ($1, $2, '{}', $3, 'student', false, true, true, $4, false)
             RETURNING *`,
            [userId, regNo, name, passwordHash]
          );
          await client.query(
            'INSERT INTO public.auth_directory (login_id, classroom_id, user_id) VALUES ($1, $2, $3)',
            [regNo, cls.id, userId]
          );
          await client.query('COMMIT');
          return uRes.rows[0];
        } catch (e) {
          await client.query('ROLLBACK');
          throw e;
        }
      });

      const cookie = await createSessionCookie(env, request, cls.id, userId);
      return json({
        ok: true,
        user: sanitizeUserSelf(inserted, cls),
        message: `Welcome to ${cls.name}!`
      }, 201, { 'Set-Cookie': cookie });
    }

    // Public: request a new classroom (stored pending; 4 isolated tables created on SURYA V M approval!)
    if (method === 'POST' && pathname === '/api/classrooms/request') {
      const body = await readJson(request);
      const name = typeof body.name === 'string' ? body.name.trim() : '';
      const section = typeof body.section === 'string' ? body.section.trim().toUpperCase() : '';
      const adminName = typeof body.adminName === 'string' ? body.adminName.trim().toUpperCase() : '';
      const adminRegNo = normalizeRegNo(body.adminRegNo || '');
      const password = typeof body.password === 'string' ? body.password : '';

      if (name.length < 3 || name.length > 80) return json({ error: 'Classroom name must be 3–80 characters.' }, 400);
      if (section.length > 24) return json({ error: 'Section must be 24 characters or fewer.' }, 400);
      if (adminName.length < 2 || adminName.length > 80) return json({ error: 'Your name must be 2–80 characters.' }, 400);
      if (adminRegNo.length < 3 || adminRegNo.length > 40) return json({ error: 'Admin Login ID must be 3–40 characters.' }, 400);
      if (password.length < 6 || password.length > 128) return json({ error: 'Password must be at least 6 characters.' }, 400);

      if (await lookupAuthDirectory(env, adminRegNo)) {
        return json({ error: `Login ID "${adminRegNo}" is already registered. Choose another ID.` }, 409);
      }

      const pendingClash = await queryOne(
        env,
        "SELECT id FROM public.classrooms WHERE requested_by_reg_no = $1 AND status = 'pending' LIMIT 1",
        [adminRegNo]
      );
      if (pendingClash) {
        return json({ error: `There is already a pending classroom request with ID "${adminRegNo}".` }, 409);
      }

      const classroomId = genId('cls');
      let code = slugCode(name, section);
      const existingCode = await queryOne(env, 'SELECT id FROM public.classrooms WHERE code = $1 LIMIT 1', [code]);
      if (existingCode) {
        code = `${code.slice(0, 26)}-${classroomId.slice(-4).toUpperCase()}`;
      }

      const tablePrefix = makeTablePrefix(name, section);
      const joinToken = makeJoinToken();
      const pendingHash = await hashPassword(password);

      await query(
        env,
        `INSERT INTO public.classrooms
         (id, name, section, code, join_token, table_prefix, status, requested_by_name, requested_by_reg_no, pending_admin_password_hash)
         VALUES ($1, $2, $3, $4, $5, $6, 'pending', $7, $8, $9)`,
        [classroomId, name, section, code, joinToken, tablePrefix, adminName, adminRegNo, pendingHash]
      );

      return json({
        ok: true,
        message: `Classroom "${name}" requested! Once SURYA V M (BAM057) approves it, its own separate PostgreSQL tables will be created and you can sign in with "${adminRegNo}".`
      }, 201);
    }

    // Login
    if (method === 'POST' && pathname === '/api/auth/login') {
      const body = await readJson(request);
      const regNo = normalizeRegNo(body.regNo || body.username || '');
      const password = typeof body.password === 'string' ? body.password : '';
      if (!regNo) return json({ error: 'Please enter your Register Number (or Admin ID).' }, 400);
      if (!password) return json({ error: 'Please enter your password.' }, 400);

      const dir = await lookupAuthDirectory(env, regNo);
      if (!dir) {
        const pending = await queryOne(env, 'SELECT name, status FROM public.classrooms WHERE requested_by_reg_no = $1 LIMIT 1', [regNo]);
        if (pending) {
          if (pending.status === 'pending') {
            return json({ error: `Classroom "${pending.name}" is waiting for approval from SURYA V M (BAM057).` }, 403);
          }
          if (pending.status === 'rejected') {
            return json({ error: `Classroom request "${pending.name}" was not approved.` }, 403);
          }
        }
        return json({ error: 'Register Number or password is incorrect.' }, 401);
      }

      const classroom = await getClassroomById(env, dir.classroom_id);
      if (!classroom || classroom.status === 'pending') {
        return json({ error: 'This classroom is waiting for approval from SURYA V M (BAM057).' }, 403);
      }
      if (classroom.status === 'rejected') {
        return json({ error: 'This classroom request was not approved.' }, 403);
      }

      const T = tableNames(classroom.table_prefix);
      const user = await queryOne(env, `SELECT * FROM public.${T.students} WHERE id = $1 LIMIT 1`, [dir.user_id]);
      if (!user) return json({ error: 'Register Number or password is incorrect.' }, 401);
      if (!user.active) return json({ error: 'This account is inactive. Contact your classroom admin.' }, 403);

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
              : 'Invalid password. For your first login, use your Register Number.'
        }, 401);
      }

      const cookie = await createSessionCookie(env, request, classroom.id, user.id);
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
          await query(env, 'DELETE FROM public.sessions WHERE token_hash = $1', [tokenHash]);
        } catch { /* ignore */ }
      }
      return json({ ok: true }, 200, { 'Set-Cookie': buildSessionCookie(request, '', 0) });
    }

    // Authenticated routes below
    const auth = await getSession(env, request);
    if (!auth) return json({ error: 'Please sign in to continue.' }, 401);
    const { user, classroom, tables: T, tokenHash } = auth;
    const mustChange = Boolean(user.must_change_password || !user.password_hash);

    if (method === 'GET' && pathname === '/api/auth/me') {
      return json({
        user: sanitizeUserSelf(user, classroom),
        sessionExpiresAt: toIso(auth.session.expires_at)
      });
    }

    if (method === 'POST' && pathname === '/api/auth/set-initial-password') {
      if (!mustChange) return json({ error: 'Password is already set. Use Change password in Account.' }, 400);
      const body = await readJson(request);
      const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';
      const errMsg = validateNewPassword(newPassword, user, env);
      if (errMsg) return json({ error: errMsg }, 400);

      const passwordHash = await hashPassword(newPassword);
      const updated = await queryOne(
        env,
        `UPDATE public.${T.students} SET password_hash = $1, must_change_password = false, updated_at = now() WHERE id = $2 RETURNING *`,
        [passwordHash, user.id]
      );
      await revokeUserSessions(env, classroom.id, user.id, tokenHash);
      return json({ ok: true, user: sanitizeUserSelf(updated, classroom), message: 'Password updated! Welcome to LostPoll.' });
    }

    if (mustChange) {
      return json({ error: 'Please set a new password before continuing.', code: 'PASSWORD_CHANGE_REQUIRED' }, 403);
    }

    if (method === 'POST' && pathname === '/api/auth/change-password') {
      const body = await readJson(request);
      const ok = await verifyPassword(typeof body.currentPassword === 'string' ? body.currentPassword : '', user.password_hash);
      if (!ok) return json({ error: 'Your current password is incorrect.' }, 400);
      const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';
      const errMsg = validateNewPassword(newPassword, user, env);
      if (errMsg) return json({ error: errMsg }, 400);

      const passwordHash = await hashPassword(newPassword);
      const updated = await queryOne(
        env,
        `UPDATE public.${T.students} SET password_hash = $1, must_change_password = false, updated_at = now() WHERE id = $2 RETURNING *`,
        [passwordHash, user.id]
      );
      await revokeUserSessions(env, classroom.id, user.id, tokenHash);
      return json({ ok: true, user: sanitizeUserSelf(updated, classroom), message: 'Password updated successfully.' });
    }

    if (method === 'GET' && pathname === '/api/polls') {
      const polls = await loadAllPollsForUser(env, T, user);
      return json({ polls });
    }

    const partMatch = pathname.match(/^\/api\/polls\/([^/]+)\/participants$/);
    if (partMatch && method === 'GET') {
      const pollId = decodeURIComponent(partMatch[1]);
      const data = await buildPollParticipants(env, T, pollId, user.role === 'admin');
      if (!data) return json({ error: 'Poll not found.' }, 404);
      return json(data);
    }

    const respMatch = pathname.match(/^\/api\/polls\/([^/]+)\/respond$/);
    if (respMatch && method === 'POST') {
      const pollId = decodeURIComponent(respMatch[1]);
      const body = await readJson(request);
      const rawIds = Array.isArray(body.optionIds) ? body.optionIds : body.optionId ? [body.optionId] : [];
      const row = await queryOne(
        env,
        'SELECT public.submit_classroom_poll_response($1, $2, $3, $4::text[]) AS res',
        [classroom.table_prefix, pollId, user.id, rawIds]
      );
      const rpcRes = row && row.res;
      if (!rpcRes || !rpcRes.ok) {
        return json({ error: (rpcRes && rpcRes.error) || 'Could not submit response.' }, (rpcRes && rpcRes.status) || 400);
      }
      const poll = await buildSinglePollForUser(env, T, pollId, user);
      return json({ ok: true, poll, message: rpcRes.message || 'Your response has been recorded!' });
    }

    if (respMatch && method === 'DELETE') {
      const pollId = decodeURIComponent(respMatch[1]);
      const p = await queryOne(env, `SELECT * FROM public.${T.polls} WHERE id = $1 LIMIT 1`, [pollId]);
      if (!p) return json({ error: 'Poll not found.' }, 404);
      if (isPollEffectivelyClosed(p)) return json({ error: 'This poll is closed.' }, 409);
      await query(env, `DELETE FROM public.${T.responses} WHERE poll_id = $1 AND user_id = $2`, [pollId, user.id]);
      const poll = await buildSinglePollForUser(env, T, pollId, user);
      return json({ ok: true, poll, message: 'Your response was removed.' });
    }

    // -----------------------------------------------------------------------
    // Super Admin routes (SURYA V M / BAM057 ONLY)
    // -----------------------------------------------------------------------
    if (pathname.startsWith('/api/super/')) {
      if (!user.is_super_admin) {
        return json({ error: 'Only SURYA V M (BAM057) can approve or manage classrooms.' }, 403);
      }

      if (method === 'GET' && pathname === '/api/super/classrooms') {
        const list = await withPg(env, async (client) => {
          const cRes = await client.query('SELECT * FROM public.classrooms ORDER BY created_at DESC');
          const out = [];
          for (const c of cRes.rows) {
            let studentCount = 0;
            let pollCount = 0;
            if (c.status === 'approved' && SAFE_PREFIX_RE.test(c.table_prefix)) {
              const ct = tableNames(c.table_prefix);
              try {
                const [sRes, pRes] = await Promise.all([
                  client.query(`SELECT count(*)::int AS cnt FROM public.${ct.students} WHERE in_roster = true AND active = true`),
                  client.query(`SELECT count(*)::int AS cnt FROM public.${ct.polls}`)
                ]);
                studentCount = sRes.rows[0].cnt;
                pollCount = pRes.rows[0].cnt;
              } catch { /* ignore if table missing */ }
            }
            out.push({
              id: c.id,
              name: c.name,
              section: c.section || '',
              code: c.code,
              tablePrefix: c.table_prefix,
              joinToken: c.join_token,
              status: c.status,
              requestedByName: c.requested_by_name,
              requestedByRegNo: c.requested_by_reg_no,
              studentCount,
              pollCount,
              createdAt: toIso(c.created_at),
              approvedAt: toIso(c.approved_at)
            });
          }
          const order = { pending: 0, approved: 1, rejected: 2 };
          out.sort((a, b) => (order[a.status] ?? 9) - (order[b.status] ?? 9));
          return out;
        });
        return json({ classrooms: list });
      }

      const decMatch = pathname.match(/^\/api\/super\/classrooms\/([^/]+)\/decision$/);
      if (decMatch && method === 'POST') {
        const classroomId = decodeURIComponent(decMatch[1]);
        const body = await readJson(request);
        const decision = body.decision === 'approved' ? 'approved' : body.decision === 'rejected' ? 'rejected' : null;
        if (!decision) return json({ error: 'Decision must be "approved" or "rejected".' }, 400);
        if (classroomId === 'cls_aiml_2025_2029' && decision === 'rejected') {
          return json({ error: 'Cannot deactivate the primary AIML 2025-2029 classroom.' }, 409);
        }

        const cls = await getClassroomById(env, classroomId);
        if (!cls) return json({ error: 'Classroom not found.' }, 404);

        if (decision === 'approved') {
          const row = await queryOne(env, 'SELECT public.approve_classroom($1, $2) AS res', [classroomId, user.reg_no]);
          const res = row && row.res;
          if (!res || !res.ok) {
            return json({ error: (res && res.error) || 'Could not approve classroom.' }, 500);
          }
          return json({
            ok: true,
            status: 'approved',
            message: `Approved "${cls.name}" with its own separate PostgreSQL tables (${cls.table_prefix}_*).`
          });
        } else {
          await query(env, "UPDATE public.classrooms SET status = 'rejected', updated_at = now() WHERE id = $1", [classroomId]);
          return json({ ok: true, status: 'rejected', message: `Classroom "${cls.name}" deactivated.` });
        }
      }

      return json({ error: 'Super admin endpoint not found.' }, 404);
    }

    // -----------------------------------------------------------------------
    // Admin routes (isolated strictly to THIS classroom's 4 PostgreSQL tables)
    // -----------------------------------------------------------------------
    if (pathname.startsWith('/api/admin/')) {
      if (user.role !== 'admin') {
        return json({ error: 'Only classroom admins can perform this action.' }, 403);
      }

      if (method === 'POST' && pathname === '/api/admin/invite/regenerate') {
        const nextToken = makeJoinToken();
        await query(env, 'UPDATE public.classrooms SET join_token = $1, updated_at = now() WHERE id = $2', [nextToken, classroom.id]);
        return json({ ok: true, joinToken: nextToken, message: 'Invite link regenerated! Previous link is now invalid.' });
      }

      if (method === 'POST' && pathname === '/api/admin/polls') {
        const body = await readJson(request);
        const val = validatePollPayload(body);
        if (val.error) return json({ error: val.error }, 400);
        const pollId = genId('poll');
        await withPg(env, async (client) => {
          await client.query('BEGIN');
          try {
            await client.query(
              `INSERT INTO public.${T.polls} (id, title, description, allow_multiple, status, deadline, created_by)
               VALUES ($1, $2, $3, $4, 'open', $5, $6)`,
              [pollId, val.value.title, val.value.description, val.value.allow_multiple, val.value.deadline, user.id]
            );
            for (const o of val.value.options) {
              await client.query(
                `INSERT INTO public.${T.options} (id, poll_id, label, option_limit, sort_order) VALUES ($1, $2, $3, $4, $5)`,
                [o.id, pollId, o.label, o.option_limit, o.sort_order]
              );
            }
            await client.query('COMMIT');
          } catch (e) {
            await client.query('ROLLBACK');
            throw e;
          }
        });
        const poll = await buildSinglePollForUser(env, T, pollId, user);
        return json({ poll }, 201);
      }

      const adminPollMatch = pathname.match(/^\/api\/admin\/polls\/([^/]+)$/);
      if (adminPollMatch && method === 'PUT') {
        const pollId = decodeURIComponent(adminPollMatch[1]);
        const body = await readJson(request);
        const existingPoll = await queryOne(env, `SELECT * FROM public.${T.polls} WHERE id = $1 LIMIT 1`, [pollId]);
        if (!existingPoll) return json({ error: 'Poll not found.' }, 404);
        const existingOpts = await queryAll(env, `SELECT id FROM public.${T.options} WHERE poll_id = $1`, [pollId]);
        const existingIds = new Set(existingOpts.map((o) => o.id));
        const val = validatePollPayload(body, existingIds);
        if (val.error) return json({ error: val.error }, 400);

        const nextIds = new Set(val.value.options.map((o) => o.id));
        await withPg(env, async (client) => {
          await client.query('BEGIN');
          try {
            await client.query(
              `UPDATE public.${T.polls} SET title = $1, description = $2, allow_multiple = $3, deadline = $4, updated_at = now() WHERE id = $5`,
              [val.value.title, val.value.description, val.value.allow_multiple, val.value.deadline, pollId]
            );
            for (const o of val.value.options) {
              if (existingIds.has(o.id)) {
                await client.query(
                  `UPDATE public.${T.options} SET label = $1, option_limit = $2, sort_order = $3 WHERE id = $4 AND poll_id = $5`,
                  [o.label, o.option_limit, o.sort_order, o.id, pollId]
                );
              } else {
                await client.query(
                  `INSERT INTO public.${T.options} (id, poll_id, label, option_limit, sort_order) VALUES ($1, $2, $3, $4, $5)`,
                  [o.id, pollId, o.label, o.option_limit, o.sort_order]
                );
              }
            }
            for (const oldId of existingIds) {
              if (!nextIds.has(oldId)) {
                await client.query(`DELETE FROM public.${T.options} WHERE id = $1 AND poll_id = $2`, [oldId, pollId]);
              }
            }
            const respsRes = await client.query(`SELECT id, option_ids FROM public.${T.responses} WHERE poll_id = $1`, [pollId]);
            for (const r of respsRes.rows) {
              const filtered = (r.option_ids || []).filter((id) => nextIds.has(id));
              if (filtered.length === 0) {
                await client.query(`DELETE FROM public.${T.responses} WHERE id = $1`, [r.id]);
              } else if (filtered.length !== (r.option_ids || []).length) {
                await client.query(`UPDATE public.${T.responses} SET option_ids = $1::text[] WHERE id = $2`, [filtered, r.id]);
              }
            }
            await client.query('COMMIT');
          } catch (e) {
            await client.query('ROLLBACK');
            throw e;
          }
        });
        const poll = await buildSinglePollForUser(env, T, pollId, user);
        return json({ poll });
      }

      if (adminPollMatch && method === 'DELETE') {
        const pollId = decodeURIComponent(adminPollMatch[1]);
        await query(env, `DELETE FROM public.${T.polls} WHERE id = $1`, [pollId]);
        return json({ ok: true });
      }

      const statusMatch = pathname.match(/^\/api\/admin\/polls\/([^/]+)\/status$/);
      if (statusMatch && method === 'POST') {
        const pollId = decodeURIComponent(statusMatch[1]);
        const existing = await queryOne(env, `SELECT * FROM public.${T.polls} WHERE id = $1 LIMIT 1`, [pollId]);
        if (!existing) return json({ error: 'Poll not found.' }, 404);
        const body = await readJson(request);
        if (body.status !== 'open' && body.status !== 'closed') return json({ error: 'Invalid status.' }, 400);
        const clearDeadline = body.status === 'open' && existing.deadline && Date.parse(toIso(existing.deadline)) <= Date.now();
        await query(
          env,
          clearDeadline
            ? `UPDATE public.${T.polls} SET status = $1, deadline = NULL, updated_at = now() WHERE id = $2`
            : `UPDATE public.${T.polls} SET status = $1, updated_at = now() WHERE id = $2`,
          [body.status, pollId]
        );
        const poll = await buildSinglePollForUser(env, T, pollId, user);
        return json({ poll });
      }

      const exportMatch = pathname.match(/^\/api\/admin\/polls\/([^/]+)\/export$/);
      if (exportMatch && method === 'GET') {
        const pollId = decodeURIComponent(exportMatch[1]);
        const data = await buildPollParticipants(env, T, pollId, true);
        if (!data) return json({ error: 'Poll not found.' }, 404);
        const lines = [['Register Number', 'Name', 'Status', 'Selection', 'Updated At'].map(csvCell).join(',')];
        for (const r of data.polled) lines.push([r.regNo, r.name, 'Polled', r.optionLabels.join('; '), r.updatedAt].map(csvCell).join(','));
        for (const m of data.unpolled) lines.push([m.regNo, m.name, 'Unpolled', '', ''].map(csvCell).join(','));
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

      if (method === 'GET' && pathname === '/api/admin/students') {
        const rows = await queryAll(env, `SELECT * FROM public.${T.students} ORDER BY in_roster ASC, reg_no ASC`);
        return json({ students: rows.map((r) => sanitizeUserAdmin(r, classroom.id)) });
      }

      if (method === 'POST' && pathname === '/api/admin/students') {
        const body = await readJson(request);
        const regNo = normalizeRegNo(body.regNo || '');
        const name = typeof body.name === 'string' ? body.name.trim().toUpperCase() : '';
        const role = body.role === 'admin' ? 'admin' : 'student';
        const inRoster = body.inRoster !== undefined ? Boolean(body.inRoster) : role === 'student';
        const customPw = typeof body.password === 'string' && body.password ? body.password : null;

        if (regNo.length < 3 || regNo.length > 40) return json({ error: 'Register Number / ID must be 3–40 characters.' }, 400);
        if (name.length < 2 || name.length > 100) return json({ error: 'Name must be 2–100 characters.' }, 400);
        if (await lookupAuthDirectory(env, regNo)) return json({ error: `"${regNo}" already exists.` }, 409);

        let passwordHash = null;
        let mustChangePassword = true;
        if (customPw) {
          if (customPw.length < 6) return json({ error: 'Password must be at least 6 characters.' }, 400);
          passwordHash = await hashPassword(customPw);
          mustChangePassword = false;
        }

        const newId = genId('usr');
        const inserted = await withPg(env, async (client) => {
          await client.query('BEGIN');
          try {
            const uRes = await client.query(
              `INSERT INTO public.${T.students} (id, reg_no, aliases, name, role, is_super_admin, in_roster, active, password_hash, must_change_password)
               VALUES ($1, $2, '{}', $3, $4, false, $5, true, $6, $7) RETURNING *`,
              [newId, regNo, name, role, inRoster, passwordHash, mustChangePassword]
            );
            await client.query('INSERT INTO public.auth_directory (login_id, classroom_id, user_id) VALUES ($1, $2, $3)', [regNo, classroom.id, newId]);
            await client.query('COMMIT');
            return uRes.rows[0];
          } catch (e) {
            await client.query('ROLLBACK');
            throw e;
          }
        });
        return json({ student: sanitizeUserAdmin(inserted, classroom.id) }, 201);
      }

      if (method === 'POST' && pathname === '/api/admin/students/bulk') {
        const body = await readJson(request);
        const lines = String(body.text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
        if (lines.length === 0) return json({ error: 'Paste at least one line: RegisterNumber, Name' }, 400);
        if (lines.length > 500) return json({ error: 'You can import up to 500 students at a time.' }, 400);

        const result = await withPg(env, async (client) => {
          const existingRows = await client.query('SELECT login_id FROM public.auth_directory');
          const existingSet = new Set(existingRows.rows.map((r) => r.login_id));
          let added = 0;
          let skipped = 0;
          const errors = [];

          await client.query('BEGIN');
          try {
            for (let idx = 0; idx < lines.length; idx++) {
              const line = lines[idx];
              if (idx === 0 && /^register/i.test(line)) continue;
              let parts;
              if (/[,;\t]/.test(line)) parts = line.split(/[,;\t]/).map((p) => p.trim().replace(/^["']|["']$/g, ''));
              else {
                const m = line.match(/^(\S+)\s+(.+)$/);
                parts = m ? [m[1], m[2]] : [line];
              }
              if (parts.length < 2 || !parts[1]) { errors.push(`Line ${idx + 1}: missing name`); continue; }
              const regNo = normalizeRegNo(parts[0]);
              const name = parts[1].trim().toUpperCase().slice(0, 100);
              if (regNo.length < 3 || name.length < 2) { errors.push(`Line ${idx + 1}: invalid register number or name`); continue; }
              if (existingSet.has(regNo)) { skipped += 1; continue; }
              existingSet.add(regNo);
              const id = genId('usr');
              await client.query(
                `INSERT INTO public.${T.students} (id, reg_no, aliases, name, role, is_super_admin, in_roster, active, password_hash, must_change_password)
                 VALUES ($1, $2, '{}', $3, 'student', false, true, true, NULL, true)`,
                [id, regNo, name]
              );
              await client.query('INSERT INTO public.auth_directory (login_id, classroom_id, user_id) VALUES ($1, $2, $3)', [regNo, classroom.id, id]);
              added += 1;
            }
            await client.query('COMMIT');
            return { added, skipped, errors };
          } catch (e) {
            await client.query('ROLLBACK');
            throw e;
          }
        });
        return json(result);
      }

      const studentMatch = pathname.match(/^\/api\/admin\/students\/([^/]+)$/);
      if (studentMatch && method === 'PUT') {
        const id = decodeURIComponent(studentMatch[1]);
        const target = await queryOne(env, `SELECT * FROM public.${T.students} WHERE id = $1 LIMIT 1`, [id]);
        if (!target) return json({ error: 'Account not found.' }, 404);
        if (target.is_super_admin && !user.is_super_admin) {
          return json({ error: 'Only the Super Admin (SURYA V M / BAM057) can modify the Super Admin account.' }, 403);
        }

        const body = await readJson(request);
        const regNo = body.regNo !== undefined ? normalizeRegNo(String(body.regNo)) : target.reg_no;
        const name = body.name !== undefined ? String(body.name).trim().toUpperCase() : target.name;
        const role = target.is_super_admin ? 'admin' : (body.role !== undefined ? (body.role === 'admin' ? 'admin' : 'student') : target.role);
        const active = target.is_super_admin ? true : (body.active !== undefined ? Boolean(body.active) : target.active);
        const inRoster = body.inRoster !== undefined ? Boolean(body.inRoster) : target.in_roster;

        if (regNo.length < 3 || name.length < 2) return json({ error: 'Please enter a valid Register Number and Name.' }, 400);
        if (regNo !== target.reg_no && await lookupAuthDirectory(env, regNo)) {
          return json({ error: `"${regNo}" is already registered.` }, 409);
        }

        if (target.role === 'admin' && target.active && !(role === 'admin' && active)) {
          const otherAdmins = await queryAll(env, `SELECT id FROM public.${T.students} WHERE role = 'admin' AND active = true AND id <> $1`, [id]);
          if (otherAdmins.length === 0) return json({ error: 'Cannot remove admin access from the last active admin.' }, 409);
        }

        let passwordHash = target.password_hash;
        let mustChangePassword = target.must_change_password;
        if (body.password && typeof body.password === 'string') {
          if (body.password.length < 6) return json({ error: 'Password must be at least 6 characters.' }, 400);
          passwordHash = await hashPassword(body.password);
          mustChangePassword = false;
          await revokeUserSessions(env, classroom.id, id, id === user.id ? tokenHash : null);
        }
        if (!active) await revokeUserSessions(env, classroom.id, id);

        const updated = await withPg(env, async (client) => {
          await client.query('BEGIN');
          try {
            const uRes = await client.query(
              `UPDATE public.${T.students}
               SET reg_no = $1, name = $2, role = $3, active = $4, in_roster = $5, password_hash = $6, must_change_password = $7, updated_at = now()
               WHERE id = $8 RETURNING *`,
              [regNo, name, role, active, inRoster, passwordHash, mustChangePassword, id]
            );
            if (regNo !== target.reg_no) {
              await client.query('DELETE FROM public.auth_directory WHERE login_id = $1', [target.reg_no]);
              await client.query('INSERT INTO public.auth_directory (login_id, classroom_id, user_id) VALUES ($1, $2, $3)', [regNo, classroom.id, id]);
            }
            await client.query('COMMIT');
            return uRes.rows[0];
          } catch (e) {
            await client.query('ROLLBACK');
            throw e;
          }
        });
        return json({ student: sanitizeUserAdmin(updated, classroom.id) });
      }

      const roleMatch = pathname.match(/^\/api\/admin\/students\/([^/]+)\/role$/);
      if (roleMatch && method === 'POST') {
        const id = decodeURIComponent(roleMatch[1]);
        const target = await queryOne(env, `SELECT * FROM public.${T.students} WHERE id = $1 LIMIT 1`, [id]);
        if (!target) return json({ error: 'Account not found.' }, 404);
        if (target.is_super_admin) {
          return json({ error: 'Super Admin access (SURYA V M / BAM057) cannot be removed.' }, 403);
        }
        const body = await readJson(request);
        const nextRole = body.role === 'admin' ? 'admin' : 'student';

        if (target.role === 'admin' && nextRole === 'student') {
          if (id === user.id) return json({ error: 'You cannot remove your own admin role while signed in.' }, 409);
          const otherAdmins = await queryAll(env, `SELECT id FROM public.${T.students} WHERE role = 'admin' AND active = true AND id <> $1`, [id]);
          if (otherAdmins.length === 0) return json({ error: 'Cannot remove admin access from the last active admin.' }, 409);
        }

        const updated = await queryOne(
          env,
          `UPDATE public.${T.students} SET role = $1, password_hash = NULL, must_change_password = true, updated_at = now() WHERE id = $2 RETURNING *`,
          [nextRole, id]
        );
        if (id !== user.id) await revokeUserSessions(env, classroom.id, id);
        return json({
          student: sanitizeUserAdmin(updated, classroom.id),
          message: nextRole === 'admin'
            ? `${target.name} is now an Admin (password: ${getAdminDefaultPassword(env)}, will change password on login).`
            : `${target.name} is now a Student (uses Register Number on next login, then sets a password).`
        });
      }

      const resetMatch = pathname.match(/^\/api\/admin\/students\/([^/]+)\/reset-password$/);
      if (resetMatch && method === 'POST') {
        const id = decodeURIComponent(resetMatch[1]);
        const target = await queryOne(env, `SELECT * FROM public.${T.students} WHERE id = $1 LIMIT 1`, [id]);
        if (!target) return json({ error: 'Account not found.' }, 404);
        if (target.is_super_admin && !user.is_super_admin) {
          return json({ error: 'Only the Super Admin (SURYA V M / BAM057) can reset the Super Admin password.' }, 403);
        }
        await query(env, `UPDATE public.${T.students} SET password_hash = NULL, must_change_password = true, updated_at = now() WHERE id = $1`, [id]);
        await revokeUserSessions(env, classroom.id, id, id === user.id ? tokenHash : null);
        return json({ ok: true, regNo: target.reg_no, message: `Password reset for ${target.reg_no}. They must set a new password on next sign-in.` });
      }

      if (studentMatch && method === 'DELETE') {
        const id = decodeURIComponent(studentMatch[1]);
        if (id === user.id) return json({ error: 'You cannot delete your own account while signed in.' }, 409);
        const target = await queryOne(env, `SELECT * FROM public.${T.students} WHERE id = $1 LIMIT 1`, [id]);
        if (!target) return json({ error: 'Account not found.' }, 404);
        if (target.is_super_admin) {
          return json({ error: 'The Super Admin account (SURYA V M / BAM057) cannot be deleted.' }, 403);
        }
        if (target.role === 'admin' && target.active) {
          const otherAdmins = await queryAll(env, `SELECT id FROM public.${T.students} WHERE role = 'admin' AND active = true AND id <> $1`, [id]);
          if (otherAdmins.length === 0) return json({ error: 'Cannot delete the last active admin account.' }, 409);
        }
        await withPg(env, async (client) => {
          await client.query('BEGIN');
          try {
            await client.query(`DELETE FROM public.${T.students} WHERE id = $1`, [id]);
            await client.query('DELETE FROM public.auth_directory WHERE classroom_id = $1 AND user_id = $2', [classroom.id, id]);
            await client.query('DELETE FROM public.sessions WHERE classroom_id = $1 AND user_id = $2', [classroom.id, id]);
            await client.query('COMMIT');
          } catch (e) {
            await client.query('ROLLBACK');
            throw e;
          }
        });
        return json({ ok: true });
      }

      return json({ error: 'Admin endpoint not found.' }, 404);
    }

    return json({ error: 'API endpoint not found.' }, 404);
  } catch (err) {
    const status = err && Number.isInteger(err.status) ? err.status : 500;
    if (status >= 500) console.error('[LostPoll PG API error]', err);
    return json({ error: status >= 500 ? 'Something went wrong on the server. Please try again.' : err.message }, status);
  }
}
