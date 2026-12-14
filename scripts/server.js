/**
 * 《星布谷地》种星工作台（petit-planet-starfarm）—— 零依赖本地静态预览服务器
 *
 * 特性：
 * - 零外部 npm 依赖，Node.js 原生运行，24h 挂机内存占用 < 25MB
 * - data/*.json 自动下发 no-store 防缓存头：本地修改 JSON 无需重启服务，朋友刷新网页 0 秒生效
 * - 严格路径防穿越校验 + 基础安全响应头
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');

const PORT = parseInt(process.env.PORT || '8765', 10);
const HOST = process.env.HOST || '0.0.0.0';
const ROOT = path.resolve(__dirname, '..');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css':  'text/css; charset=utf-8',
  '.js':   'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg':  'image/svg+xml',
  '.png':  'image/png',
  '.jpg':  'image/jpeg',
  '.ico':  'image/x-icon',
};

const server = http.createServer((req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Method Not Allowed');
  }

  let urlPath = '/';
  try {
    urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
  } catch (_) {
    res.writeHead(400);
    return res.end('Bad Request');
  }

  if (urlPath === '/') urlPath = '/index.html';

  // 禁止访问隐藏文件（如 .git）、scripts 目录、服务器脚本与仓库说明文档
  const baseName = path.basename(urlPath).toLowerCase();
  if (urlPath.includes('/.') || urlPath.toLowerCase().startsWith('/scripts/') || baseName === 'server.js' || baseName.endsWith('.bat') || baseName.endsWith('.md') || baseName === 'license') {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Forbidden');
  }

  const filePath = path.resolve(ROOT, '.' + urlPath);
  if (!filePath.startsWith(ROOT + path.sep) && filePath !== ROOT) {
    res.writeHead(403);
    return res.end('Forbidden');
  }

  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('404 Not Found');
    }

    const ext = path.extname(filePath).toLowerCase();
    const isJson = ext === '.json';
    const isAsset = ext === '.png' || ext === '.jpg' || ext === '.svg' || ext === '.ico';
    const headers = {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Content-Length': stat.size,
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'SAMEORIGIN',
      // data/*.json 禁缓存保障热更新，图标强缓存提升访问速度
      'Cache-Control': isJson ? 'no-store, no-cache, must-revalidate, max-age=0' : (isAsset ? 'public, max-age=604800' : 'no-cache'),
    };

    res.writeHead(200, headers);
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(filePath).pipe(res);
  });
});

server.listen(PORT, HOST, () => {
  console.log('====================================================');
  console.log('  🌱 星布谷地 · 种星工作台 (petit-planet-starfarm) 本地服务已启动！');
  console.log(`  本机访问： http://localhost:${PORT}/`);
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const ni of nets[name] || []) {
      if (ni.family === 'IPv4' && !ni.internal) {
        console.log(`  局域网访问：http://${ni.address}:${PORT}/`);
      }
    }
  }
  console.log('  提示：直接修改 data/*.json 无需重启，刷新浏览器即刻生效');
  console.log('====================================================');
});
