// Simple static server + file-tree API for the LifestyleAfrican project preview.
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const PROJECT_DIR = path.join(ROOT, 'LifestyleAfrican_Starter');
const PUBLIC = __dirname;
const PORT = process.env.PORT || 3000;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.md': 'text/markdown; charset=utf-8',
};

const MAX_FILE_SIZE = 512 * 1024; // don't serve giant binaries as text

function walk(dir, base) {
  const out = [];
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries) {
    const full = path.join(dir, e.name);
    const rel = base ? `${base}/${e.name}` : e.name;
    if (e.isDirectory()) {
      out.push({ name: e.name, path: rel, type: 'dir', children: walk(full, rel) });
    } else {
      let size = 0;
      try { size = fs.statSync(full).size; } catch {}
      out.push({ name: e.name, path: rel, type: 'file', size });
    }
  }
  // dirs first, then files, alphabetical
  out.sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === 'dir' ? -1 : 1));
  return out;
}

function sendJSON(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = decodeURIComponent(url.pathname);

  // ---- API ----
  if (pathname === '/api/tree') {
    return sendJSON(res, 200, { root: 'LifestyleAfrican_Starter', tree: walk(PROJECT_DIR, '') });
  }

  if (pathname === '/api/file') {
    const rel = url.searchParams.get('path') || '';
    // prevent path traversal
    const full = path.resolve(PROJECT_DIR, rel);
    if (!full.startsWith(PROJECT_DIR + path.sep) && full !== PROJECT_DIR) {
      return sendJSON(res, 403, { error: 'forbidden' });
    }
    try {
      const st = fs.statSync(full);
      if (st.isDirectory()) return sendJSON(res, 400, { error: 'is a directory' });
      if (st.size > MAX_FILE_SIZE) return sendJSON(res, 413, { error: 'file too large' });
      const content = fs.readFileSync(full, 'utf8');
      return sendJSON(res, 200, { path: rel, size: st.size, content });
    } catch {
      return sendJSON(res, 404, { error: 'not found' });
    }
  }

  // ---- static ----
  // /game/* serves the playable prototype from repo /game folder
  let base = PUBLIC;
  let rel = pathname === '/' ? '/index.html' : pathname;
  if (pathname === '/game' || pathname.startsWith('/game/')) {
    base = path.join(ROOT, 'game');
    rel = pathname === '/game' ? '/index.html' : pathname.slice('/game'.length);
    if (rel === '' || rel === '/') rel = '/index.html';
  }
  const full = path.resolve(base, '.' + rel);
  if (!full.startsWith(base + path.sep) && full !== base) {
    res.writeHead(403); return res.end('forbidden');
  }
  fs.readFile(full, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      return res.end('not found');
    }
    const ext = path.extname(full).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    res.end(data);
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Preview server on http://0.0.0.0:${PORT}`);
});