import { handleMicrosoftLogout } from '../../../server/auth/microsoft/handlers.js';

export default async function handler(req, res) {
  await handleMicrosoftLogout(req, res);
}
