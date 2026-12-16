// @ts-check
// POST /api/auth/logout — see server/auth/handlers.js
import { logout } from '../../server/auth/handlers.js';

export function POST(/** @type {Request} */ request) {
  return logout(request);
}
