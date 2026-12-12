// 极简静态服务器：为 dist/ 提供带强缓存的资源服务。
//  - /assets/*  内容哈希文件名 → 长缓存 + ETag，命中 IF-None-Match 回 304（正文 0 字节）
//  - 其余路径   回 index.html（SPA 深链），HTML 不缓存
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join, normalize, extname } from 'node:path';

const root = join(dirname(dirname(fileURLToPath(import.meta.url))), 'dist');
const PORT = Number(process.env.PORT || 8123);

const MIME = {
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

function safeJoin(base, p) {
  const n = normalize(p).replace(/^(\.\.[/\\])+/, '');
  return join(base, n);
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x');
    let pathname = decodeURIComponent(url.pathname);

    if (pathname.startsWith('/assets/') || pathname === '/manifest.json') {
      const file = safeJoin(root, pathname);
      let body;
      try {
        body = await readFile(file);
      } catch {
        res.writeHead(404); res.end('not found'); return;
      }
      const etag = `"${file.split('/').pop()}-${body.length}"`;
      const headers = {
        'Content-Type': MIME[extname(file)] || 'application/octet-stream',
        'ETag': etag,
        'Cache-Control': 'public, max-age=31536000, immutable',
      };
      if (req.headers['if-none-match'] === etag) {
        res.writeHead(304, headers); res.end(); return;
      }
      res.writeHead(200, { ...headers, 'Content-Length': body.length });
      res.end(body);
      return;
    }

    // SPA 兜底
    const file = join(root, 'index.html');
    const body = await readFile(file);
    res.writeHead(200, {
      'Content-Type': MIME['.html'],
      'Cache-Control': 'no-cache',
      'Content-Length': body.length,
    });
    res.end(body);
  } catch (e) {
    res.writeHead(500); res.end('server error: ' + e.message);
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`serving dist/ on http://127.0.0.1:${PORT}`);
});
