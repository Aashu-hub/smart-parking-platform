// Vercel Serverless Function Entry Point (Canonical api/index.js)
import { createRequestHandler } from '../lib/apps/api/src/app.js';
import { PORTALS } from '../lib/portals.js';

let cachedHandler = null;

function getHandler() {
  if (!cachedHandler) {
    cachedHandler = createRequestHandler().handler;
  }
  return cachedHandler;
}

export default async function vercelHandler(req, res) {
  try {
    const rawUrl = req.url || '/';
    const urlPath = rawUrl.split('?')[0];
    if (
      req.method === 'GET' &&
      (urlPath === '/' || urlPath === '/api' || urlPath === '/commuter' || urlPath === '/guard' || urlPath === '/admin')
    ) {
      const html =
        urlPath === '/guard'
          ? PORTALS.guard
          : urlPath === '/admin'
            ? PORTALS.admin
            : PORTALS.commuter;
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
      return;
    }
    const handler = getHandler();
    return await handler(req, res);
  } catch (err) {
    res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ success: false, error: String(err?.stack || err) }));
  }
}
