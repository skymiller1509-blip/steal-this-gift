// Shared test harness: wraps netlify/server/index.mjs in a tiny Node http
// server (in-memory Blobs store, STG_USE_MEMORY=1) and serves public/ so
// jsdom render checks can load the real page and talk to the real API.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

process.env.STG_USE_MEMORY = '1';
const handler = (await import('../netlify/server/index.mjs')).default;

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MIME = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json',
};

export async function startServer(port = 0) {
  const server = http.createServer(async (req, res) => {
    try {
      const url = `http://127.0.0.1:${server.address().port}${req.url}`;
      if (req.url.startsWith('/api/')) {
        const chunks = [];
        for await (const c of req) chunks.push(c);
        const body = Buffer.concat(chunks).toString();
        const request = new Request(url, {
          method: req.method,
          headers: { 'content-type': req.headers['content-type'] || 'application/json' },
          body: body ? body : undefined,
        });
        const response = await handler(request, {});
        res.writeHead(response.status, {
          'content-type': response.headers.get('content-type') || 'application/json',
        });
        res.end(await response.text());
        return;
      }
      let p = req.url.split('?')[0];
      if (p === '/') p = '/index.html';
      const file = path.join(root, 'public', decodeURIComponent(p));
      if (!file.startsWith(path.join(root, 'public'))) {
        res.writeHead(403);
        res.end();
        return;
      }
      try {
        const data = await readFile(file);
        res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' });
        res.end(data);
      } catch {
        res.writeHead(404);
        res.end('not found');
      }
    } catch (e) {
      console.error(e);
      res.writeHead(500);
      res.end(String(e));
    }
  });
  await new Promise((r) => server.listen(port, '127.0.0.1', r));
  const actual = server.address().port;
  return {
    server,
    base: `http://127.0.0.1:${actual}`,
    close: () => new Promise((r) => server.close(r)),
  };
}
