import { createServer } from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import type { Handler } from './handlers/app.ts';
import { SECURITY_HEADERS } from './handlers/respond.ts';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
};

/** Resolves a URL path to a file inside `root`, or null when it escapes the root. */
export function resolveStaticPath(root: string, urlPath: string): string | null {
  let p: string;
  try {
    p = decodeURIComponent(urlPath);
  } catch {
    return null;
  }
  if (p.includes('\0') || p.includes('\\')) return null;
  const full = normalize(join(root, p));
  return full === root || full.startsWith(root + sep) ? full : null;
}

async function serveStatic(root: string, pathname: string): Promise<Response> {
  const target = resolveStaticPath(root, pathname);
  if (!target) return new Response('Bad request', { status: 400 });
  const candidates = [target, join(target, 'index.html')];
  for (const file of candidates) {
    try {
      if (!(await stat(file)).isFile()) continue;
      const body = await readFile(file);
      const ext = extname(file).toLowerCase();
      return new Response(body, {
        status: 200,
        headers: {
          'content-type': TYPES[ext] ?? 'application/octet-stream',
          'cache-control': pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
        },
      });
    } catch {
      // try the next candidate
    }
  }
  // Single-page app: extensionless routes fall back to index.html.
  if (!extname(pathname)) {
    try {
      return new Response(await readFile(join(root, 'index.html')), { status: 200, headers: { 'content-type': TYPES['.html']!, 'cache-control': 'no-cache' } });
    } catch {
      return new Response('Frontend not built. Run `npm run build` first.', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } });
    }
  }
  return new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } });
}

export interface AppServerOptions {
  api: Handler;
  staticDir: string;
}

/** Plain Node HTTP server: /api/* goes to the API router, everything else is served from `staticDir`. */
export function createAppServer(opts: AppServerOptions): Server {
  const root = normalize(opts.staticDir);
  return createServer(async (req: IncomingMessage, res: ServerResponse) => {
    let response: Response;
    try {
      const host = req.headers.host ?? 'localhost';
      const url = new URL(req.url ?? '/', `http://${host}`);
      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers.set(k, v);
      const request = new Request(url, { method: req.method ?? 'GET', headers });
      if (url.pathname.startsWith('/api/')) response = await opts.api(request);
      else if (req.method === 'GET' || req.method === 'HEAD') response = await serveStatic(root, url.pathname);
      else response = new Response('Method not allowed', { status: 405, headers: { allow: 'GET, HEAD' } });
    } catch {
      response = new Response('Bad request', { status: 400 });
    }
    const out: Record<string, string> = { ...SECURITY_HEADERS };
    response.headers.forEach((v, k) => (out[k] = v));
    res.writeHead(response.status, out);
    if (req.method === 'HEAD') return void res.end();
    res.end(Buffer.from(await response.arrayBuffer()));
  });
}
