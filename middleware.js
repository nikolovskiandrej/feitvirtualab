// @ts-check
// Vercel Routing Middleware: runs before every request of the deployment (pages, assets, functions) and lets it through
// only with a valid session — see server/auth/gate.js.
import { next } from '@vercel/functions';
import { gate } from './server/auth/gate.js';

export default function middleware(/** @type {Request} */ request) {
  return gate(request, process.env, next);
}
