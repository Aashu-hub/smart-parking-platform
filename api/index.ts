// Vercel Serverless Function Entry Point
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createRequestHandler } from '../apps/api/src/app.ts';

const { handler } = createRequestHandler();

export default function vercelHandler(req: IncomingMessage, res: ServerResponse) {
  return handler(req, res);
}
