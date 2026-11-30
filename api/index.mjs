// Vercel Serverless Function Entry Point (Pure ESM .mjs — works on Node 20/22/24)
import { createRequestHandler } from './_dist/apps/api/src/app.mjs';

const { handler } = createRequestHandler();

export default function vercelHandler(req, res) {
  return handler(req, res);
}
