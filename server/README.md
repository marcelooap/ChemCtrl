# Backend ChemCtrl

Funções serverless da Vercel ficam em `/api`.
Código compartilhado do BFF fica em `/server` para não virar rota HTTP.

Nesta etapa existe apenas `GET /api/health`.
As rotas Microsoft estão reservadas em `server/auth/microsoft/routes.js` e ainda não possuem handlers.
