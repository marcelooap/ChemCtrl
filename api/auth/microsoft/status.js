import { handleMicrosoftStatus } from '../../../server/auth/microsoft/handlers.js';

export default async function handler(req, res) {
  await handleMicrosoftStatus(req, res);
}
