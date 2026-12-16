/**
 * Rotas da autenticação Microsoft no BFF.
 */
export const MICROSOFT_AUTH_ROUTES = Object.freeze({
  start: '/api/auth/microsoft/start',
  callback: '/api/auth/microsoft/callback',
  status: '/api/auth/microsoft/status',
  logout: '/api/auth/microsoft/logout',
});

export const MICROSOFT_AUTH_HANDLER_FILES = Object.freeze([
  'api/auth/microsoft/start.js',
  'api/auth/microsoft/callback.js',
  'api/auth/microsoft/status.js',
  'api/auth/microsoft/logout.js',
]);
