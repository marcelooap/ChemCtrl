const ALLOWED_METHODS = new Set(['GET', 'HEAD']);

export function buildHealthPayload() {
  return {
    ok: true,
    service: 'chemctrl-api',
    status: 'ok',
  };
}

export default function handler(req, res) {
  const method = String(req?.method || 'GET').toUpperCase();

  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  if (!ALLOWED_METHODS.has(method)) {
    res.setHeader('Allow', 'GET, HEAD');
    res.status(405).json({
      ok: false,
      error: 'method_not_allowed',
    });
    return;
  }

  if (method === 'HEAD') {
    res.status(200).end();
    return;
  }

  res.status(200).json(buildHealthPayload());
}
