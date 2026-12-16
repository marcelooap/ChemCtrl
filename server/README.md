# Backend ChemCtrl

Funções serverless da Vercel ficam em `/api`.
Código compartilhado do BFF fica em `/server` para não virar rota HTTP.

`GET /api/health` permanece o endpoint de saúde.

A autenticação Microsoft usa Authorization Code + PKCE no servidor:

- `POST /api/auth/microsoft/start`
- `GET /api/auth/microsoft/callback`
- `GET /api/auth/microsoft/status`
- `POST /api/auth/microsoft/logout`

Os tokens ficam criptografados no Upstash e nunca são enviados ao frontend.
Esses endpoints exigem sessão válida do ChemCtrl e perfil Administrador, exceto o callback, que valida `state` de uso único e a conta Microsoft autorizada.
