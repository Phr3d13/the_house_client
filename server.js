import http from 'node:http';
import { isIP } from 'node:net';
import { watch } from 'node:fs';
import { createHash } from 'node:crypto';
import https from 'node:https';
import { rootCertificates } from 'node:tls';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  namespaceHouseSessionCookiesForClient,
  prepareHouseProxyHeaders,
  rewriteClientSessionCookiesForHouse,
} from './src/server/session-cookies.js';
import { isAllowedClientOrigin } from './src/server/client-origin.js';
import { loadClientConfiguration } from './src/config/client-environment.js';
import { trackProxyDownstreamClose } from './src/server/proxy-downstream-close.js';

const clientConfiguration = loadClientConfiguration();
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number.parseInt(process.env.CLIENT_PORT || '9008', 10);
const HOST = process.env.CLIENT_HOST || '127.0.0.1';
const API_TARGET = new URL(process.env.HOUSE_API_URL || 'http://127.0.0.1:8000');
const HOUSE_API_CA_FILE = process.env.HOUSE_API_CA_FILE || null;
const API_TLS_OPTIONS = API_TARGET.protocol === 'https:' && HOUSE_API_CA_FILE
  ? { ca: [...rootCertificates, await fs.readFile(HOUSE_API_CA_FILE)] }
  : {};
const CLIENT_TLS_KEY_FILE = process.env.CLIENT_TLS_KEY_FILE || null;
const CLIENT_TLS_CERT_FILE = process.env.CLIENT_TLS_CERT_FILE || null;
const CLIENT_TLS_ENABLED = process.env.CLIENT_TLS_ENABLED === 'true';
if (CLIENT_TLS_ENABLED && (!CLIENT_TLS_KEY_FILE || !CLIENT_TLS_CERT_FILE)) {
  throw new Error('HTTPS requires both CLIENT_TLS_KEY_FILE and CLIENT_TLS_CERT_FILE.');
}
const CLIENT_ALLOWED_ORIGINS = new Set(
  (process.env.CLIENT_ALLOWED_ORIGINS || '')
    .split(',')
    .map(value => value.trim())
    .filter(Boolean)
    .map(value => {
      const parsed = new URL(value);
      if (parsed.origin !== value ||
          !['http:', 'https:'].includes(parsed.protocol) ||
          (CLIENT_TLS_ENABLED && parsed.protocol !== 'https:')) {
        throw new Error('CLIENT_ALLOWED_ORIGINS entries must be exact HTTP(S) browser origins' +
          (CLIENT_TLS_ENABLED ? ' using https:' : '') + ', such as https://house.example');
      }
      return parsed.origin;
    }),
);

function isLoopbackBindHost(host) {
  const raw = typeof host === 'string' ? host.toLowerCase() : '';
  const value = raw.startsWith('[') && raw.endsWith(']') ? raw.slice(1, -1) : raw;
  if (value === 'localhost' || value === '::1') return true;
  if (isIP(value) === 4) return value.startsWith('127.');
  return false;
}

const allowInsecureRemote = process.env.CLIENT_ALLOW_INSECURE_REMOTE === 'true';
if (!isLoopbackBindHost(HOST) && !CLIENT_TLS_ENABLED && !allowInsecureRemote) {
  throw new Error(
    'The House Client refuses a non-loopback HTTP bind by default. Configure CLIENT_TLS_KEY_FILE and CLIENT_TLS_CERT_FILE, ' +
    'use a trusted HTTPS reverse proxy, or explicitly set CLIENT_ALLOW_INSECURE_REMOTE=true only on a trusted network.'
  );
}

if (!['http:', 'https:'].includes(API_TARGET.protocol) || API_TARGET.pathname !== '/' || API_TARGET.search || API_TARGET.hash) {
  throw new Error('HOUSE_API_URL must be an HTTP(S) origin, for example http://127.0.0.1:8000');
}

const apiTransport = API_TARGET.protocol === 'https:' ? https : http;

const clientUpdateStreams = new Set();
let lastClientVersion = null;
let updateWatchDebounce = null;

function broadcastClientUpdate(version) {
  const frame = `event: client.update_available\ndata: ${JSON.stringify({ version })}\n\n`;
  for (const response of clientUpdateStreams) {
    if (response.destroyed || response.writableEnded) {
      clientUpdateStreams.delete(response);
      continue;
    }
    if (!response.write(frame)) {
      // A slow browser will reconnect and receive the current version check.
      response.end();
      clientUpdateStreams.delete(response);
    }
  }
}

function startClientAssetWatch() {
  const directories = [__dirname, path.join(__dirname, 'src/ui')];
  const watchers = directories.map(directory => watch(directory, { persistent: false }, () => {
    clearTimeout(updateWatchDebounce);
    updateWatchDebounce = setTimeout(async () => {
      try {
        const version = await getClientVersion();
        if (lastClientVersion && version !== lastClientVersion) broadcastClientUpdate(version);
        lastClientVersion = version;
      } catch (error) {
        console.warn('[House Client updates] Could not refresh asset fingerprint:', error.message);
      }
    }, 180);
    updateWatchDebounce.unref?.();
  }));
  void getClientVersion().then(version => { lastClientVersion = version; }).catch(error => {
    console.warn('[House Client updates] Initial asset fingerprint unavailable:', error.message);
  });
  return () => {
    clearTimeout(updateWatchDebounce);
    for (const watcher of watchers) watcher.close();
    for (const response of clientUpdateStreams) response.end();
    clientUpdateStreams.clear();
  };
}

async function getClientVersion() {
  const files = [
    path.join(__dirname, 'index.html'),
    path.join(__dirname, 'src/ui/client.js'),
    path.join(__dirname, 'src/ui/work-recovery-counts.js'),
    path.join(__dirname, 'src/ui/host-resource-status.js'),
    path.join(__dirname, 'src/ui/human-interaction-lease.js'),
    path.join(__dirname, 'src/ui/social-workspace.js'),
    path.join(__dirname, 'src/ui/library-workspace.js'),
    path.join(__dirname, 'src/ui/date-time.js'),
    path.join(__dirname, 'src/ui/dialog-focus.js'),
    path.join(__dirname, 'src/ui/design-system.css'),
  ];
  const hash = createHash('sha256');
  for (const file of files) {
    hash.update(path.relative(__dirname, file));
    hash.update(await fs.readFile(file));
  }
  return hash.digest('hex');
}
const mimeTypes = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
};

function proxyApiRequest(req, res) {
  const upstreamPath = new URL(req.url, 'http://localhost').pathname;
  if (!isAllowedClientOrigin(req.headers.origin, {
    port: PORT,
    allowedOrigins: CLIENT_ALLOWED_ORIGINS,
    tlsEnabled: CLIENT_TLS_ENABLED,
    requestHost: req.headers.host,
  })) {
    // This is rejected by the standalone client before House Core is called.
    // Log only request metadata; never log cookies, API keys, or request bodies.
    console.warn('[House Client] rejected API request Origin', {
      method: req.method,
      path: upstreamPath,
      origin: req.headers.origin || null,
      requestHost: req.headers.host || null,
    });
    res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({
      success: false,
      error: 'Client origin is not allowed',
      detail: 'The standalone client rejected this browser origin before forwarding the request to House Core.',
    }));
    return;
  }

  // The browser origin has already been checked against the standalone
  // listener. Prepare a server-to-server request without inventing an upstream
  // browser Origin whose scheme may not match House's secure-cookie policy.
  const headers = prepareHouseProxyHeaders(req.headers, API_TARGET.host);

  const upstream = apiTransport.request({
    ...API_TLS_OPTIONS,
    protocol: API_TARGET.protocol,
    hostname: API_TARGET.hostname,
    port: API_TARGET.port || (API_TARGET.protocol === 'https:' ? 443 : 80),
    method: req.method,
    path: req.url,
    headers,
  }, upstreamResponse => {
    const responseHeaders = { ...upstreamResponse.headers };
    // Keep House API sessions separate from the admin WebUI even when both
    // interfaces use the same hostname on different ports.
    if (upstreamResponse.headers['set-cookie']) {
      responseHeaders['set-cookie'] = namespaceHouseSessionCookiesForClient(
        upstreamResponse.headers['set-cookie'],
        CLIENT_TLS_ENABLED,
      );
    }
    delete responseHeaders.connection;
    res.writeHead(upstreamResponse.statusCode || 502, responseHeaders);
    upstreamResponse.pipe(res);
  });

  // A downstream close before the response finishes is an intentional
  // cancellation: stop the corresponding Core request and classify any
  // resulting ECONNRESET separately from an unexpected upstream failure.
  const downstream = trackProxyDownstreamClose(res, () => {
    if (!upstream.destroyed) upstream.destroy();
  });

  // Bound only the two bootstrap reads. Chat submissions and event streams can
  // legitimately remain open while a resident is working or waiting for a
  // model, so they must not inherit a short global proxy timeout.
  if (req.method === 'GET' && ['/api/auth/session', '/api/v1/residents'].includes(upstreamPath)) {
    upstream.setTimeout(12_000, () => {
      upstream.destroy(new Error('House bootstrap request timed out: ' + upstreamPath));
    });
  }

  upstream.on('error', error => {
    if (downstream.wasClosedBeforeFinish()) {
      console.debug('[House Client] upstream API request cancelled after downstream close', {
        method: req.method,
        path: upstreamPath,
        code: error.code || null,
      });
      downstream.cleanup();
      return;
    }
    downstream.cleanup();
    console.warn('[House Client] upstream API request failed', {
      method: req.method,
      path: upstreamPath,
      code: error.code || null,
      error: error.message,
    });
    if (!res.headersSent) {
      res.writeHead(502, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: false, error: 'Could not reach The House server', detail: error.message }));
    } else if (!res.destroyed) {
      res.destroy(error);
    }
  });
  upstream.on('close', downstream.cleanup);
  req.pipe(upstream);
}

async function getHouseSessionRole(req) {
  const houseCookie = rewriteClientSessionCookiesForHouse(req.headers.cookie || '');
  if (!houseCookie) return false;
  return new Promise(resolve => {
    let settled = false;
    const finish = value => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    const upstream = apiTransport.request({
      ...API_TLS_OPTIONS,
      protocol: API_TARGET.protocol,
      hostname: API_TARGET.hostname,
      port: API_TARGET.port || (API_TARGET.protocol === 'https:' ? 443 : 80),
      method: 'GET',
      path: '/api/auth/session',
      headers: {
        host: API_TARGET.host,
        cookie: houseCookie,
        accept: 'application/json',
      },
    }, response => {
      let body = '';
      response.setEncoding('utf8');
      response.on('data', chunk => {
        body += chunk;
        if (body.length > 16 * 1024) response.destroy();
      });
      response.on('end', () => {
        try {
          const session = JSON.parse(body);
          finish(response.statusCode === 200 && session?.data?.authenticated === true &&
            ['owner', 'user'].includes(session?.data?.role) ? session.data.role : null);
        } catch {
          finish(false);
        }
      });
      response.on('error', () => finish(false));
    });
    upstream.setTimeout(5000, () => upstream.destroy(new Error('House owner-session check timed out')));
    upstream.on('error', () => finish(false));
    upstream.end();
  });
}

function sendClientSettingsJson(res, statusCode, body) {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(JSON.stringify(body));
}

async function readClientSettingsBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 16 * 1024) {
      const error = new Error('Client settings request body exceeds 16 KiB');
      error.statusCode = 413;
      throw error;
    }
    chunks.push(chunk);
  }
  if (!size) return {};
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      throw new Error('Client settings must be a JSON object');
    }
    return value;
  } catch (error) {
    error.statusCode = 400;
    throw error;
  }
}

function hasClientHouseSessionCookie(req) {
  const cookieHeader = typeof req.headers.cookie === 'string' ? req.headers.cookie : '';
  return cookieHeader.split(';').some(rawPair => {
    const name = rawPair.trim().split('=', 1)[0];
    return ['house_client_owner_session', 'house_client_user_session', 'house_owner_session', 'house_user_session'].includes(name);
  });
}

function isLoopbackClientRequest(req) {
  const address = typeof req.socket?.remoteAddress === 'string'
    ? req.socket.remoteAddress.toLowerCase().replace(/^::ffff:/, '')
    : '';
  return address === '::1' || address === '127.0.0.1' || address.startsWith('127.');
}

async function handleClientSettingsRequest(req, res) {
  if (!['GET', 'PATCH'].includes(req.method)) {
    sendClientSettingsJson(res, 405, { success: false, error: 'Method not allowed' });
    return;
  }
  const allowedOrigin = isAllowedClientOrigin(req.headers.origin, {
    port: PORT,
    allowedOrigins: CLIENT_ALLOWED_ORIGINS,
    tlsEnabled: CLIENT_TLS_ENABLED,
    requestHost: req.headers.host,
  });
  if ((req.method !== 'GET' && !req.headers.origin) || !allowedOrigin) {
    console.warn('[House Client] rejected client-settings Origin', {
      method: req.method,
      path: '/api/client/settings',
      origin: req.headers.origin || null,
      requestHost: req.headers.host || null,
    });
    sendClientSettingsJson(res, 403, { success: false, error: 'Client origin is not allowed' });
    return;
  }
  // Loopback-only bootstrap lets the local operator correct HOUSE_API_URL
  // or TLS configuration even when House Core is not currently reachable.
  // A known human-user session is never allowed to change listener settings.
  // Every non-loopback request requires a verified House owner session.
  const loopbackRequest = isLoopbackClientRequest(req);
  const hasSessionCookie = hasClientHouseSessionCookie(req);
  const houseSessionRole = await getHouseSessionRole(req);
  if ((loopbackRequest && (houseSessionRole === 'user' ||
        (hasSessionCookie && houseSessionRole !== 'owner'))) ||
      (!loopbackRequest && houseSessionRole !== 'owner')) {
    sendClientSettingsJson(res, 403, {
      success: false,
      error: 'Standalone client settings require an authenticated House owner session.',
    });
    return;
  }
  if (req.method === 'GET') {
    try {
      sendClientSettingsJson(res, 200, { success: true, data: clientConfiguration.get() });
    } catch (error) {
      sendClientSettingsJson(res, 500, { success: false, error: error.message });
    }
    return;
  }
  try {
    const updates = await readClientSettingsBody(req);
    const settings = clientConfiguration.update(updates);
    sendClientSettingsJson(res, 200, {
      success: true,
      data: settings,
      restart_required: true,
    });
  } catch (error) {
    sendClientSettingsJson(res, error.statusCode || 400, {
      success: false,
      error: error.message || 'Could not save standalone client settings',
    });
  }
}

const requestHandler = async (req, res) => {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  } catch {
    res.writeHead(400);
    res.end('Bad request');
    return;
  }

  if (pathname === '/api/client/settings') {
    await handleClientSettingsRequest(req, res);
    return;
  }

  if (pathname.startsWith('/api/')) {
    proxyApiRequest(req, res);
    return;
  }

  // Public, read-only source fingerprint used by the browser to refresh
  // this standalone client after a pull without a manual F5.
  if (req.method === 'GET' && pathname === '/client-version') {
    try {
      const version = await getClientVersion();
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      });
      res.end(JSON.stringify({ version }));
    } catch (error) {
      res.writeHead(500, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      res.end(JSON.stringify({ error: 'Could not determine client version' }));
    }
    return;
  }

  if (req.method === 'GET' && pathname === '/client-events') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      'Connection': 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.flushHeaders?.();
    res.write(': house-client-update-stream\nretry: 1500\n\n');
    clientUpdateStreams.add(res);
    const cleanup = () => clientUpdateStreams.delete(res);
    res.once('close', cleanup);
    res.once('error', cleanup);
    return;
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' });
    res.end('Method not allowed');
    return;
  }

  const relativePath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const assetPath = path.resolve(__dirname, relativePath);
  if (assetPath !== __dirname && !assetPath.startsWith(__dirname + path.sep)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  try {
    let data = await fs.readFile(assetPath);
    const contentType = mimeTypes[path.extname(assetPath).toLowerCase()] || 'application/octet-stream';
    if (relativePath === 'index.html') {
      const version = await getClientVersion();
      const html = data.toString('utf8')
        .replace('<head>', `<head>\n    <meta name="house-client-version" content="${version}">`)
        .replace('src="/src/ui/client.js"', `src="/src/ui/client.js?v=${version}"`)
        .replace('href="/src/ui/design-system.css"', `href="/src/ui/design-system.css?v=${version}"`);
      data = Buffer.from(html);
    } else if (relativePath === 'src/ui/client.js') {
      const version = await getClientVersion();
      data = Buffer.from(data.toString('utf8')
        .replace('from "./work-recovery-counts.js"', `from "./work-recovery-counts.js?v=${version}"`)
        .replace('from "./dialog-focus.js"', `from "./dialog-focus.js?v=${version}"`)
        .replace('from "./host-resource-status.js"', `from "./host-resource-status.js?v=${version}"`)
        .replace('from "./human-interaction-lease.js"', `from "./human-interaction-lease.js?v=${version}"`)
        .replace('from "./social-workspace.js"', `from "./social-workspace.js?v=${version}"`)
        .replace('from "./library-workspace.js"', `from "./library-workspace.js?v=${version}"`)
        .replace('from "./date-time.js"', `from "./date-time.js?v=${version}"`));
    } else if (relativePath === 'src/ui/social-workspace.js') {
      const version = await getClientVersion();
      data = Buffer.from(data.toString('utf8')
        .replace('from "./date-time.js"', `from "./date-time.js?v=${version}"`));
    }
    res.writeHead(200, {
      'Content-Type': contentType,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    if (req.method === 'HEAD') res.end();
    else res.end(data);
  } catch (error) {
    res.writeHead(error.code === 'ENOENT' ? 404 : 500, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(error.code === 'ENOENT' ? 'Not found' : 'Could not read client file');
  }
};

const tlsOptions = CLIENT_TLS_ENABLED ? {
  key: await fs.readFile(CLIENT_TLS_KEY_FILE),
  cert: await fs.readFile(CLIENT_TLS_CERT_FILE),
} : null;
const server = tlsOptions
  ? https.createServer(tlsOptions, requestHandler)
  : http.createServer(requestHandler);

const stopClientAssetWatch = startClientAssetWatch();
server.on('close', stopClientAssetWatch);

server.listen(PORT, HOST, () => {
  console.log(`The House Client running at ${CLIENT_TLS_ENABLED ? 'https' : 'http'}://${HOST}:${PORT}`);
  console.log(`Proxying /api/* to ${API_TARGET.origin}`);
});
