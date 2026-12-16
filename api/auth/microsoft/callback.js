import { handleMicrosoftCallback } from '../../../server/auth/microsoft/handlers.js';

export default async function handler(req, res) {
  await handleMicrosoftCallback(req, res);
}
