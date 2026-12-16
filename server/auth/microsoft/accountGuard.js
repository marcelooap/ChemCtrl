import { AuthError } from '../../errors.js';

/**
 * @param {string} actualId
 * @param {string} allowedAccountId
 */
export function assertAuthorizedMicrosoftAccount(actualId, allowedAccountId) {
  const actual = String(actualId || '').trim().toLowerCase();
  const allowed = String(allowedAccountId || '').trim().toLowerCase();
  if (!actual || !allowed || actual !== allowed) {
    throw new AuthError('microsoft_account_not_allowed', 403);
  }
}
