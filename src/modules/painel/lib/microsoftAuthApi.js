import { getSessionId } from '@industrializacao/api/rpcClient';

const JSON_HEADERS = {
  Accept: 'application/json',
};

function sessionHeaders() {
  const sessionId = getSessionId();
  return sessionId ? { ...JSON_HEADERS, 'x-session-id': sessionId } : { ...JSON_HEADERS };
}

async function readJson(response) {
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const error = new Error(payload?.error || 'microsoft_auth_failed');
    error.status = response.status;
    error.code = payload?.error || 'microsoft_auth_failed';
    throw error;
  }
  return payload;
}

export async function fetchMicrosoftAuthStatus() {
  const response = await fetch('/api/auth/microsoft/status', {
    method: 'GET',
    credentials: 'same-origin',
    headers: sessionHeaders(),
  });
  return readJson(response);
}

export async function startMicrosoftAuth() {
  const response = await fetch('/api/auth/microsoft/start', {
    method: 'POST',
    credentials: 'same-origin',
    headers: sessionHeaders(),
  });
  return readJson(response);
}

export async function disconnectMicrosoftAuth() {
  const response = await fetch('/api/auth/microsoft/logout', {
    method: 'POST',
    credentials: 'same-origin',
    headers: sessionHeaders(),
  });
  return readJson(response);
}
