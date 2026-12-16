import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');

describe('Microsoft admin UI sources', () => {
  it('keeps the configuration card free of token storage', () => {
    const api = readFileSync(resolve(root, 'src/modules/painel/lib/microsoftAuthApi.js'), 'utf8');
    const card = readFileSync(resolve(root, 'src/modules/painel/components/configuracao/MicrosoftConnectionCard.jsx'), 'utf8');
    const page = readFileSync(resolve(root, 'src/modules/painel/pages/configuracao/Configuracao.jsx'), 'utf8');

    assert.match(page, /MicrosoftConnectionCard/);
    assert.match(page, /isAdminUser/);
    assert.match(api, /\/api\/auth\/microsoft\/status/);
    assert.match(api, /\/api\/auth\/microsoft\/start/);
    assert.match(api, /\/api\/auth\/microsoft\/logout/);
    assert.equal(api.includes('localStorage'), false);
    assert.equal(card.includes('localStorage'), false);
    assert.equal(card.includes('access_token'), false);
    assert.equal(card.includes('refresh_token'), false);
  });
});
