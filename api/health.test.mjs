import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import handler, { buildHealthPayload } from './health.js';
import {
  MICROSOFT_AUTH_HANDLER_FILES,
  MICROSOFT_AUTH_ROUTES,
} from '../server/auth/microsoft/routes.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function createResponse() {
  return {
    statusCode: 200,
    headers: {},
    body: undefined,
    ended: false,
    setHeader(name, value) {
      this.headers[name] = value;
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      this.ended = true;
      return this;
    },
    end() {
      this.ended = true;
      return this;
    },
  };
}

function matchesSpaRewrite(pathname, source) {
  const pattern = source.startsWith('/') ? `^${source}$` : `^/${source}$`;
  return new RegExp(pattern).test(pathname);
}

describe('GET /api/health', () => {
  it('returns a simple JSON payload for GET', () => {
    const res = createResponse();
    handler({ method: 'GET' }, res);

    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body, {
      ok: true,
      service: 'chemctrl-api',
      status: 'ok',
    });
    assert.equal(res.headers['Cache-Control'], 'no-store');
    assert.match(res.headers['Content-Type'], /application\/json/);
  });

  it('accepts HEAD without a body', () => {
    const res = createResponse();
    handler({ method: 'HEAD' }, res);

    assert.equal(res.statusCode, 200);
    assert.equal(res.body, undefined);
    assert.equal(res.ended, true);
  });

  it('rejects unsupported methods', () => {
    const res = createResponse();
    handler({ method: 'POST' }, res);

    assert.equal(res.statusCode, 405);
    assert.equal(res.headers.Allow, 'GET, HEAD');
    assert.deepEqual(res.body, {
      ok: false,
      error: 'method_not_allowed',
    });
  });

  it('does not expose secrets or Microsoft credentials', () => {
    const payload = JSON.stringify(buildHealthPayload());
    assert.equal(payload.includes('secret'), false);
    assert.equal(payload.includes('token'), false);
    assert.equal(payload.includes('VITE_'), false);
    assert.equal(payload.includes('microsoft'), false);
  });
});

describe('Vercel routing for API and SPA', () => {
  const vercel = JSON.parse(readFileSync(resolve(root, 'vercel.json'), 'utf8'));
  const spaRewrite = vercel.rewrites.find((rule) => rule.destination === '/index.html');

  it('keeps a SPA fallback rewrite', () => {
    assert.ok(spaRewrite);
    assert.equal(spaRewrite.destination, '/index.html');
  });

  it('does not rewrite API routes to the SPA', () => {
    for (const pathname of ['/api', '/api/health', '/api/auth/microsoft/callback']) {
      assert.equal(
        matchesSpaRewrite(pathname, spaRewrite.source),
        false,
        `${pathname} must reach a Vercel Function`,
      );
    }
  });

  it('still rewrites ChemCtrl SPA routes to index.html', () => {
    for (const pathname of ['/', '/login', '/painel/home', '/chemflow/estoque', '/filtracao']) {
      assert.equal(
        matchesSpaRewrite(pathname, spaRewrite.source),
        true,
        `${pathname} must keep the SPA fallback`,
      );
    }
  });

  it('does not rewrite Vite hashed assets', () => {
    assert.equal(matchesSpaRewrite('/assets/index.js', spaRewrite.source), false);
  });

  it('disables caching for API responses', () => {
    const apiHeaders = vercel.headers.find((rule) => rule.source === '/api/(.*)');
    assert.ok(apiHeaders);
    assert.deepEqual(apiHeaders.headers, [
      { key: 'Cache-Control', value: 'no-store' },
    ]);
  });
});

describe('Service Worker API bypass', () => {
  const sw = readFileSync(resolve(root, 'public/sw.js'), 'utf8');

  it('lets /api requests reach the network without SW cache', () => {
    assert.match(sw, /url\.pathname === '\/api'/);
    assert.match(sw, /url\.pathname\.startsWith\('\/api\/'\)/);
    const fetchHandler = sw.slice(sw.indexOf("self.addEventListener('fetch'"));
    const apiBypassIndex = fetchHandler.indexOf("url.pathname.startsWith('/api/')");
    const navigateIndex = fetchHandler.indexOf("request.mode === 'navigate'");
    assert.ok(apiBypassIndex >= 0);
    assert.ok(navigateIndex > apiBypassIndex);
  });
});

describe('Microsoft auth structure without OAuth handlers', () => {
  it('reserves future Microsoft routes without creating the endpoints yet', () => {
    assert.equal(MICROSOFT_AUTH_ROUTES.callback, '/api/auth/microsoft/callback');
    assert.equal(existsSync(resolve(root, 'api/auth/microsoft/.gitkeep')), true);

    for (const relativePath of MICROSOFT_AUTH_HANDLER_FILES) {
      assert.equal(
        existsSync(resolve(root, relativePath)),
        false,
        `${relativePath} must not exist in this stage`,
      );
    }
  });

  it('does not introduce Microsoft secrets in frontend env files', () => {
    const example = readFileSync(resolve(root, '.env.example'), 'utf8');
    assert.equal(/VITE_.*MICROSOFT/i.test(example), false);
    assert.equal(/CLIENT_SECRET/i.test(example), false);
  });
});
