// Vercel Serverless Function Entry Point (Canonical api/index.js)
import { createRequestHandler } from '../lib/apps/api/src/app.js';
import { PORTALS } from '../lib/portals.js';

const { handler } = createRequestHandler();

export default async function vercelHandler(req, res) {
  try {
    const urlPath = (req.url || '/').split('?')[0];
    if (req.method === 'GET' && (urlPath === '/' || urlPath === '/commuter' || urlPath === '/guard' || urlPath === '/admin')) {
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
    return await handler(req, res);
  } catch (err) {
    res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ success: false, error: String(err?.stack || err) }));
  }
}
