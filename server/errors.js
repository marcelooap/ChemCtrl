export class AuthError extends Error {
  /**
   * @param {string} code
   * @param {number} status
   */
  constructor(code, status = 400) {
    super(code);
    this.name = 'AuthError';
    this.code = code;
    this.status = status;
  }
}

export class AuthConfigError extends AuthError {
  /**
   * @param {string} code
   */
  constructor(code = 'configuration_unavailable') {
    super(code, 503);
    this.name = 'AuthConfigError';
  }
}
