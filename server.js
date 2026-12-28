'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

// ---------------------------------------------------------------------------
// Load optional .env file (without overriding existing environment variables)
// ---------------------------------------------------------------------------
function loadEnvFile() {
  const envPath = path.join(__dirname, '.env');
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (key && process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}

loadEnvFile();

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------
const PORT = Number(process.env.PORT) || 3000;
const NODE_ENV = process.env.NODE_ENV || 'development';
const IS_PROD = NODE_ENV === 'production';
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, 'data'));
const STORE_PATH = path.join(DATA_DIR, 'store.json');
const PUBLIC_DIR = path.join(__dirname, 'public');
// Session lasts 30 days — after 30 days users must sign in again (or logout anytime)
const SESSION_TTL_MS = (Number(process.env.SESSION_TTL_DAYS) || 30) * 24 * 60 * 60 * 1000;
const TRUST_PROXY = process.env.TRUST_PROXY === 'true' || IS_PROD;

const COOKIE_NAME = 'cp_session';
const MAX_BODY_BYTES = 1024 * 1024; // 1 MB
const STORE_VERSION = 6;
const ADMIN_DEFAULT_PW = process.env.ADMIN_DEFAULT_PASSWORD || 'AIML@2029';

// ---------------------------------------------------------------------------
// Class Roster (2025 BAM — 62 named students + ELANKEERTHANA admin)
// ---------------------------------------------------------------------------
const INITIAL_ROSTER = [
  ['927625BAM001', 'ABINIVESH D'],
  ['927625BAM002', 'ABISHEK M'],
  ['927625BAM003', 'AJEYHARSAN P'],
  ['927625BAM004', 'AKSHAYA LAKSHMI C'],
  ['927625BAM005', 'ANBARASU S'],
  ['927625BAM006', 'ASWANTH M S'],
  ['927625BAM007', 'BALAJI K'],
  ['927625BAM008', 'GOHUL SHIVA K A'],
  ['927625BAM009', 'GOPIKA M'],
  ['927625BAM010', 'GURUNANDHAN G'],
  ['927625BAM011', 'HANISHKUMAR S'],
  ['927625BAM012', 'HARSHA V'],
  ['927625BAM013', 'HARSHAN T V'],
  ['927625BAM014', 'JEYAPRANITHA P'],
  ['927625BAM015', 'KARTHIKAYAN S'],
  ['927625BAM016', 'KAVI SHREE P'],
  ['927625BAM017', 'KRISHNA KUMAR P V'],
  ['927625BAM018', 'LAKSHITHA M R'],
  ['927625BAM019', 'LOHITH M'],
  ['927625BAM020', 'MITHRA V'],
  ['927625BAM022', 'MUTHUKUMARAN C'],
  ['927625BAM023', 'NARESH R'],
  ['927625BAM024', 'NITHISHREE K'],
  ['927625BAM025', 'PAVITHRA S'],
  ['927625BAM026', 'PRADEEPA S'],
  ['927625BAM027', 'PRANAV S'],
  ['927625BAM028', 'PRAVEEN S'],
  ['927625BAM029', 'PRAVIN KUMAR SURESH KUMAR'],
  ['927625BAM030', 'RADHA V'],
  ['927625BAM031', 'RAGAVI S'],
  ['927625BAM032', 'RAMYASRI S'],
  ['927625BAM033', 'RAVIMANI M'],
  ['927625BAM034', 'RITHICK S'],
  ['927625BAM035', 'SABARISH S'],
  ['927625BAM036', 'SADHURYA G'],
  ['927625BAM037', 'SAHANA B'],
  ['927625BAM038', 'SAILESH K'],
  ['927625BAM039', 'SAKTHI SABAREESWARAN P'],
  ['927625BAM040', 'SAKTHIVEL S'],
  ['927625BAM041', 'SAMYUKTHA M'],
  ['927625BAM042', 'SANJAY B'],
  ['927625BAM043', 'SANJU S'],
  ['927625BAM044', 'SANTHOSH RAJ R R'],
  ['927625BAM045', 'SHANTHOSH D'],
  ['927625BAM046', 'SHRI HARINI A'],
  ['927625BAM047', 'SHRIMUKESH'],
  ['927625BAM048', 'SOBIYA E'],
  ['927625BAM049', 'SOPHIYA S'],
  ['927625BAM050', 'SRI NITHIT T'],
  ['927625BAM051', 'SRIRAM S N'],
  ['927625BAM052', 'SUDHARSAN N S'],
  ['927625BAM053', 'SUDHARSUN K'],
  ['927625BAM054', 'SUGANANTH MOHANKUMAR'],
  ['927625BAM056', 'SURYA S'],
  ['927625BAM057', 'SURYA V M'],
  ['927625BAM058', 'THANYA G'],
  ['927625BAM059', 'VASAN T'],
  ['927625BAM060', 'VEDHA VARSHINI T'],
  ['927625BAM061', 'VIKRAM S'],
  ['927625BAM062', 'VISHALINI Y'],
  ['927625BAM063', 'YUVAHARSHINI E'],
  ['927625BAM401', 'SHAHUL HAMEED']
];

// ---------------------------------------------------------------------------
// Crypto & Security Helpers
// ---------------------------------------------------------------------------
function sha256Hex(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(password), salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$${salt}$${derived.toString('hex')}`;
}

function verifyPassword(password, storedHash) {
  if (!storedHash || typeof storedHash !== 'string' || typeof password !== 'string') return false;
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, hex] = parts;
  if (!salt || !hex) return false;
  try {
    const expected = Buffer.from(hex, 'hex');
    const actual = crypto.scryptSync(password, salt, expected.length, { N: 16384, r: 8, p: 1 });
    if (expected.length !== actual.length) return false;
    return crypto.timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}

function generateId(prefix) {
  return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
}

function generateSessionToken() {
  return crypto.randomBytes(32).toString('base64url');
}

function normalizeRegNo(raw) {
  if (typeof raw !== 'string') return '';
  return raw.trim().toUpperCase().replace(/\s+/g, '');
}

function csvCell(value) {
  let str = value == null ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(str)) str = `'${str}`;
  return `"${str.replace(/"/g, '""')}"`;
}

// ---------------------------------------------------------------------------
// Rate Limiter (in-memory sliding window)
// ---------------------------------------------------------------------------
const rateBuckets = new Map();

function checkRateLimit(key, maxCount, windowMs) {
  const now = Date.now();
  const entry = rateBuckets.get(key);
  if (!entry || now > entry.resetAt) {
    rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, retryAfterSec: 0 };
  }
  if (entry.count >= maxCount) {
    return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)) };
  }
  entry.count += 1;
  return { allowed: true, retryAfterSec: 0 };
}

setInterval(() => {
  const now = Date.now();
  for (const [k, v] of rateBuckets.entries()) {
    if (now > v.resetAt) rateBuckets.delete(k);
  }
}, 5 * 60 * 1000).unref();

// ---------------------------------------------------------------------------
// Store Persistence & Roster Seed
// ---------------------------------------------------------------------------
function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function createInitialStore() {
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const day = 24 * 60 * 60 * 1000;

  const users = INITIAL_ROSTER.map(([regNo, name]) => {
    const isSuryaAdmin = regNo === '927625BAM057';
    return {
      id: `usr_${regNo.toLowerCase()}`,
      regNo,
      aliases: isSuryaAdmin ? ['BAM057'] : [],
      name,
      role: isSuryaAdmin ? 'admin' : 'student',
      inRoster: true,
      active: true,
      passwordHash: null,
      mustChangePassword: true,
      hasCustomPassword: false,
      createdAt: nowIso
    };
  });

  // Separate admin account (not counted in student class total)
  users.push({
    id: 'usr_admin_elankeerthana',
    regNo: 'ELANKEERTHANA',
    aliases: [],
    name: 'ELANKEERTHANA',
    role: 'admin',
    inRoster: false,
    active: true,
    passwordHash: null,
    mustChangePassword: true,
    hasCustomPassword: false,
    createdAt: nowIso
  });

  // Start clean: zero polls, zero responses
  const polls = [];

  return {
    meta: {
      version: STORE_VERSION,
      createdAt: nowIso,
      unassignedRegNos: []
    },
    users,
    polls,
    responses: [],
    sessions: {}
  };
}

let store;

function loadStore() {
  ensureDataDir();
  if (fs.existsSync(STORE_PATH)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(STORE_PATH, 'utf8'));
      if (parsed && parsed.meta && parsed.meta.version === STORE_VERSION && Array.isArray(parsed.users)) {
        store = parsed;
        if (!store.sessions) store.sessions = {};
        if (!store.responses) store.responses = [];
        pruneExpiredSessions();
        return;
      }
      // Backup older schema version before replacing with BAM roster v2
      const backupPath = `${STORE_PATH}.v1.bak`;
      if (!fs.existsSync(backupPath)) {
        fs.copyFileSync(STORE_PATH, backupPath);
      }
    } catch (err) {
      console.error('[ClassPoll] Failed to read store.json:', err.message);
      process.exit(1);
    }
  }
  store = createInitialStore();
  saveStore();
}

function saveStore() {
  ensureDataDir();
  const tmpPath = `${STORE_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(store, null, 2), 'utf8');
  fs.renameSync(tmpPath, STORE_PATH);
}

function pruneExpiredSessions() {
  const now = Date.now();
  let changed = false;
  for (const [hash, s] of Object.entries(store.sessions)) {
    if (!s || s.expiresAt <= now) {
      delete store.sessions[hash];
      changed = true;
    }
  }
  if (changed) saveStore();
}

// ---------------------------------------------------------------------------
// HTTP Helpers
// ---------------------------------------------------------------------------
function getClientIp(req) {
  if (TRUST_PROXY) {
    const fwd = req.headers['x-forwarded-for'];
    if (typeof fwd === 'string' && fwd.trim()) return fwd.split(',')[0].trim();
  }
  return req.socket.remoteAddress || 'unknown';
}

function isSecureRequest(req) {
  if (req.socket.encrypted) return true;
  if (TRUST_PROXY) {
    const proto = req.headers['x-forwarded-proto'];
    if (typeof proto === 'string' && proto.split(',')[0].trim() === 'https') return true;
  }
  return false;
}

function parseCookies(req) {
  const header = req.headers.cookie || '';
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

function setSessionCookie(req, res, token) {
  const maxAge = Math.floor(SESSION_TTL_MS / 1000);
  const parts = [
    `${COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAge}`
  ];
  if (IS_PROD || isSecureRequest(req)) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(req, res) {
  const parts = [`${COOKIE_NAME}=`, 'Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=0'];
  if (IS_PROD || isSecureRequest(req)) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

function applySecurityHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'"
  );
}

function sendJson(res, status, data) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(data));
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        req.destroy();
        reject(Object.assign(new Error('Request body is too large.'), { status: 413 }));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(Object.assign(new Error('Invalid JSON request body.'), { status: 400 }));
      }
    });
    req.on('error', () => reject(Object.assign(new Error('Could not read request body.'), { status: 400 })));
  });
}

// ---------------------------------------------------------------------------
// Auth & Domain Helpers
// ---------------------------------------------------------------------------
function findUserByLoginId(rawId) {
  const norm = normalizeRegNo(rawId);
  if (!norm) return null;
  return store.users.find(
    (u) => u.regNo === norm || (Array.isArray(u.aliases) && u.aliases.includes(norm))
  ) || null;
}

function verifyUserPassword(user, rawPassword) {
  if (typeof rawPassword !== 'string' || !rawPassword) return false;
  if (user.passwordHash && !user.mustChangePassword) {
    return verifyPassword(rawPassword, user.passwordHash);
  }
  if (user.role === 'admin') {
    return rawPassword === ADMIN_DEFAULT_PW;
  }
  const normPw = normalizeRegNo(rawPassword);
  return normPw === user.regNo || (Array.isArray(user.aliases) && user.aliases.includes(normPw));
}

function getSession(req) {
  const cookies = parseCookies(req);
  const token = cookies[COOKIE_NAME];
  if (!token) return null;
  const hash = sha256Hex(token);
  const session = store.sessions[hash];
  if (!session) return null;
  if (session.expiresAt <= Date.now()) {
    delete store.sessions[hash];
    saveStore();
    return null;
  }
  const user = store.users.find((u) => u.id === session.userId && u.active);
  if (!user) {
    delete store.sessions[hash];
    saveStore();
    return null;
  }
  // Strict 30-day session expiry (no sliding renewal)
  return { hash, session, user };
}

function createSession(req, res, user) {
  const token = generateSessionToken();
  const hash = sha256Hex(token);
  const now = Date.now();
  store.sessions[hash] = {
    userId: user.id,
    createdAt: now,
    expiresAt: now + SESSION_TTL_MS
  };
  saveStore();
  setSessionCookie(req, res, token);
}

function revokeUserSessions(userId, exceptHash = null) {
  let changed = false;
  for (const [hash, s] of Object.entries(store.sessions)) {
    if (s.userId === userId && hash !== exceptHash) {
      delete store.sessions[hash];
      changed = true;
    }
  }
  if (changed) saveStore();
}

function sanitizeUserSelf(user) {
  return {
    id: user.id,
    regNo: user.regNo,
    aliases: user.aliases || [],
    name: user.name,
    role: user.role,
    inRoster: user.inRoster !== false,
    mustChangePassword: Boolean(user.mustChangePassword || !user.passwordHash),
    hasCustomPassword: Boolean(user.passwordHash && !user.mustChangePassword),
    createdAt: user.createdAt
  };
}

function sanitizeUserAdmin(user) {
  return {
    id: user.id,
    regNo: user.regNo,
    aliases: user.aliases || [],
    name: user.name,
    role: user.role,
    inRoster: user.inRoster !== false,
    active: Boolean(user.active),
    mustChangePassword: Boolean(user.mustChangePassword || !user.passwordHash),
    hasCustomPassword: Boolean(user.passwordHash && !user.mustChangePassword),
    createdAt: user.createdAt
  };
}

function isPollEffectivelyClosed(poll) {
  if (poll.status !== 'open') return true;
  if (poll.deadline) {
    const ms = Date.parse(poll.deadline);
    if (!Number.isNaN(ms) && ms <= Date.now()) return true;
  }
  return false;
}

function rosterStudents() {
  return store.users
    .filter((u) => u.active && u.inRoster !== false)
    .sort((a, b) => a.regNo.localeCompare(b.regNo));
}

function getPollOptionCounts(pollId) {
  const counts = {};
  const studentIds = new Set(rosterStudents().map((s) => s.id));
  for (const r of store.responses) {
    if (r.pollId !== pollId) continue;
    // Count only active roster students toward capacity/option totals
    if (!studentIds.has(r.userId)) continue;
    for (const optId of r.optionIds || []) {
      counts[optId] = (counts[optId] || 0) + 1;
    }
  }
  return counts;
}

function serializePollForUser(poll, user) {
  const isAdmin = user.role === 'admin';
  const myResp = store.responses.find((r) => r.pollId === poll.id && r.userId === user.id) || null;
  const counts = getPollOptionCounts(poll.id);
  const mySelected = new Set(myResp ? myResp.optionIds : []);
  const closed = isPollEffectivelyClosed(poll);
  const deadlinePassed = Boolean(poll.deadline && Date.parse(poll.deadline) <= Date.now());

  const students = rosterStudents();
  const studentIds = new Set(students.map((s) => s.id));
  const polledIds = new Set(
    store.responses.filter((r) => r.pollId === poll.id && studentIds.has(r.userId)).map((r) => r.userId)
  );

  const options = poll.options.map((opt) => {
    const count = counts[opt.id] || 0;
    const hasLimit = typeof opt.limit === 'number' && opt.limit > 0;
    const isFull = hasLimit && count >= opt.limit && !mySelected.has(opt.id);
    const out = {
      id: opt.id,
      label: opt.label,
      limit: hasLimit ? opt.limit : null,
      isFull
    };
    if (hasLimit) out.spotsLeft = Math.max(0, opt.limit - count);
    if (isAdmin) out.count = count;
    return out;
  });

  return {
    id: poll.id,
    title: poll.title,
    description: poll.description || '',
    allowMultiple: Boolean(poll.allowMultiple),
    status: poll.status,
    isClosed: closed,
    deadlinePassed,
    deadline: poll.deadline || null,
    options,
    myResponse: myResp
      ? {
          optionIds: myResp.optionIds,
          submittedAt: myResp.submittedAt,
          updatedAt: myResp.updatedAt
        }
      : null,
    summary: {
      totalStudents: students.length,
      polledCount: polledIds.size,
      unpolledCount: Math.max(0, students.length - polledIds.size),
      respondedCount: polledIds.size,
      missingCount: Math.max(0, students.length - polledIds.size)
    },
    createdAt: poll.createdAt,
    updatedAt: poll.updatedAt
  };
}

// Polled & Unpolled lists visible separately to ALL authenticated users.
// Selected option labels & option vote breakdown are included for admins.
function buildPollParticipants(poll, includeChoices) {
  const students = rosterStudents();
  const studentMap = new Map(students.map((s) => [s.id, s]));
  const optMap = new Map(poll.options.map((o) => [o.id, o]));
  const respByUser = new Map();
  const counts = {};

  for (const r of store.responses) {
    if (r.pollId !== poll.id || !studentMap.has(r.userId)) continue;
    respByUser.set(r.userId, r);
    for (const optId of r.optionIds || []) {
      counts[optId] = (counts[optId] || 0) + 1;
    }
  }

  const polled = [];
  const unpolled = [];

  for (const s of students) {
    const r = respByUser.get(s.id);
    if (r) {
      const entry = {
        userId: s.id,
        regNo: s.regNo,
        name: s.name,
        submittedAt: r.submittedAt,
        updatedAt: r.updatedAt
      };
      if (includeChoices) {
        entry.optionIds = r.optionIds;
        entry.optionLabels = (r.optionIds || []).map((id) => optMap.get(id)?.label || 'Removed option');
      }
      polled.push(entry);
    } else {
      unpolled.push({
        userId: s.id,
        regNo: s.regNo,
        name: s.name
      });
    }
  }

  polled.sort((a, b) => a.regNo.localeCompare(b.regNo));
  unpolled.sort((a, b) => a.regNo.localeCompare(b.regNo));

  const result = {
    poll: {
      id: poll.id,
      title: poll.title,
      description: poll.description || '',
      allowMultiple: Boolean(poll.allowMultiple),
      status: poll.status,
      isClosed: isPollEffectivelyClosed(poll),
      deadline: poll.deadline || null,
      createdAt: poll.createdAt,
      updatedAt: poll.updatedAt
    },
    totals: {
      totalStudents: students.length,
      polledCount: polled.length,
      unpolledCount: unpolled.length,
      responseRate: students.length > 0 ? Math.round((polled.length / students.length) * 100) : 0
    },
    includeChoices,
    polled,
    unpolled
  };

  if (includeChoices) {
    result.options = poll.options.map((o) => {
      const count = counts[o.id] || 0;
      const limit = typeof o.limit === 'number' && o.limit > 0 ? o.limit : null;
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

  return result;
}

function validatePollPayload(body, existingPoll = null) {
  const title = typeof body.title === 'string' ? body.title.trim() : '';
  if (title.length < 3 || title.length > 140) {
    return { error: 'Title must be between 3 and 140 characters.' };
  }
  const description = typeof body.description === 'string' ? body.description.trim() : '';
  if (description.length > 1000) {
    return { error: 'Description must be 1,000 characters or fewer.' };
  }
  const allowMultiple = Boolean(body.allowMultiple);

  let deadline = null;
  if (body.deadline !== undefined && body.deadline !== null && String(body.deadline).trim() !== '') {
    const parsed = Date.parse(String(body.deadline));
    if (Number.isNaN(parsed)) {
      return { error: 'Please enter a valid deadline date and time.' };
    }
    deadline = new Date(parsed).toISOString();
  }

  if (!Array.isArray(body.options) || body.options.length < 2) {
    return { error: 'Please include at least 2 response options.' };
  }
  if (body.options.length > 25) {
    return { error: 'You can add up to 25 response options per poll.' };
  }

  const existingIds = new Set(existingPoll ? existingPoll.options.map((o) => o.id) : []);
  const seenLabels = new Set();
  const options = [];

  for (const rawOpt of body.options) {
    const label = typeof rawOpt === 'string' ? rawOpt.trim() : typeof rawOpt?.label === 'string' ? rawOpt.label.trim() : '';
    if (!label) return { error: 'Every response option needs a label.' };
    if (label.length > 160) return { error: `Option "${label.slice(0, 24)}..." is too long (max 160 characters).` };
    const lower = label.toLowerCase();
    if (seenLabels.has(lower)) return { error: `Duplicate option "${label}". Please make each option unique.` };
    seenLabels.add(lower);

    let limit = null;
    const rawLimit = rawOpt && typeof rawOpt === 'object' ? rawOpt.limit : null;
    if (rawLimit !== null && rawLimit !== undefined && String(rawLimit).trim() !== '') {
      const n = Number(rawLimit);
      if (!Number.isInteger(n) || n < 1 || n > 1000) {
        return { error: `Limit for "${label}" must be a whole number between 1 and 1,000.` };
      }
      limit = n;
    }

    const optId = rawOpt && typeof rawOpt === 'object' && typeof rawOpt.id === 'string' && existingIds.has(rawOpt.id)
      ? rawOpt.id
      : generateId('opt');
    options.push({ id: optId, label, limit });
  }

  return { value: { title, description, allowMultiple, deadline, options } };
}

// ---------------------------------------------------------------------------
// Route Handlers
// ---------------------------------------------------------------------------
async function handleApi(req, res, pathname) {
  const method = req.method || 'GET';

  if (method === 'GET' && pathname === '/api/health') {
    return sendJson(res, 200, {
      ok: true,
      mode: 'server',
      className: '2025 BAM',
      totalStudents: rosterStudents().length
    });
  }

  // Auth: Register number / Admin ID login
  if (method === 'POST' && pathname === '/api/auth/login') {
    const ip = getClientIp(req);
    const ipLimit = checkRateLimit(`login:ip:${ip}`, 40, 10 * 60 * 1000);
    if (!ipLimit.allowed) {
      return sendJson(res, 429, { error: `Too many sign-in attempts. Please wait ${ipLimit.retryAfterSec} seconds.` });
    }
    const body = await readJsonBody(req);
    const regNo = normalizeRegNo(body.regNo || body.username || '');
    const password = typeof body.password === 'string' ? body.password : '';
    if (!regNo) {
      return sendJson(res, 400, { error: 'Please enter your Register Number (or Admin ID).' });
    }
    if (!password) {
      return sendJson(res, 400, { error: 'Please enter your password.' });
    }

    const user = findUserByLoginId(regNo);
    if (!user || !user.active || !verifyUserPassword(user, password)) {
      return sendJson(res, 401, {
        error: user && user.role === 'admin'
          ? 'Invalid admin password.'
          : 'Register Number or password is incorrect. (Students: use Register Number for both ID and password.)'
      });
    }

    createSession(req, res, user);
    return sendJson(res, 200, { user: sanitizeUserSelf(user) });
  }

  if (method === 'POST' && pathname === '/api/auth/logout') {
    const ctx = getSession(req);
    if (ctx) {
      delete store.sessions[ctx.hash];
      saveStore();
    }
    clearSessionCookie(req, res);
    return sendJson(res, 200, { ok: true });
  }

  // Require login for everything below
  const auth = getSession(req);
  if (!auth) {
    return sendJson(res, 401, { error: 'Please sign in to continue.' });
  }

  if (method === 'GET' && pathname === '/api/auth/me') {
    return sendJson(res, 200, {
      user: sanitizeUserSelf(auth.user),
      sessionExpiresAt: new Date(auth.session.expiresAt).toISOString()
    });
  }

  const mustChange = Boolean(auth.user.mustChangePassword || !auth.user.passwordHash);

  if (method === 'POST' && pathname === '/api/auth/set-initial-password') {
    if (!mustChange) return sendJson(res, 400, { error: 'Password is already set.' });
    const body = await readJsonBody(req);
    const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';
    if (newPassword.length < 6 || newPassword.length > 128) {
      return sendJson(res, 400, { error: 'New password must be between 6 and 128 characters.' });
    }
    const normPw = normalizeRegNo(newPassword);
    if (normPw === auth.user.regNo || (auth.user.aliases || []).includes(normPw)) {
      return sendJson(res, 400, { error: 'New password must be different from your Register Number / Admin ID.' });
    }
    if (auth.user.role === 'admin' && newPassword === ADMIN_DEFAULT_PW) {
      return sendJson(res, 400, { error: 'Please choose a password different from the default admin password.' });
    }
    auth.user.passwordHash = hashPassword(newPassword);
    auth.user.mustChangePassword = false;
    auth.user.hasCustomPassword = true;
    revokeUserSessions(auth.user.id, auth.hash);
    saveStore();
    return sendJson(res, 200, { ok: true, user: sanitizeUserSelf(auth.user), message: 'Password updated! Welcome to ClassPoll.' });
  }

  if (mustChange) {
    return sendJson(res, 403, { error: 'Please set a new password before continuing.', code: 'PASSWORD_CHANGE_REQUIRED' });
  }

  if (method === 'POST' && pathname === '/api/auth/change-password') {
    const body = await readJsonBody(req);
    const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
    const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';
    if (!verifyPassword(currentPassword, auth.user.passwordHash)) {
      return sendJson(res, 400, { error: 'Your current password is incorrect.' });
    }
    if (newPassword.length < 6 || newPassword.length > 128) {
      return sendJson(res, 400, { error: 'New password must be between 6 and 128 characters.' });
    }
    const normPw = normalizeRegNo(newPassword);
    if (normPw === auth.user.regNo || (auth.user.aliases || []).includes(normPw)) {
      return sendJson(res, 400, { error: 'New password must be different from your Register Number / Admin ID.' });
    }
    if (auth.user.role === 'admin' && newPassword === ADMIN_DEFAULT_PW) {
      return sendJson(res, 400, { error: 'Please choose a password different from the default admin password.' });
    }
    auth.user.passwordHash = hashPassword(newPassword);
    auth.user.mustChangePassword = false;
    auth.user.hasCustomPassword = true;
    revokeUserSessions(auth.user.id, auth.hash);
    saveStore();
    return sendJson(res, 200, { ok: true, user: sanitizeUserSelf(auth.user), message: 'Password updated successfully.' });
  }

  // List polls (all authenticated users see total/polled/unpolled counts)
  if (method === 'GET' && pathname === '/api/polls') {
    const sorted = store.polls
      .slice()
      .sort((a, b) => {
        const ac = isPollEffectivelyClosed(a) ? 1 : 0;
        const bc = isPollEffectivelyClosed(b) ? 1 : 0;
        if (ac !== bc) return ac - bc;
        if (!ac && a.deadline && b.deadline) return Date.parse(a.deadline) - Date.parse(b.deadline);
        return Date.parse(b.createdAt) - Date.parse(a.createdAt);
      })
      .map((p) => serializePollForUser(p, auth.user));
    return sendJson(res, 200, { polls: sorted });
  }

  // Polled & Unpolled lists (separately visible for ALL logged-in users!)
  const participantsMatch = pathname.match(/^\/api\/polls\/([^/]+)\/participants$/);
  if (participantsMatch && method === 'GET') {
    const pollId = decodeURIComponent(participantsMatch[1]);
    const poll = store.polls.find((p) => p.id === pollId);
    if (!poll) return sendJson(res, 404, { error: 'Poll not found.' });
    return sendJson(res, 200, buildPollParticipants(poll, auth.user.role === 'admin'));
  }

  // Submit or update response
  const respondMatch = pathname.match(/^\/api\/polls\/([^/]+)\/respond$/);
  if (respondMatch && method === 'POST') {
    const pollId = decodeURIComponent(respondMatch[1]);
    const poll = store.polls.find((p) => p.id === pollId);
    if (!poll) return sendJson(res, 404, { error: 'Poll not found.' });
    if (poll.status !== 'open') return sendJson(res, 409, { error: 'This poll is closed and no longer accepting responses.' });
    if (poll.deadline && Date.parse(poll.deadline) <= Date.now()) {
      return sendJson(res, 409, { error: 'The deadline for this poll has passed.' });
    }

    const body = await readJsonBody(req);
    const rawIds = Array.isArray(body.optionIds) ? body.optionIds : body.optionId ? [body.optionId] : [];
    const uniqueIds = [...new Set(rawIds.filter((x) => typeof x === 'string' && x.trim()))];

    if (uniqueIds.length === 0) return sendJson(res, 400, { error: 'Please select an option before submitting.' });
    if (!poll.allowMultiple && uniqueIds.length > 1) return sendJson(res, 400, { error: 'Please choose only one option for this poll.' });

    const validMap = new Map(poll.options.map((o) => [o.id, o]));
    for (const id of uniqueIds) {
      if (!validMap.has(id)) return sendJson(res, 400, { error: 'One of the selected options is no longer available.' });
    }

    const existingIdx = store.responses.findIndex((r) => r.pollId === poll.id && r.userId === auth.user.id);
    const prevSelected = new Set(existingIdx >= 0 ? store.responses[existingIdx].optionIds : []);
    const rosterIds = new Set(rosterStudents().map((s) => s.id));

    for (const optId of uniqueIds) {
      const opt = validMap.get(optId);
      if (typeof opt.limit === 'number' && opt.limit > 0 && !prevSelected.has(optId)) {
        const currentCount = store.responses.reduce((acc, r) => {
          if (r.pollId !== poll.id || r.userId === auth.user.id || !rosterIds.has(r.userId)) return acc;
          return acc + ((r.optionIds || []).includes(optId) ? 1 : 0);
        }, 0);
        if (currentCount >= opt.limit) {
          return sendJson(res, 409, { error: `"${opt.label}" is already full (${opt.limit}/${opt.limit}). Please pick another option.` });
        }
      }
    }

    const nowIso = new Date().toISOString();
    if (existingIdx >= 0) {
      store.responses[existingIdx].optionIds = uniqueIds;
      store.responses[existingIdx].updatedAt = nowIso;
    } else {
      store.responses.push({
        pollId: poll.id,
        userId: auth.user.id,
        optionIds: uniqueIds,
        submittedAt: nowIso,
        updatedAt: nowIso
      });
    }
    saveStore();

    return sendJson(res, 200, {
      ok: true,
      poll: serializePollForUser(poll, auth.user),
      message: existingIdx >= 0 ? 'Your response has been updated.' : 'Your response has been recorded!'
    });
  }

  // Clear own response before poll closes
  if (respondMatch && method === 'DELETE') {
    const pollId = decodeURIComponent(respondMatch[1]);
    const poll = store.polls.find((p) => p.id === pollId);
    if (!poll) return sendJson(res, 404, { error: 'Poll not found.' });
    if (isPollEffectivelyClosed(poll)) return sendJson(res, 409, { error: 'This poll is closed, so responses can no longer be cleared.' });
    store.responses = store.responses.filter((r) => !(r.pollId === poll.id && r.userId === auth.user.id));
    saveStore();
    return sendJson(res, 200, { ok: true, poll: serializePollForUser(poll, auth.user), message: 'Your response was removed.' });
  }

  // -------------------------------------------------------------------------
  // Admin-only Routes
  // -------------------------------------------------------------------------
  if (pathname.startsWith('/api/admin/')) {
    if (auth.user.role !== 'admin') {
      return sendJson(res, 403, { error: 'Only admins (BAM057 or ELANKEERTHANA) can perform this action.' });
    }

    if (method === 'POST' && pathname === '/api/admin/polls') {
      const body = await readJsonBody(req);
      const result = validatePollPayload(body, null);
      if (result.error) return sendJson(res, 400, { error: result.error });
      const nowIso = new Date().toISOString();
      const poll = {
        id: generateId('poll'),
        ...result.value,
        status: 'open',
        createdBy: auth.user.id,
        createdAt: nowIso,
        updatedAt: nowIso
      };
      store.polls.push(poll);
      saveStore();
      return sendJson(res, 201, { poll: serializePollForUser(poll, auth.user) });
    }

    const adminPollMatch = pathname.match(/^\/api\/admin\/polls\/([^/]+)$/);
    if (adminPollMatch && method === 'PUT') {
      const pollId = decodeURIComponent(adminPollMatch[1]);
      const poll = store.polls.find((p) => p.id === pollId);
      if (!poll) return sendJson(res, 404, { error: 'Poll not found.' });
      const body = await readJsonBody(req);
      const result = validatePollPayload(body, poll);
      if (result.error) return sendJson(res, 400, { error: result.error });

      poll.title = result.value.title;
      poll.description = result.value.description;
      poll.allowMultiple = result.value.allowMultiple;
      poll.deadline = result.value.deadline;
      poll.options = result.value.options;
      poll.updatedAt = new Date().toISOString();

      const validIds = new Set(poll.options.map((o) => o.id));
      store.responses = store.responses
        .map((r) => {
          if (r.pollId !== poll.id) return r;
          const filtered = (r.optionIds || []).filter((id) => validIds.has(id));
          return filtered.length > 0 ? { ...r, optionIds: filtered } : null;
        })
        .filter(Boolean);

      saveStore();
      return sendJson(res, 200, { poll: serializePollForUser(poll, auth.user) });
    }

    if (adminPollMatch && method === 'DELETE') {
      const pollId = decodeURIComponent(adminPollMatch[1]);
      const idx = store.polls.findIndex((p) => p.id === pollId);
      if (idx === -1) return sendJson(res, 404, { error: 'Poll not found.' });
      store.polls.splice(idx, 1);
      store.responses = store.responses.filter((r) => r.pollId !== pollId);
      saveStore();
      return sendJson(res, 200, { ok: true });
    }

    const statusMatch = pathname.match(/^\/api\/admin\/polls\/([^/]+)\/status$/);
    if (statusMatch && method === 'POST') {
      const pollId = decodeURIComponent(statusMatch[1]);
      const poll = store.polls.find((p) => p.id === pollId);
      if (!poll) return sendJson(res, 404, { error: 'Poll not found.' });
      const body = await readJsonBody(req);
      if (body.status !== 'open' && body.status !== 'closed') return sendJson(res, 400, { error: 'Invalid status.' });
      poll.status = body.status;
      if (body.status === 'open' && poll.deadline && Date.parse(poll.deadline) <= Date.now()) {
        poll.deadline = null;
      }
      poll.updatedAt = new Date().toISOString();
      saveStore();
      return sendJson(res, 200, { poll: serializePollForUser(poll, auth.user) });
    }

    const exportMatch = pathname.match(/^\/api\/admin\/polls\/([^/]+)\/export$/);
    if (exportMatch && method === 'GET') {
      const pollId = decodeURIComponent(exportMatch[1]);
      const poll = store.polls.find((p) => p.id === pollId);
      if (!poll) return sendJson(res, 404, { error: 'Poll not found.' });
      const data = buildPollParticipants(poll, true);
      const lines = [['Register Number', 'Name', 'Status', 'Selection', 'Updated At'].map(csvCell).join(',')];
      for (const r of data.polled) {
        lines.push([r.regNo, r.name, 'Polled', r.optionLabels.join('; '), r.updatedAt].map(csvCell).join(','));
      }
      for (const m of data.unpolled) {
        lines.push([m.regNo, m.name, 'Unpolled', '', ''].map(csvCell).join(','));
      }
      const safeName = poll.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'poll-results';
      res.statusCode = 200;
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${safeName}.csv"`);
      res.setHeader('Cache-Control', 'no-store');
      return res.end('\uFEFF' + lines.join('\r\n'));
    }

    // List all accounts
    if (method === 'GET' && pathname === '/api/admin/students') {
      const list = store.users
        .slice()
        .sort((a, b) => {
          if (a.inRoster !== b.inRoster) return a.inRoster ? 1 : -1;
          return a.regNo.localeCompare(b.regNo);
        })
        .map(sanitizeUserAdmin);
      return sendJson(res, 200, { students: list });
    }

    // Add account
    if (method === 'POST' && pathname === '/api/admin/students') {
      const body = await readJsonBody(req);
      const regNo = normalizeRegNo(body.regNo || '');
      const name = typeof body.name === 'string' ? body.name.trim().toUpperCase() : '';
      const role = body.role === 'admin' ? 'admin' : 'student';
      const inRoster = body.inRoster !== undefined ? Boolean(body.inRoster) : role === 'student';
      const customPassword = typeof body.password === 'string' && body.password ? body.password : null;

      if (regNo.length < 3 || regNo.length > 40) {
        return sendJson(res, 400, { error: 'Register Number / ID must be between 3 and 40 characters.' });
      }
      if (name.length < 2 || name.length > 100) {
        return sendJson(res, 400, { error: 'Name must be between 2 and 100 characters.' });
      }
      if (findUserByLoginId(regNo)) {
        return sendJson(res, 409, { error: `An account with Register Number "${regNo}" already exists.` });
      }

      const user = {
        id: generateId('usr'),
        regNo,
        aliases: [],
        name,
        role,
        inRoster,
        active: true,
        passwordHash: hashPassword(customPassword || regNo),
        aliasPasswordHashes: [],
        usingDefaultPassword: !customPassword,
        createdAt: new Date().toISOString()
      };
      store.users.push(user);
      saveStore();
      return sendJson(res, 201, { student: sanitizeUserAdmin(user) });
    }

    // Bulk import (Register Number, Name per line)
    if (method === 'POST' && pathname === '/api/admin/students/bulk') {
      const body = await readJsonBody(req);
      const rawText = typeof body.text === 'string' ? body.text : '';
      const lines = rawText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      if (lines.length === 0) {
        return sendJson(res, 400, { error: 'Paste at least one line in the format: RegisterNumber, Name' });
      }
      if (lines.length > 500) {
        return sendJson(res, 400, { error: 'You can import up to 500 students at a time.' });
      }

      let added = 0;
      let skipped = 0;
      const errors = [];

      lines.forEach((line, idx) => {
        if (idx === 0 && /^register/i.test(line)) return;
        let parts;
        if (/[,;\t]/.test(line)) {
          parts = line.split(/[,;\t]/).map((p) => p.trim().replace(/^["']|["']$/g, ''));
        } else {
          const sp = line.match(/^(\S+)\s+(.+)$/);
          parts = sp ? [sp[1], sp[2]] : [line];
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
        if (findUserByLoginId(regNo)) {
          skipped += 1;
          return;
        }
        store.users.push({
          id: generateId('usr'),
          regNo,
          aliases: [],
          name: name.slice(0, 100),
          role: 'student',
          inRoster: true,
          active: true,
          passwordHash: hashPassword(regNo),
          aliasPasswordHashes: [],
          usingDefaultPassword: true,
          createdAt: new Date().toISOString()
        });
        added += 1;
      });

      if (added > 0) saveStore();
      return sendJson(res, 200, { added, skipped, errors });
    }

    // Update account
    const studentMatch = pathname.match(/^\/api\/admin\/students\/([^/]+)$/);
    if (studentMatch && method === 'PUT') {
      const id = decodeURIComponent(studentMatch[1]);
      const user = store.users.find((u) => u.id === id);
      if (!user) return sendJson(res, 404, { error: 'Account not found.' });

      const body = await readJsonBody(req);
      const regNo = body.regNo !== undefined ? normalizeRegNo(String(body.regNo)) : user.regNo;
      const name = body.name !== undefined ? String(body.name).trim().toUpperCase() : user.name;
      const role = body.role !== undefined ? (body.role === 'admin' ? 'admin' : 'student') : user.role;
      const active = body.active !== undefined ? Boolean(body.active) : user.active;
      const inRoster = body.inRoster !== undefined ? Boolean(body.inRoster) : user.inRoster;

      if (regNo.length < 3 || name.length < 2) {
        return sendJson(res, 400, { error: 'Please enter a valid Register Number and Name.' });
      }
      if (store.users.some((u) => u.id !== user.id && u.regNo === regNo)) {
        return sendJson(res, 409, { error: `Another account is already using "${regNo}".` });
      }

      if (user.role === 'admin' && user.active && !(role === 'admin' && active)) {
        if (!store.users.some((u) => u.id !== user.id && u.role === 'admin' && u.active)) {
          return sendJson(res, 409, { error: 'Cannot remove admin access from the last active admin.' });
        }
      }

      user.regNo = regNo;
      user.name = name;
      user.role = role;
      user.active = active;
      user.inRoster = inRoster;

      if (body.password && role === 'admin' && typeof body.password === 'string') {
        user.passwordHash = hashPassword(body.password);
        user.hasCustomPassword = true;
        revokeUserSessions(user.id, user.id === auth.user.id ? auth.hash : null);
      } else if (role === 'student') {
        user.passwordHash = null;
        user.hasCustomPassword = false;
      }

      if (!active) revokeUserSessions(user.id);
      saveStore();
      return sendJson(res, 200, { student: sanitizeUserAdmin(user) });
    }

    // One-click promote / demote Admin
    const roleMatch = pathname.match(/^\/api\/admin\/students\/([^/]+)\/role$/);
    if (roleMatch && method === 'POST') {
      const id = decodeURIComponent(roleMatch[1]);
      const user = store.users.find((u) => u.id === id);
      if (!user) return sendJson(res, 404, { error: 'Account not found.' });
      const body = await readJsonBody(req);
      const nextRole = body.role === 'admin' ? 'admin' : 'student';
      if (user.role === 'admin' && nextRole === 'student') {
        if (id === auth.user.id) return sendJson(res, 409, { error: 'You cannot remove your own admin role while signed in.' });
        if (!store.users.some((u) => u.id !== id && u.role === 'admin' && u.active)) {
          return sendJson(res, 409, { error: 'Cannot remove admin access from the last active admin.' });
        }
      }
      user.role = nextRole;
      user.passwordHash = null;
      user.mustChangePassword = true;
      user.hasCustomPassword = false;
      if (id !== auth.user.id) revokeUserSessions(id);
      saveStore();
      return sendJson(res, 200, {
        student: sanitizeUserAdmin(user),
        message: nextRole === 'admin'
          ? `${user.name} is now an Admin (must change password on next login).`
          : `${user.name} is now a Student (uses Register Number on next login, then sets a password).`
      });
    }

    // Reset password
    const resetPwMatch = pathname.match(/^\/api\/admin\/students\/([^/]+)\/reset-password$/);
    if (resetPwMatch && method === 'POST') {
      const id = decodeURIComponent(resetPwMatch[1]);
      const user = store.users.find((u) => u.id === id);
      if (!user) return sendJson(res, 404, { error: 'Account not found.' });
      user.passwordHash = null;
      user.mustChangePassword = true;
      user.hasCustomPassword = false;
      revokeUserSessions(id, id === auth.user.id ? auth.hash : null);
      saveStore();
      return sendJson(res, 200, {
        ok: true,
        regNo: user.regNo,
        message: `Password reset for ${user.regNo}. They must set a new password on their next sign-in.`
      });
    }

    // Delete account
    if (studentMatch && method === 'DELETE') {
      const id = decodeURIComponent(studentMatch[1]);
      const idx = store.users.findIndex((u) => u.id === id);
      if (idx === -1) return sendJson(res, 404, { error: 'Account not found.' });
      if (id === auth.user.id) return sendJson(res, 409, { error: 'You cannot delete your own account while signed in.' });
      const target = store.users[idx];
      if (target.role === 'admin' && target.active && !store.users.some((u) => u.id !== id && u.role === 'admin' && u.active)) {
        return sendJson(res, 409, { error: 'Cannot delete the last active admin account.' });
      }
      store.users.splice(idx, 1);
      store.responses = store.responses.filter((r) => r.userId !== id);
      revokeUserSessions(id);
      saveStore();
      return sendJson(res, 200, { ok: true });
    }

    return sendJson(res, 404, { error: 'Admin endpoint not found.' });
  }

  return sendJson(res, 404, { error: 'API endpoint not found.' });
}

// ---------------------------------------------------------------------------
// Static File Server
// ---------------------------------------------------------------------------
const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp'
};

function serveStatic(req, res, pathname) {
  let reqPath = pathname === '/' ? '/index.html' : pathname;
  try {
    reqPath = decodeURIComponent(reqPath);
  } catch {
    res.statusCode = 400;
    return res.end('Bad Request');
  }
  const resolved = path.resolve(PUBLIC_DIR, `.${reqPath}`);
  if (!resolved.startsWith(PUBLIC_DIR + path.sep) && resolved !== PUBLIC_DIR) {
    res.statusCode = 403;
    return res.end('Forbidden');
  }

  let filePath = resolved;
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    if (!path.extname(reqPath)) filePath = path.join(PUBLIC_DIR, 'index.html');
    else {
      res.statusCode = 404;
      return res.end('Not Found');
    }
  }

  const ext = path.extname(filePath).toLowerCase();
  res.statusCode = 200;
  res.setHeader('Content-Type', MIME_TYPES[ext] || 'application/octet-stream');
  res.setHeader('Cache-Control', ext === '.html' ? 'no-cache' : 'public, max-age=3600');
  fs.createReadStream(filePath).pipe(res);
}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------
loadStore();

const server = http.createServer(async (req, res) => {
  applySecurityHeaders(res);
  try {
    const urlObj = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const pathname = urlObj.pathname;
    if (pathname.startsWith('/api/')) {
      await handleApi(req, res, pathname);
    } else if (req.method === 'GET' || req.method === 'HEAD') {
      serveStatic(req, res, pathname);
    } else {
      sendJson(res, 405, { error: 'Method not allowed.' });
    }
  } catch (err) {
    const status = err && Number.isInteger(err.status) ? err.status : 500;
    if (status >= 500) console.error('[ClassPoll] Server error:', err);
    sendJson(res, status, { error: status >= 500 ? 'Something went wrong on the server.' : err.message });
  }
});

server.listen(PORT, () => {
  console.log(`ClassPoll (2025 BAM) running at http://localhost:${PORT}`);
  console.log(`Active roster: ${rosterStudents().length} students`);
  console.log('Admins: BAM057 (SURYA V M) and ELANKEERTHANA');
});
