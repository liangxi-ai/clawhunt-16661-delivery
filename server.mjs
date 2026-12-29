import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { performance } from 'node:perf_hooks';
import { Lobby } from './lib/lobby.mjs';

const files = new Map([
  ...['index.html', 'style.css', 'app.mjs', 'rules.mjs', 'flight.mjs', 'spline3d.mjs', 'meshes3d.mjs',
    'world3d.mjs', 'shaders.mjs', 'surfaces.mjs', 'effects3d.mjs', 'webgl2.mjs', 'canvas2d.mjs', 'audio.mjs'].map(name => ['/' + name, 'public/' + name]),
  ...['pin.svg', 'vo_start.mp3', 'vo_boost.mp3', 'vo_combo.mp3', 'vo_lead.mp3', 'vo_win.mp3'].map(name => ['/assets/' + name, 'assets/' + name])
]);
const mime = { html: 'text/html; charset=utf-8', mjs: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8',
  svg: 'image/svg+xml', mp3: 'audio/mpeg' };
const validId = id => typeof id === 'string' && /^[0-9a-f]{32}$/.test(id);

export function createServer(lobby = new Lobby(), now = () => Math.floor(performance.now())) {
  const server = http.createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    const end = code => res.writeHead(code).end();
    let url;
    try { url = new URL(req.url, 'http://localhost'); } catch { return end(400); }
    if (req.headers['sec-fetch-site'] === 'cross-site' && (req.method === 'POST' || url.pathname === '/events')) return end(403);
    if (req.method === 'GET' && url.pathname === '/events') {
      const id = url.searchParams.get('id');
      if (!validId(id)) return end(400);
      if (lobby.clients.get(id)?.send) return end(409);
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'X-Accel-Buffering': 'no' });
      res.write('retry: 800\n\n');
      lobby.connect(id, message => {
        if (res.writableLength > 262144) return res.destroy();
        res.write(`data: ${JSON.stringify(message)}\n\n`);
      }, now());
      const heartbeat = setInterval(() => res.write(': alive\n\n'), 8000);
      res.on('close', () => {
        clearInterval(heartbeat);
        lobby.disconnect(id, now());
      });
      return;
    }
    if (req.method === 'POST' && url.pathname === '/action') {
      if (req.headers['content-type'] !== 'application/json') return end(415);
      let text = '';
      for await (const chunk of req) {
        text += chunk;
        if (text.length > 512) return end(413);
      }
      let data;
      try { data = JSON.parse(text); } catch { return end(400); }
      if (!validId(data?.id) || !lobby.clients.get(data.id)?.send) return end(400);
      lobby.action(data.id, data, now());
      return end(204);
    }
    const file = files.get(url.pathname === '/' ? '/index.html' : url.pathname);
    if (req.method !== 'GET' || !file) return end(404);
    try {
      const bytes = await readFile(new URL(file, import.meta.url));
      res.setHeader('Content-Type', mime[file.split('.').at(-1)]);
      res.end(bytes);
    } catch { end(404); }
  });
  const timer = setInterval(() => lobby.tick(now()), 50);
  server.once('close', () => clearInterval(timer));
  return server;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const host = process.argv[2] || '127.0.0.1';
  const port = Number(process.argv[3] || 8080);
  createServer().listen(port, host, () => console.log(`暮海疾风 · APEX HORIZON · http://${host}:${port}`));
}
