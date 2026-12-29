/*
 * ClassPoll Preview Adapter (browser-only fallback).
 *
 * Activated ONLY when /api/health cannot be reached (e.g. when opening
 * public/index.html directly from disk without running `node server.js`).
 */
(function () {
  'use strict';

  const STORAGE_KEY = 'classpoll_bam_store_v8';
  const SESSION_KEY = 'classpoll_bam_session_v8';
  const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
  const ADMIN_DEFAULT_PW = 'AIML@2029';

  function makeJoinToken() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let out = '';
    for (let i = 0; i < 8; i++) out += chars[Math.floor(Math.random() * chars.length)];
    return out;
  }

  function makeTablePrefix(name, section) {
    const base = `${name || 'cls'}_${section || ''}`.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
    const safeBase = /^[a-z]/.test(base) ? base : `c_${base}`;
    return `${safeBase.slice(0, 24)}_${randomHex(2)}`;
  }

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

  function normReg(raw) {
    return typeof raw === 'string' ? raw.trim().toUpperCase().replace(/\s+/g, '') : '';
  }

  function randomHex(len) {
    const arr = new Uint8Array(len);
    if (window.crypto && window.crypto.getRandomValues) window.crypto.getRandomValues(arr);
    else for (let i = 0; i < len; i++) arr[i] = Math.floor(Math.random() * 256);
    return Array.from(arr).map((b) => b.toString(16).padStart(2, '0')).join('');
  }

  function genId(prefix) {
    return `${prefix}_${randomHex(5)}`;
  }

  function hashPreview(salt, text) {
    let h = 2166136261;
    const s = `${salt}:${text}`;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return `pv$${salt}$${(h >>> 0).toString(16)}`;
  }

  function makeHash(pw) {
    return hashPreview(randomHex(8), pw);
  }

  function checkHash(pw, stored) {
    if (!stored || !pw) return false;
    const parts = stored.split('$');
    if (parts.length !== 3 || parts[0] !== 'pv') return false;
    return hashPreview(parts[1], pw) === stored;
  }

  function seedStore() {
    const now = Date.now();
    const nowIso = new Date(now).toISOString();
    const day = 24 * 60 * 60 * 1000;

    const users = INITIAL_ROSTER.map(([regNo, name]) => {
      const isSurya = regNo === '927625BAM057';
      return {
        id: `usr_${regNo.toLowerCase()}`,
        regNo,
        classroomId: 'cls_aiml_2025_2029',
        aliases: isSurya ? ['BAM057'] : [],
        name,
        role: isSurya ? 'admin' : 'student',
        isSuperAdmin: isSurya,
        inRoster: true,
        active: true,
        passwordHash: null,
        mustChangePassword: true,
        hasCustomPassword: false,
        createdAt: nowIso
      };
    });

    users.push({
      id: 'usr_admin_elankeerthana',
      classroomId: 'cls_aiml_2025_2029',
      regNo: 'ELANKEERTHANA',
      aliases: [],
      name: 'ELANKEERTHANA',
      role: 'admin',
      isSuperAdmin: false,
      inRoster: false,
      active: true,
      passwordHash: null,
      mustChangePassword: true,
      hasCustomPassword: false,
      createdAt: nowIso
    });

    const classrooms = [
      { id: 'cls_aiml_2025_2029', name: 'AIML 2025-2029', section: 'BAM', code: 'AIML-2025-2029', joinToken: 'AIML2025', tablePrefix: 'aiml_2025_2029', status: 'approved', requestedByName: 'SURYA V M', requestedByRegNo: '927625BAM057', createdAt: nowIso }
    ];

    return { meta: { version: 8 }, classrooms, users, polls: [], responses: [] };
  }

  let mem = null;

  function getStore() {
    if (mem) return mem;
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        mem = JSON.parse(raw);
        if (mem && mem.meta && mem.meta.version === 8) return mem;
      }
    } catch { /* ignore */ }
    mem = seedStore();
    saveStore();
    return mem;
  }

  function saveStore() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(mem)); } catch { /* ignore */ }
  }

  function getSession() {
    try {
      const raw = localStorage.getItem(SESSION_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || !parsed.userId || !parsed.expiresAt || parsed.expiresAt <= Date.now()) {
        localStorage.removeItem(SESSION_KEY);
        return null;
      }
      return parsed;
    } catch { return null; }
  }

  function setSession(userId) {
    try {
      localStorage.setItem(SESSION_KEY, JSON.stringify({ userId, expiresAt: Date.now() + SESSION_TTL_MS }));
    } catch { /* ignore */ }
  }

  function clearSession() {
    try { localStorage.removeItem(SESSION_KEY); } catch { /* ignore */ }
  }

  function fail(status, error) {
    const e = new Error(error);
    e.status = status;
    throw e;
  }

  function findUser(s, raw) {
    const reg = normReg(raw);
    return s.users.find((u) => u.regNo === reg || (u.aliases || []).includes(reg)) || null;
  }

  function verifyPw(u, pw) {
    if (!pw) return false;
    if (u.passwordHash && !u.mustChangePassword) return checkHash(pw, u.passwordHash);
    if (u.role === 'admin') return pw === ADMIN_DEFAULT_PW;
    const norm = normReg(pw);
    return norm === u.regNo || (u.aliases || []).includes(norm);
  }

  function roster(s, classroomId = 'cls_aiml_2025_2029') {
    return s.users
      .filter((u) => (u.classroomId || 'cls_aiml_2025_2029') === classroomId && u.active && u.inRoster !== false)
      .sort((a, b) => a.regNo.localeCompare(b.regNo));
  }

  function isClosed(p) {
    return p.status !== 'open' || Boolean(p.deadline && Date.parse(p.deadline) <= Date.now());
  }

  function getClassroom(s, classroomId) {
    return (s.classrooms || []).find((c) => c.id === (classroomId || 'cls_aiml_2025_2029')) || (s.classrooms || [])[0] || null;
  }

  function sanitizeSelf(u, cls) {
    const c = cls || { id: u.classroomId || 'cls_aiml_2025_2029', name: 'AIML 2025-2029', section: 'BAM', joinToken: 'AIML2025', tablePrefix: 'aiml_2025_2029' };
    return {
      id: u.id,
      classroomId: c.id,
      classroomName: c.name,
      classroomSection: c.section || '',
      classroomTablePrefix: c.tablePrefix || 'aiml_2025_2029',
      joinToken: u.role === 'admin' ? (c.joinToken || '') : null,
      regNo: u.regNo,
      aliases: u.aliases || [],
      name: u.name,
      role: u.role,
      isSuperAdmin: Boolean(u.isSuperAdmin),
      inRoster: u.inRoster !== false,
      mustChangePassword: Boolean(u.mustChangePassword || !u.passwordHash),
      hasCustomPassword: Boolean(u.passwordHash && !u.mustChangePassword),
      createdAt: u.createdAt
    };
  }

  function sanitizeAdmin(u) {
    return { id: u.id, regNo: u.regNo, aliases: u.aliases || [], name: u.name, role: u.role, inRoster: u.inRoster !== false, active: Boolean(u.active), mustChangePassword: Boolean(u.mustChangePassword || !u.passwordHash), hasCustomPassword: Boolean(u.passwordHash && !u.mustChangePassword), createdAt: u.createdAt };
  }

  function serializePoll(s, poll, user) {
    const clsId = poll.classroomId || user.classroomId || 'cls_aiml_2025_2029';
    const students = roster(s, clsId);
    const sIds = new Set(students.map((u) => u.id));
    const counts = {};
    const polledIds = new Set();
    for (const r of s.responses) {
      if (r.pollId !== poll.id || !sIds.has(r.userId)) continue;
      polledIds.add(r.userId);
      for (const oid of r.optionIds || []) counts[oid] = (counts[oid] || 0) + 1;
    }
    const myResp = s.responses.find((r) => r.pollId === poll.id && r.userId === user.id) || null;
    const mySet = new Set(myResp ? myResp.optionIds : []);
    const isAdmin = user.role === 'admin';
    return {
      id: poll.id,
      title: poll.title,
      description: poll.description || '',
      allowMultiple: Boolean(poll.allowMultiple),
      status: poll.status,
      isClosed: isClosed(poll),
      deadlinePassed: Boolean(poll.deadline && Date.parse(poll.deadline) <= Date.now()),
      deadline: poll.deadline || null,
      options: poll.options.map((o) => {
        const c = counts[o.id] || 0;
        const hasLimit = typeof o.limit === 'number' && o.limit > 0;
        const obj = { id: o.id, label: o.label, limit: hasLimit ? o.limit : null, isFull: hasLimit && c >= o.limit && !mySet.has(o.id) };
        if (hasLimit) obj.spotsLeft = Math.max(0, o.limit - c);
        if (isAdmin) obj.count = c;
        return obj;
      }),
      myResponse: myResp ? { optionIds: myResp.optionIds, submittedAt: myResp.submittedAt, updatedAt: myResp.updatedAt } : null,
      summary: { totalStudents: students.length, polledCount: polledIds.size, unpolledCount: Math.max(0, students.length - polledIds.size), respondedCount: polledIds.size, missingCount: Math.max(0, students.length - polledIds.size) },
      createdAt: poll.createdAt,
      updatedAt: poll.updatedAt
    };
  }

  function buildParticipants(s, poll, includeChoices) {
    const students = roster(s, poll.classroomId || 'cls_aiml_2025_2029');
    const sMap = new Map(students.map((u) => [u.id, u]));
    const optMap = new Map(poll.options.map((o) => [o.id, o]));
    const byUser = new Map();
    const counts = {};
    for (const r of s.responses) {
      if (r.pollId !== poll.id || !sMap.has(r.userId)) continue;
      byUser.set(r.userId, r);
      for (const oid of r.optionIds || []) counts[oid] = (counts[oid] || 0) + 1;
    }
    const polled = [];
    const unpolled = [];
    for (const u of students) {
      const r = byUser.get(u.id);
      if (r) {
        const entry = { userId: u.id, regNo: u.regNo, name: u.name, submittedAt: r.submittedAt, updatedAt: r.updatedAt };
        if (includeChoices) {
          entry.optionIds = r.optionIds;
          entry.optionLabels = r.optionIds.map((id) => optMap.get(id)?.label || 'Removed option');
        }
        polled.push(entry);
      } else {
        unpolled.push({ userId: u.id, regNo: u.regNo, name: u.name });
      }
    }
    const out = {
      poll: { id: poll.id, title: poll.title, description: poll.description || '', allowMultiple: Boolean(poll.allowMultiple), status: poll.status, isClosed: isClosed(poll), deadline: poll.deadline || null, createdAt: poll.createdAt, updatedAt: poll.updatedAt },
      totals: { totalStudents: students.length, polledCount: polled.length, unpolledCount: unpolled.length, responseRate: students.length ? Math.round((polled.length / students.length) * 100) : 0 },
      includeChoices,
      polled,
      unpolled
    };
    if (includeChoices) {
      out.options = poll.options.map((o) => {
        const c = counts[o.id] || 0;
        const limit = typeof o.limit === 'number' && o.limit > 0 ? o.limit : null;
        return { id: o.id, label: o.label, limit, count: c, percentOfPolled: polled.length ? Math.round((c / polled.length) * 100) : 0, isFull: limit !== null && c >= limit };
      });
    }
    return out;
  }

  function csvCell(v) {
    let str = v == null ? '' : String(v);
    if (/^[=+\-@\t\r]/.test(str)) str = `'${str}`;
    return `"${str.replace(/"/g, '""')}"`;
  }

  async function request(method, rawPath, body) {
    const path = String(rawPath || '').split('?')[0];
    const s = getStore();

    if (method === 'GET' && path === '/api/health') {
      return { ok: true, mode: 'preview', className: '2025 BAM', totalStudents: roster(s).length };
    }

    const joinM = path.match(/^\/api\/classrooms\/join\/([^/]+)$/);
    if (joinM && method === 'GET') {
      const token = normReg(decodeURIComponent(joinM[1]));
      const cls = (s.classrooms || []).find((c) => c.joinToken === token && c.status === 'approved');
      if (!cls) fail(404, 'This classroom invite link is invalid or expired.');
      return { classroom: { id: cls.id, name: cls.name, section: cls.section || '', code: cls.code } };
    }
    if (joinM && method === 'POST') {
      const token = normReg(decodeURIComponent(joinM[1]));
      const cls = (s.classrooms || []).find((c) => c.joinToken === token && c.status === 'approved');
      if (!cls) fail(404, 'This classroom invite link is invalid or expired.');
      const regNo = normReg(body.regNo || '');
      const name = (body.name || '').trim().toUpperCase();
      const pw = body.password || '';
      if (regNo.length < 3) fail(400, 'Register Number must be 3–40 characters.');
      if (name.length < 2) fail(400, 'Full Name must be 2–100 characters.');
      if (pw.length < 6) fail(400, 'Password must be at least 6 characters.');
      if (normReg(pw) === regNo) fail(400, 'Please choose a password different from your Register Number.');
      if (findUser(s, regNo)) fail(409, `Register Number "${regNo}" is already registered. Please sign in instead.`);
      const stu = { id: genId('usr'), classroomId: cls.id, regNo, aliases: [], name, role: 'student', isSuperAdmin: false, inRoster: true, active: true, passwordHash: makeHash(pw), mustChangePassword: false, hasCustomPassword: true, createdAt: new Date().toISOString() };
      s.users.push(stu);
      saveStore();
      setSession(stu.id);
      return { ok: true, user: sanitizeSelf(stu, cls), message: `Welcome to ${cls.name}!` };
    }

    if (method === 'POST' && path === '/api/classrooms/request') {
      const name = (body.name || '').trim();
      const adminReg = normReg(body.adminRegNo || '');
      if (name.length < 3 || !body.adminName || adminReg.length < 3 || !body.password || body.password.length < 6) {
        fail(400, 'Please fill in all fields (password min 6 characters).');
      }
      if (findUser(s, adminReg)) fail(409, `"${adminReg}" is already registered.`);
      const clsId = genId('cls');
      const section = (body.section || '').trim().toUpperCase();
      s.classrooms.push({ id: clsId, name, section, code: clsId.toUpperCase(), joinToken: makeJoinToken(), tablePrefix: makeTablePrefix(name, section), status: 'pending', requestedByName: body.adminName.trim().toUpperCase(), requestedByRegNo: adminReg, createdAt: new Date().toISOString() });
      s.users.push({ id: genId('usr'), classroomId: clsId, regNo: adminReg, aliases: [], name: body.adminName.trim().toUpperCase(), role: 'admin', isSuperAdmin: false, inRoster: false, active: false, passwordHash: makeHash(body.password), mustChangePassword: false, hasCustomPassword: true, createdAt: new Date().toISOString() });
      saveStore();
      return { ok: true, message: `Classroom "${name}" requested! Waiting for SURYA V M (BAM057) approval.` };
    }

    if (method === 'POST' && path === '/api/auth/login') {
      const reg = normReg(body.regNo || '');
      if (!reg) fail(400, 'Please enter your Register Number (or Admin ID).');
      if (!body.password) fail(400, 'Please enter your password.');
      const user = findUser(s, reg);
      if (!user || !user.active || !verifyPw(user, body.password)) {
        fail(401, user && user.role === 'admin'
          ? 'Invalid admin password.'
          : 'Register Number or password is incorrect. (Students: use Register Number for both ID and password.)');
      }
      setSession(user.id);
      return { user: sanitizeSelf(user, getClassroom(s, user.classroomId)) };
    }

    if (method === 'POST' && path === '/api/auth/logout') {
      clearSession();
      return { ok: true };
    }

    const sess = getSession();
    const user = sess ? s.users.find((u) => u.id === sess.userId && u.active) : null;
    if (!user) fail(401, 'Please sign in to continue.');
    const userClsId = user.classroomId || 'cls_aiml_2025_2029';
    const userCls = getClassroom(s, userClsId);

    if (method === 'GET' && path === '/api/auth/me') {
      return { user: sanitizeSelf(user, userCls), sessionExpiresAt: new Date(sess.expiresAt).toISOString() };
    }

    const mustChange = Boolean(user.mustChangePassword || !user.passwordHash);

    if (method === 'POST' && path === '/api/auth/set-initial-password') {
      if (!mustChange) fail(400, 'Password is already set.');
      const newPw = typeof body.newPassword === 'string' ? body.newPassword : '';
      if (newPw.length < 6) fail(400, 'New password must be at least 6 characters long.');
      const normPw = normReg(newPw);
      if (normPw === user.regNo || (user.aliases || []).includes(normPw)) fail(400, 'New password must be different from your Register Number / Admin ID.');
      if (user.role === 'admin' && newPw === ADMIN_DEFAULT_PW) fail(400, 'Please choose a password different from the default admin password.');
      user.passwordHash = makeHash(newPw);
      user.mustChangePassword = false;
      user.hasCustomPassword = true;
      saveStore();
      return { ok: true, user: sanitizeSelf(user, userCls), message: 'Password updated! Welcome to ClassPoll.' };
    }

    if (mustChange) fail(403, 'Please set a new password before continuing.');

    if (method === 'POST' && path === '/api/auth/change-password') {
      if (!checkHash(body.currentPassword || '', user.passwordHash)) fail(400, 'Your current password is incorrect.');
      if (!body.newPassword || body.newPassword.length < 6) fail(400, 'New password must be at least 6 characters.');
      const normPw = normReg(body.newPassword);
      if (normPw === user.regNo || (user.aliases || []).includes(normPw)) fail(400, 'New password must be different from your Register Number / Admin ID.');
      if (user.role === 'admin' && body.newPassword === ADMIN_DEFAULT_PW) fail(400, 'Please choose a password different from the default admin password.');
      user.passwordHash = makeHash(body.newPassword);
      user.mustChangePassword = false;
      user.hasCustomPassword = true;
      saveStore();
      return { ok: true, user: sanitizeSelf(user, userCls), message: 'Password updated successfully.' };
    }

    if (method === 'GET' && path === '/api/polls') {
      const polls = s.polls.filter((p) => (p.classroomId || 'cls_aiml_2025_2029') === userClsId).slice().sort((a, b) => {
        const ac = isClosed(a) ? 1 : 0; const bc = isClosed(b) ? 1 : 0;
        if (ac !== bc) return ac - bc;
        return Date.parse(b.createdAt) - Date.parse(a.createdAt);
      }).map((p) => serializePoll(s, p, user));
      return { polls };
    }

    const partM = path.match(/^\/api\/polls\/([^/]+)\/participants$/);
    if (partM && method === 'GET') {
      const poll = s.polls.find((p) => p.id === decodeURIComponent(partM[1]) && (p.classroomId || 'cls_aiml_2025_2029') === userClsId);
      if (!poll) fail(404, 'Poll not found.');
      return buildParticipants(s, poll, user.role === 'admin');
    }

    const respM = path.match(/^\/api\/polls\/([^/]+)\/respond$/);
    if (respM && method === 'POST') {
      const poll = s.polls.find((p) => p.id === decodeURIComponent(respM[1]) && (p.classroomId || 'cls_aiml_2025_2029') === userClsId);
      if (!poll) fail(404, 'Poll not found.');
      if (isClosed(poll)) fail(409, 'This poll is closed.');
      const ids = [...new Set(Array.isArray(body.optionIds) ? body.optionIds : [])];
      if (!ids.length) fail(400, 'Please select an option before submitting.');
      if (!poll.allowMultiple && ids.length > 1) fail(400, 'Please choose only one option.');
      const idx = s.responses.findIndex((r) => r.pollId === poll.id && r.userId === user.id);
      const prev = new Set(idx >= 0 ? s.responses[idx].optionIds : []);
      const sIds = new Set(roster(s, userClsId).map((u) => u.id));
      for (const oid of ids) {
        const opt = poll.options.find((o) => o.id === oid);
        if (!opt) fail(400, 'Invalid option.');
        if (typeof opt.limit === 'number' && opt.limit > 0 && !prev.has(oid)) {
          const c = s.responses.filter((r) => r.pollId === poll.id && r.userId !== user.id && sIds.has(r.userId) && r.optionIds.includes(oid)).length;
          if (c >= opt.limit) fail(409, `"${opt.label}" is already full (${opt.limit}/${opt.limit}).`);
        }
      }
      const nowIso = new Date().toISOString();
      if (idx >= 0) { s.responses[idx].optionIds = ids; s.responses[idx].updatedAt = nowIso; }
      else s.responses.push({ pollId: poll.id, userId: user.id, optionIds: ids, submittedAt: nowIso, updatedAt: nowIso });
      saveStore();
      return { ok: true, poll: serializePoll(s, poll, user), message: idx >= 0 ? 'Your response has been updated.' : 'Your response has been recorded!' };
    }

    if (respM && method === 'DELETE') {
      const poll = s.polls.find((p) => p.id === decodeURIComponent(respM[1]));
      if (!poll) fail(404, 'Poll not found.');
      if (isClosed(poll)) fail(409, 'This poll is closed.');
      s.responses = s.responses.filter((r) => !(r.pollId === poll.id && r.userId === user.id));
      saveStore();
      return { ok: true, poll: serializePoll(s, poll, user), message: 'Your response was removed.' };
    }

    if (path.startsWith('/api/super/')) {
      if (!user.isSuperAdmin) fail(403, 'Only SURYA V M (BAM057) can approve classrooms.');
      if (method === 'GET' && path === '/api/super/classrooms') {
        const list = (s.classrooms || []).map((c) => ({
          ...c,
          studentCount: s.users.filter((u) => (u.classroomId || 'cls_aiml_2025_2029') === c.id && u.inRoster && u.active).length,
          pollCount: s.polls.filter((p) => (p.classroomId || 'cls_aiml_2025_2029') === c.id).length
        }));
        return { classrooms: list };
      }
      const dm = path.match(/^\/api\/super\/classrooms\/([^/]+)\/decision$/);
      if (dm && method === 'POST') {
        const c = (s.classrooms || []).find((x) => x.id === decodeURIComponent(dm[1]));
        if (!c) fail(404, 'Classroom not found.');
        c.status = body.decision === 'approved' ? 'approved' : 'rejected';
        const reqUser = s.users.find((u) => u.classroomId === c.id && u.regNo === c.requestedByRegNo);
        if (reqUser) reqUser.active = c.status === 'approved';
        saveStore();
        return { ok: true, message: c.status === 'approved' ? `Approved "${c.name}"!` : `Rejected "${c.name}".` };
      }
    }

    if (path.startsWith('/api/admin/')) {
      if (user.role !== 'admin') fail(403, 'Only classroom admins can perform this action.');

      if (method === 'POST' && path === '/api/admin/invite/regenerate') {
        const nextToken = makeJoinToken();
        if (userCls) userCls.joinToken = nextToken;
        saveStore();
        return { ok: true, joinToken: nextToken, message: 'Invite link regenerated! Previous link is now invalid.' };
      }

      function valPoll(b, existing) {
        const title = (b.title || '').trim();
        if (title.length < 3) fail(400, 'Title must be at least 3 characters.');
        if (!Array.isArray(b.options) || b.options.length < 2) fail(400, 'Include at least 2 response options.');
        const exIds = new Set(existing ? existing.options.map((o) => o.id) : []);
        const seen = new Set();
        const options = b.options.map((o) => {
          const label = (typeof o === 'string' ? o : o.label || '').trim();
          if (!label) fail(400, 'Every option needs a label.');
          if (seen.has(label.toLowerCase())) fail(400, `Duplicate option "${label}".`);
          seen.add(label.toLowerCase());
          let limit = null;
          if (o && o.limit !== null && o.limit !== undefined && String(o.limit).trim() !== '') {
            const n = Number(o.limit);
            if (!Number.isInteger(n) || n < 1 || n > 1000) fail(400, `Limit for "${label}" must be 1–1000.`);
            limit = n;
          }
          return { id: o && o.id && exIds.has(o.id) ? o.id : genId('opt'), label, limit };
        });
        return { title, description: (b.description || '').trim(), allowMultiple: Boolean(b.allowMultiple), deadline: b.deadline ? new Date(b.deadline).toISOString() : null, options };
      }

      if (method === 'POST' && path === '/api/admin/polls') {
        const nowIso = new Date().toISOString();
        const poll = { id: genId('poll'), classroomId: userClsId, ...valPoll(body, null), status: 'open', createdAt: nowIso, updatedAt: nowIso };
        s.polls.push(poll);
        saveStore();
        return { poll: serializePoll(s, poll, user) };
      }

      const pm = path.match(/^\/api\/admin\/polls\/([^/]+)$/);
      if (pm && method === 'PUT') {
        const poll = s.polls.find((p) => p.id === decodeURIComponent(pm[1]));
        if (!poll) fail(404, 'Poll not found.');
        Object.assign(poll, valPoll(body, poll), { updatedAt: new Date().toISOString() });
        const valid = new Set(poll.options.map((o) => o.id));
        s.responses = s.responses.map((r) => (r.pollId !== poll.id ? r : { ...r, optionIds: r.optionIds.filter((id) => valid.has(id)) })).filter((r) => r.optionIds.length > 0);
        saveStore();
        return { poll: serializePoll(s, poll, user) };
      }

      if (pm && method === 'DELETE') {
        const id = decodeURIComponent(pm[1]);
        s.polls = s.polls.filter((p) => p.id !== id);
        s.responses = s.responses.filter((r) => r.pollId !== id);
        saveStore();
        return { ok: true };
      }

      const sm = path.match(/^\/api\/admin\/polls\/([^/]+)\/status$/);
      if (sm && method === 'POST') {
        const poll = s.polls.find((p) => p.id === decodeURIComponent(sm[1]));
        if (!poll) fail(404, 'Poll not found.');
        poll.status = body.status === 'open' ? 'open' : 'closed';
        if (poll.status === 'open' && poll.deadline && Date.parse(poll.deadline) <= Date.now()) poll.deadline = null;
        poll.updatedAt = new Date().toISOString();
        saveStore();
        return { poll: serializePoll(s, poll, user) };
      }

      const em = path.match(/^\/api\/admin\/polls\/([^/]+)\/export$/);
      if (em && method === 'GET') {
        const poll = s.polls.find((p) => p.id === decodeURIComponent(em[1]));
        if (!poll) fail(404, 'Poll not found.');
        const data = buildParticipants(s, poll, true);
        const lines = [['Register Number', 'Name', 'Status', 'Selection', 'Updated At'].map(csvCell).join(',')];
        for (const r of data.polled) lines.push([r.regNo, r.name, 'Polled', r.optionLabels.join('; '), r.updatedAt].map(csvCell).join(','));
        for (const m of data.unpolled) lines.push([m.regNo, m.name, 'Unpolled', '', ''].map(csvCell).join(','));
        return { csv: '\uFEFF' + lines.join('\r\n'), filename: (poll.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'poll-results') + '.csv' };
      }

      if (method === 'GET' && path === '/api/admin/students') {
        const students = s.users
          .filter((u) => (u.classroomId || 'cls_aiml_2025_2029') === userClsId)
          .slice()
          .sort((a, b) => (a.inRoster !== b.inRoster ? (a.inRoster ? 1 : -1) : a.regNo.localeCompare(b.regNo)))
          .map(sanitizeAdmin);
        return { students };
      }

      if (method === 'POST' && path === '/api/admin/students') {
        const regNo = normReg(body.regNo || '');
        const name = (body.name || '').trim().toUpperCase();
        if (regNo.length < 3 || name.length < 2) fail(400, 'Please enter a valid Register Number and Name.');
        if (findUser(s, regNo)) fail(409, `"${regNo}" already exists.`);
        const stu = { id: genId('usr'), classroomId: userClsId, regNo, aliases: [], name, role: body.role === 'admin' ? 'admin' : 'student', inRoster: body.inRoster !== undefined ? Boolean(body.inRoster) : body.role !== 'admin', active: true, passwordHash: body.password ? makeHash(body.password) : null, mustChangePassword: !body.password, hasCustomPassword: Boolean(body.password), createdAt: new Date().toISOString() };
        s.users.push(stu);
        saveStore();
        return { student: sanitizeAdmin(stu) };
      }

      if (method === 'POST' && path === '/api/admin/students/bulk') {
        const lines = (body.text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
        if (!lines.length) fail(400, 'Paste at least one line: RegisterNumber, Name');
        let added = 0; let skipped = 0; const errors = [];
        lines.forEach((line, idx) => {
          if (idx === 0 && /^register/i.test(line)) return;
          const parts = /[,;\t]/.test(line) ? line.split(/[,;\t]/).map((p) => p.trim()) : ((m) => m ? [m[1], m[2]] : [line])(line.match(/^(\S+)\s+(.+)$/));
          if (parts.length < 2 || !parts[1]) { errors.push(`Line ${idx + 1}: missing name`); return; }
          const regNo = normReg(parts[0]);
          const name = parts[1].trim().toUpperCase();
          if (findUser(s, regNo)) { skipped++; return; }
          s.users.push({ id: genId('usr'), classroomId: userClsId, regNo, aliases: [], name, role: 'student', inRoster: true, active: true, passwordHash: null, mustChangePassword: true, hasCustomPassword: false, createdAt: new Date().toISOString() });
          added++;
        });
        if (added) saveStore();
        return { added, skipped, errors };
      }

      const stum = path.match(/^\/api\/admin\/students\/([^/]+)$/);
      if (stum && method === 'PUT') {
        const target = s.users.find((u) => u.id === decodeURIComponent(stum[1]));
        if (!target) fail(404, 'Account not found.');
        const regNo = body.regNo !== undefined ? normReg(body.regNo) : target.regNo;
        const name = body.name !== undefined ? body.name.trim().toUpperCase() : target.name;
        const role = body.role !== undefined ? (body.role === 'admin' ? 'admin' : 'student') : target.role;
        const active = body.active !== undefined ? Boolean(body.active) : target.active;
        const inRoster = body.inRoster !== undefined ? Boolean(body.inRoster) : target.inRoster;
        if (regNo.length < 3 || name.length < 2) fail(400, 'Please enter a valid Register Number and Name.');
        if (s.users.some((u) => u.id !== target.id && u.regNo === regNo)) fail(409, `"${regNo}" is already taken.`);
        target.regNo = regNo; target.name = name; target.role = role; target.active = active; target.inRoster = inRoster;
        if (role === 'student') {
          target.passwordHash = null;
          target.hasCustomPassword = false;
        } else if (body.password) {
          target.passwordHash = makeHash(body.password);
          target.hasCustomPassword = true;
        }
        saveStore();
        return { student: sanitizeAdmin(target) };
      }

      const roleM = path.match(/^\/api\/admin\/students\/([^/]+)\/role$/);
      if (roleM && method === 'POST') {
        const target = s.users.find((u) => u.id === decodeURIComponent(roleM[1]));
        if (!target) fail(404, 'Account not found.');
        const nextRole = body.role === 'admin' ? 'admin' : 'student';
        if (target.role === 'admin' && nextRole === 'student') {
          if (target.id === user.id) fail(409, 'You cannot remove your own admin role while signed in.');
          if (!s.users.some((u) => u.id !== target.id && u.role === 'admin' && u.active)) {
            fail(409, 'Cannot remove admin access from the last active admin.');
          }
        }
        target.role = nextRole;
        target.passwordHash = null;
        target.mustChangePassword = true;
        target.hasCustomPassword = false;
        saveStore();
        return {
          student: sanitizeAdmin(target),
          message: nextRole === 'admin'
            ? `${target.name} is now an Admin (must change password on next login).`
            : `${target.name} is now a Student (uses Register Number on next login, then sets a password).`
        };
      }

      const rpw = path.match(/^\/api\/admin\/students\/([^/]+)\/reset-password$/);
      if (rpw && method === 'POST') {
        const target = s.users.find((u) => u.id === decodeURIComponent(rpw[1]));
        if (!target) fail(404, 'Account not found.');
        target.passwordHash = null;
        target.mustChangePassword = true;
        target.hasCustomPassword = false;
        saveStore();
        return {
          ok: true,
          regNo: target.regNo,
          message: `Password reset for ${target.regNo}. They must set a new password on their next sign-in.`
        };
      }

      if (stum && method === 'DELETE') {
        const id = decodeURIComponent(stum[1]);
        if (id === user.id) fail(409, 'You cannot delete your own account.');
        s.users = s.users.filter((u) => u.id !== id);
        s.responses = s.responses.filter((r) => r.userId !== id);
        saveStore();
        return { ok: true };
      }
    }

    fail(404, 'Endpoint not found.');
  }

  window.ClassPollDemo = { request };
})();
