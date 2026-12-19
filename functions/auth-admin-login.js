const { json, error, signAdminToken, safeEqual } = require('./lib/shared');

/**
 * Admin Login
 * POST /api/auth/admin-login
 * body: { username, password }
 * 
 * Credentials from env vars: ADMIN_USERNAME, ADMIN_PASSWORD (required, no defaults)
 */
exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') return json({});
  if (event.httpMethod !== 'POST') return error('Method not allowed', 405);

  const adminUser = process.env.ADMIN_USERNAME;
  const adminPass = process.env.ADMIN_PASSWORD;
  if (!adminUser || !adminPass) return error('Admin login is disabled: set ADMIN_USERNAME and ADMIN_PASSWORD', 503);

  let body;
  try { body = JSON.parse(event.body || '{}'); }
  catch { return error('Invalid JSON'); }

  const { username, password } = body;
  if (!username || !password) return error('Username and password required');

  if (!safeEqual(username, adminUser) || !safeEqual(password, adminPass)) {
    return error('Invalid credentials', 401);
  }

  const token = signAdminToken(username);
  
  return json({ 
    admin: { username, role: 'admin' }, 
    token,
    message: 'Admin login successful'
  });
};