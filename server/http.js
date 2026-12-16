const STATE_COOKIE = 'chemctrl_ms_oauth_state';

/**
 * @param {import('http').IncomingMessage} req
 * @returns {string}
 */
export function readMethod(req) {
  return String(req?.method || 'GET').toUpperCase();
}

/**
 * @param {import('http').IncomingMessage} req
 * @returns {URL}
 */
export function getRequestUrl(req) {
  const hostHeader = req?.headers?.['x-forwarded-host'] || req?.headers?.host || 'localhost';
  const host = Array.isArray(hostHeader) ? hostHeader[0] : hostHeader;
  const protoHeader = req?.headers?.['x-forwarded-proto'] || 'https';
  const proto = Array.isArray(protoHeader) ? protoHeader[0] : protoHeader;
  return new URL(req?.url || '/', `${proto}://${host}`);
}

/**
 * @param {import('http').IncomingMessage} req
 * @returns {string}
 */
export function readSessionId(req) {
  const header = req?.headers?.['x-session-id'];
  const value = Array.isArray(header) ? header[0] : header;
  return typeof value === 'string' ? value.trim() : '';
}

/**
 * @param {import('http').IncomingMessage} req
 * @param {string} name
 * @returns {string}
 */
export function readCookie(req, name) {
  const header = req?.headers?.cookie;
  const raw = Array.isArray(header) ? header.join(';') : header;
  if (!raw || typeof raw !== 'string') return '';

  for (const part of raw.split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    const key = part.slice(0, index).trim();
    if (key !== name) continue;
    return decodeURIComponent(part.slice(index + 1).trim());
  }

  return '';
}

/**
 * @param {string} value
 * @param {{ maxAgeSec: number, secure: boolean }} options
 * @returns {string}
 */
export function buildStateCookie(value, options) {
  const parts = [
    `${STATE_COOKIE}=${encodeURIComponent(value)}`,
    'Path=/api/auth/microsoft',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${options.maxAgeSec}`,
  ];
  if (options.secure) parts.push('Secure');
  return parts.join('; ');
}

/**
 * @param {boolean} secure
 * @returns {string}
 */
export function clearStateCookie(secure) {
  const parts = [
    `${STATE_COOKIE}=`,
    'Path=/api/auth/microsoft',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=0',
  ];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

export function getStateCookieName() {
  return STATE_COOKIE;
}

/**
 * @param {import('http').ServerResponse} res
 */
export function applyNoStore(res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
}

/**
 * @param {import('http').ServerResponse} res
 * @param {number} status
 * @param {Record<string, unknown>} payload
 */
export function sendJson(res, status, payload) {
  applyNoStore(res);
  res.status(status).json(payload);
}

/**
 * @param {import('http').ServerResponse} res
 * @param {string} location
 */
export function redirect(res, location) {
  res.setHeader('Cache-Control', 'no-store');
  res.status(302).setHeader('Location', location);
  res.end();
}

/**
 * @param {import('http').ServerResponse} res
 * @param {string} allow
 */
export function sendMethodNotAllowed(res, allow) {
  res.setHeader('Allow', allow);
  sendJson(res, 405, { ok: false, error: 'method_not_allowed' });
}
