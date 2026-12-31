// Pure PostgreSQL Client — Works on Cloudflare Workers (via Hyperdrive or DATABASE_URL)
// and on Node.js servers with ZERO Supabase dependency.

import pg from 'pg';

const { Client } = pg;
const SAFE_IDENT_RE = /^[a-z][a-z0-9_]{2,55}$/;

export function quoteIdent(name) {
  if (!name || !SAFE_IDENT_RE.test(name)) {
    throw Object.assign(new Error('Invalid database identifier.'), { status: 500 });
  }
  return `"${name}"`;
}

export function getConnectionString(env) {
  if (env && env.HYPERDRIVE && env.HYPERDRIVE.connectionString) {
    return String(env.HYPERDRIVE.connectionString).trim();
  }
  if (env && env.DATABASE_URL) {
    return String(env.DATABASE_URL).trim();
  }
  if (typeof process !== 'undefined' && process.env && process.env.DATABASE_URL) {
    return String(process.env.DATABASE_URL).trim();
  }
  return '';
}

function shouldUseSsl(connectionString, usingHyperdrive) {
  if (usingHyperdrive) return false;
  if (/sslmode=disable/i.test(connectionString)) return false;
  if (/localhost|127\.0\.0\.1|\[::1\]/i.test(connectionString)) return false;
  return { rejectUnauthorized: false };
}

function sanitizeConnectionString(raw, usingHyperdrive) {
  if (usingHyperdrive) return raw;
  try {
    const u = new URL(raw);
    // Cloudflare Workers nodejs_compat pg client does not support SCRAM channel_binding
    u.searchParams.delete('channel_binding');
    if (u.searchParams.get('sslmode') && !/disable/i.test(u.searchParams.get('sslmode'))) {
      u.searchParams.delete('sslmode');
    }
    return u.toString();
  } catch {
    return raw.replace(/([?&])channel_binding=[^&]*&?/gi, '$1').replace(/[?&]$/, '');
  }
}

export async function withPg(env, fn) {
  const usingHyperdrive = Boolean(env && env.HYPERDRIVE && env.HYPERDRIVE.connectionString);
  const rawUrl = getConnectionString(env);
  if (!rawUrl) {
    throw Object.assign(
      new Error('DATABASE_URL (or HYPERDRIVE binding) is not configured.'),
      { status: 503, pgCode: 'NO_CONFIG' }
    );
  }

  const useSsl = shouldUseSsl(rawUrl, usingHyperdrive);
  const connectionString = sanitizeConnectionString(rawUrl, usingHyperdrive);
  const client = new Client({
    connectionString,
    ssl: useSsl
  });

  await client.connect();
  try {
    return await fn(client);
  } finally {
    try { await client.end(); } catch { /* ignore */ }
  }
}

export async function query(env, sql, params = []) {
  return withPg(env, async (client) => {
    const res = await client.query(sql, params);
    return res;
  });
}

export async function queryOne(env, sql, params = []) {
  const res = await query(env, sql, params);
  return res.rows && res.rows.length > 0 ? res.rows[0] : null;
}

export async function queryAll(env, sql, params = []) {
  const res = await query(env, sql, params);
  return res.rows || [];
}
