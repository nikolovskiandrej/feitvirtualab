// @ts-check
// POST /api/auth/login — see server/auth/handlers.js
import { login } from '../../server/auth/handlers.js';

export function POST(/** @type {Request} */ request) {
  return login(request, process.env);
}
