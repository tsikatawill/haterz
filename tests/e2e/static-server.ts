import { createServer, type Server } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { PREVIEW_HEADERS } from '../../vite.config';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.m4a': 'audio/mp4',
  '.webmanifest': 'application/manifest+json',
  '.txt': 'text/plain; charset=utf-8',
};

/**
 * Serves `root()` (switchable between builds) on one origin, R34 headers on HTML, like the deployed site.
 * Cache-Control defaults to GitHub Pages' `max-age=600`, so an update can hit the browser's HTTP cache.
 */
export function staticServer(root: () => string, port: number, cacheControl = 'max-age=600'): Promise<Server> {
  const server = createServer(async (req, res) => {
    const path = new URL(req.url ?? '/', 'http://x').pathname;
    const rel = normalize(path === '/' ? '/index.html' : path);
    try {
      const body = await readFile(join(root(), rel));
      const type = TYPES[extname(rel)] ?? 'application/octet-stream';
      res.writeHead(200, { 'Content-Type': type, 'Cache-Control': cacheControl, ...(type.startsWith('text/html') ? PREVIEW_HEADERS : {}) });
      res.end(body);
    } catch {
      res.writeHead(404).end();
    }
  });
  return new Promise((ok) => server.listen(port, () => ok(server)));
}
