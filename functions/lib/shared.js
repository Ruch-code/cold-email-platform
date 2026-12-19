const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY;

function corsHeaders() {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  };
}

/** AWS-lambda-style response for Netlify function compatibility. */
function json(body, status = 200) {
  return {
    statusCode: status,
    headers: { 'Content-Type': 'application/json', ...corsHeaders() },
    body: JSON.stringify(body),
  };
}

function error(msg, status = 400) {
  return json({ error: msg }, status);
}

function getSupabase() {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) return null;
  if (!global.__supabase) global.__supabase = require('@supabase/supabase-js').createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  return global.__supabase;
}

const crypto = require('crypto');

function bearer(event) {
  const h = event.headers?.authorization || event.headers?.Authorization || '';
  return h.startsWith('Bearer ') ? h.slice(7).trim() : '';
}

/**
 * Verify the caller is a signed-in Supabase user whose access request is approved.
 * Returns { user } on success or { response } with a 401/403 to send back.
 */
async function requireUser(event) {
  const supabase = getSupabase();
  if (!supabase) return { response: error('Authentication is not configured on the server', 503) };
  const token = bearer(event);
  if (!token) return { response: error('Sign in required', 401) };
  const { data, error: err } = await supabase.auth.getUser(token);
  if (err || !data?.user) return { response: error('Session expired, please sign in again', 401) };
  const { data: reqRow } = await supabase
    .from('access_requests').select('status')
    .eq('email', data.user.email)
    .order('created_at', { ascending: false }).limit(1).maybeSingle();
  if (!reqRow || reqRow.status !== 'approved') return { response: error('Access not approved', 403) };
  return { user: data.user };
}

/** Wrap a handler so it only runs for signed-in, approved users. */
function withAuth(handler) {
  return async (event, context) => {
    if (event.httpMethod === 'OPTIONS') return json({});
    const { user, response } = await requireUser(event);
    if (response) return response;
    event.user = user;
    return handler(event, context);
  };
}

/* ---------- Admin tokens (HMAC-signed, expire after 8 hours) ---------- */
const ADMIN_TTL_MS = 8 * 60 * 60 * 1000;
function adminSecret() {
  return process.env.ADMIN_TOKEN_SECRET || process.env.ADMIN_PASSWORD || '';
}
function signAdminToken(username) {
  const payload = Buffer.from(JSON.stringify({ u: username, exp: Date.now() + ADMIN_TTL_MS })).toString('base64url');
  const sig = crypto.createHmac('sha256', adminSecret()).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}
function verifyAdminToken(event) {
  const secret = adminSecret();
  const token = bearer(event);
  if (!secret || !token.includes('.')) return false;
  const [payload, sig] = token.split('.');
  const expected = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return false;
  try { return JSON.parse(Buffer.from(payload, 'base64url').toString()).exp > Date.now(); } catch { return false; }
}
function safeEqual(a, b) {
  const x = crypto.createHash('sha256').update(String(a)).digest();
  const y = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(x, y);
}

module.exports = { corsHeaders, json, error, getSupabase, requireUser, withAuth, signAdminToken, verifyAdminToken, safeEqual };
