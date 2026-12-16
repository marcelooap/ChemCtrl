const SECRET_PATTERN =
  /(access_token|refresh_token|client_secret|code_verifier|id_token|authorization|bearer\s+[a-z0-9._-]+)/gi;

/**
 * @param {unknown} value
 * @returns {string}
 */
export function redactSecrets(value) {
  return String(value ?? '').replace(SECRET_PATTERN, '[redacted]');
}

/**
 * @param {string} event
 * @param {string} [code]
 */
export function logAuthEvent(event, code = '') {
  const suffix = code ? ` ${redactSecrets(code)}` : '';
  console.error(`[microsoft-auth] ${redactSecrets(event)}${suffix}`);
}
