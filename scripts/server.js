/**
 * 《星布谷地》种星工作台（petit-planet-starfarm）—— 零依赖本地静态预览服务器
 *
 * 特性：
 * - 零外部 npm 依赖，Node.js 原生运行，支持 gzip 压缩与 ETag 304 缓存校验
 * - 文本资源（HTML/CSS/JS/JSON）使用 no-cache + ETag：修改即刻生效，未修改 0ms 复用
 * - 图片资源（PNG/JPG/WebP/SVG/ICO）强缓存提升加载速度
 * - 严格路径防穿越校验 + 基础安全响应头
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const zlib = require('zlib');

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
  '.webp': 'image/webp',
  '.ico':  'image/x-icon',
};

const COMPRESSIBLE = new Set(['.html', '.css', '.js', '.json', '.svg']);
const ASSET_EXTS = new Set(['.png', '.jpg', '.webp', '.svg', '.ico']);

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

  // 禁止访问隐藏文件（如 .git）、scripts/tests 目录、服务器脚本与仓库说明文档
  const baseName = path.basename(urlPath).toLowerCase();
  const lowerUrl = urlPath.toLowerCase();
  if (urlPath.includes('/.') || lowerUrl.startsWith('/scripts/') || lowerUrl.startsWith('/tests/') || baseName === 'server.js' || baseName.endsWith('.bat') || baseName.endsWith('.md') || baseName === 'license') {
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
    const isAsset = ASSET_EXTS.has(ext);
    const etag = `W/"${stat.size}-${Math.trunc(stat.mtimeMs)}"`;
    const cacheControl = isAsset ? 'public, max-age=604800' : 'no-cache';

    const headers = {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'ETag': etag,
      'Cache-Control': cacheControl,
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'SAMEORIGIN',
    };

    const acceptEnc = String(req.headers['accept-encoding'] || '');
    const canCompress = COMPRESSIBLE.has(ext) && stat.size > 512;
    const useBrotli = canCompress && /\bbr\b/i.test(acceptEnc) && typeof zlib.createBrotliCompress === 'function';
    const useGzip = canCompress && !useBrotli && /\bgzip\b/i.test(acceptEnc);
    if (COMPRESSIBLE.has(ext)) headers['Vary'] = 'Accept-Encoding';

    if (req.headers['if-none-match'] === etag) {
      res.writeHead(304, { 'ETag': etag, 'Cache-Control': cacheControl });
      return res.end();
    }

    if (useBrotli) {
      headers['Content-Encoding'] = 'br';
      res.writeHead(200, headers);
      if (req.method === 'HEAD') return res.end();
      const raw = fs.createReadStream(filePath);
      const br = zlib.createBrotliCompress({ params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5 } });
      raw.on('error', () => res.destroy());
      br.on('error', () => res.destroy());
      return raw.pipe(br).pipe(res);
    }

    if (useGzip) {
      headers['Content-Encoding'] = 'gzip';
      res.writeHead(200, headers);
      if (req.method === 'HEAD') return res.end();
      const raw = fs.createReadStream(filePath);
      const gz = zlib.createGzip({ level: 6 });
      raw.on('error', () => res.destroy());
      gz.on('error', () => res.destroy());
      return raw.pipe(gz).pipe(res);
    }

    headers['Content-Length'] = stat.size;
    res.writeHead(200, headers);
    if (req.method === 'HEAD') return res.end();
    const raw = fs.createReadStream(filePath);
    raw.on('error', () => res.destroy());
    raw.pipe(res);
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
  console.log('  提示：修改 data/*.json 或源码后刷新浏览器即刻生效（gzip + ETag 304）');
  console.log('====================================================');
});
