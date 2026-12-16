// @ts-check
// GET /api/auth/session — see server/auth/handlers.js
import { session } from '../../server/auth/handlers.js';

export function GET(/** @type {Request} */ request) {
  return session(request, process.env);
}
