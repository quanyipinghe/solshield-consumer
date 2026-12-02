/**
 * SolShield 零依赖本地静态服务与可选 CoinGecko API 代理服务器
 * 支持从 .env 读取 COINGECKO_API_KEY / SOLANA_RPC_URL / PORT
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
};

/**
 * 手动解析 .env 文件（零第三方依赖）
 */
export function loadEnvFile(envPath = path.join(__dirname, '.env')) {
  const env = {};
  if (!fs.existsSync(envPath)) return env;
  const content = fs.readFileSync(envPath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIndex = line.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = line.slice(0, eqIndex).trim();
    let val = line.slice(eqIndex + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    env[key] = val;
  }
  return env;
}

/**
 * 发送 JSON 响应
 */
function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

/**
 * 代理 CoinGecko / GeckoTerminal 只读 GET 请求
 */
async function handleApiProxy(req, res, targetUrl, apiKey) {
  if (req.method !== 'GET') {
    sendJson(res, 405, { error: 'Method Not Allowed' });
    return;
  }

  try {
    const headers = { Accept: 'application/json' };
    if (apiKey && targetUrl.startsWith('https://api.coingecko.com/')) {
      const headerName = apiKey.startsWith('CG-')
        ? 'x-cg-demo-api-key'
        : 'x-cg-pro-api-key';
      headers[headerName] = apiKey;
    }

    const upstream = await fetch(targetUrl, { headers });
    const text = await upstream.text();
    res.writeHead(upstream.status, {
      'Content-Type': upstream.headers.get('content-type') || 'application/json; charset=utf-8',
      'Cache-Control': 'public, max-age=15',
    });
    res.end(text);
  } catch (err) {
    sendJson(res, 502, {
      error: 'Upstream API request failed',
      detail: err?.message || 'Unknown error',
    });
  }
}

/**
 * 创建 HTTP 服务器实例
 */
export function createAppServer(options = {}) {
  const fileEnv = loadEnvFile();
  const rootDir = path.resolve(options.rootDir || __dirname);
  const coingeckoApiKey = options.coingeckoApiKey ?? process.env.COINGECKO_API_KEY ?? fileEnv.COINGECKO_API_KEY ?? '';
  const solanaRpcUrl = options.solanaRpcUrl ?? process.env.SOLANA_RPC_URL ?? fileEnv.SOLANA_RPC_URL ?? 'https://api.mainnet-beta.solana.com';

  return http.createServer(async (req, res) => {
    const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
    const pathname = decodeURIComponent(reqUrl.pathname);

    // 1. 健康检查接口
    if (pathname === '/api/health') {
      sendJson(res, 200, {
        ok: true,
        service: 'solshield-consumer',
        hasCoingeckoKey: Boolean(coingeckoApiKey),
        solanaRpcUrl,
      });
      return;
    }

    // 2. 可选 CoinGecko API 代理
    if (pathname.startsWith('/api/proxy/coingecko/')) {
      const subPath = pathname.slice('/api/proxy/coingecko/'.length);
      const upstreamUrl = `https://api.coingecko.com/api/v3/${subPath}${reqUrl.search}`;
      await handleApiProxy(req, res, upstreamUrl, coingeckoApiKey);
      return;
    }

    // 3. 可选 GeckoTerminal API 代理
    if (pathname.startsWith('/api/proxy/geckoterminal/')) {
      const subPath = pathname.slice('/api/proxy/geckoterminal/'.length);
      const upstreamUrl = `https://api.geckoterminal.com/api/v2/${subPath}${reqUrl.search}`;
      await handleApiProxy(req, res, upstreamUrl, '');
      return;
    }

    // 4. 静态文件服务（含路径穿越防护，禁止访问 .env）
    const relativePath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
    if (relativePath === '.env' || relativePath.startsWith('.env.')) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Forbidden');
      return;
    }

    const resolvedPath = path.resolve(rootDir, relativePath);
    if (!resolvedPath.startsWith(rootDir + path.sep) && resolvedPath !== rootDir) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Forbidden');
      return;
    }

    fs.stat(resolvedPath, (err, stats) => {
      if (err || !stats.isFile()) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not Found');
        return;
      }

      const ext = path.extname(resolvedPath).toLowerCase();
      const contentType = MIME_TYPES[ext] || 'application/octet-stream';
      res.writeHead(200, {
        'Content-Type': contentType,
        'X-Content-Type-Options': 'nosniff',
      });
      fs.createReadStream(resolvedPath).pipe(res);
    });
  });
}

// 仅在直接通过 `node server.mjs` 启动时监听端口
const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const fileEnv = loadEnvFile();
  const port = Number(process.env.PORT || fileEnv.PORT || 3001);
  const server = createAppServer();
  server.listen(port, '127.0.0.1', () => {
    console.log(`SolShield running at http://127.0.0.1:${port}`);
  });
}
