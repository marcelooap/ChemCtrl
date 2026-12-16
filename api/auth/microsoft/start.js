import { handleMicrosoftStart } from '../../../server/auth/microsoft/handlers.js';

export default async function handler(req, res) {
  await handleMicrosoftStart(req, res);
}
