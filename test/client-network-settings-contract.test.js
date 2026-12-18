import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const server = await readFile(new URL('../server.js', import.meta.url), 'utf8');
const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const client = await readFile(new URL('../src/ui/client.js', import.meta.url), 'utf8');
const config = await readFile(new URL('../src/config/client-environment.js', import.meta.url), 'utf8');
const originPolicy = await readFile(new URL('../src/server/client-origin.js', import.meta.url), 'utf8');

test('standalone client persists startup network settings outside browser storage', () => {
  assert.match(server, /loadClientConfiguration/);
  assert.match(config, /\.config.*the-house.*client\.env/);
  assert.match(config, /chmodSync\(directoryPath, 0o700\)/);
  assert.match(config, /secureFile\(settingsPath\)/);
  assert.match(client, /apiFetch\("\/api\/client\/settings"/);
  assert.doesNotMatch(client, /localStorage\.(?:getItem|setItem).*CLIENT_/);
});

test('standalone listener settings distinguishes owner, human-user, and loopback bootstrap access', () => {
  assert.match(server, /pathname === '\/api\/client\/settings'/);
  assert.match(server, /getHouseSessionRole\(req\)/);
  assert.match(server, /session\?\.data\?\.authenticated === true/);
  assert.match(server, /\['owner', 'user'\]\.includes\(session\?\.data\?\.role\)/);
  assert.match(server, /houseSessionRole === 'user'/);
  assert.match(server, /houseSessionRole !== 'owner'/);
  assert.match(server, /rewriteClientSessionCookiesForHouse\(req\.headers\.cookie/);
  assert.match(server, /isAllowedClientOrigin\(req\.headers\.origin/);
  assert.match(originPolicy, /parsed\.host\.toLowerCase\(\) === requestHost\.toLowerCase\(\)/);
  assert.match(server, /restart_required: true/);
  assert.ok(server.indexOf("pathname === '/api/client/settings'") < server.indexOf("pathname.startsWith('/api/')"),
    'the local settings endpoint must be handled before the generic House API proxy');
});

test('standalone client exposes startup listener, TLS, upstream, and origin controls to owners', () => {
  assert.match(html, /id="clientSettingsBtn"[^>]*hidden/);
  assert.match(html, /id="clientSettingsModal"/);
  for (const id of [
    'clientBindAddress', 'clientPort', 'clientHouseApiUrl', 'clientHouseApiCaFile', 'clientHttpsEnabled',
    'clientTlsKeyFile', 'clientTlsCertFile', 'clientAllowedOrigins',
  ]) assert.match(html, new RegExp('id="' + id + '"'));
  assert.match(client, /"clientSettingsBtn"/);
  assert.match(client, /currentAccessRole !== "owner"/);
  assert.match(client, /Restart the standalone client/);
  assert.match(html, /TLS private-key contents never leave the server/);
});

test('loopback can bootstrap client settings when House Core is unreachable; remote settings still require an owner session', () => {
  assert.match(server, /function isLoopbackClientRequest\(req\)/);
  assert.match(server, /function hasClientHouseSessionCookie\(req\)/);
  assert.ok(server.includes("const hasSessionCookie = hasClientHouseSessionCookie(req);"));
  assert.ok(server.includes("'house_user_session'"), 'canonical House human-user cookies must also block local bootstrap');
  assert.ok(server.includes("if ((loopbackRequest && (houseSessionRole === 'user' ||"));
  assert.ok(server.includes("(hasSessionCookie && houseSessionRole !== 'owner'))) ||"));
  assert.ok(server.includes("(!loopbackRequest && houseSessionRole !== 'owner'))"));
  assert.match(client, /function isLoopbackClientPage\(\)/);
  assert.match(client, /currentAccessRole === null && isLoopbackClientPage\(\)/);
});

test('reverse-proxy origins may use the public browser port while the client listens internally', () => {
  assert.match(server, /CLIENT_ALLOWED_ORIGINS/);
  assert.match(originPolicy, /allowedOrigins\.has\(parsed\.origin\)/);
  assert.ok(
    originPolicy.indexOf('if (allowedOrigins.has(parsed.origin))') <
      originPolicy.indexOf('const originPort'),
    'an explicit public origin must be allowlisted before comparing the internal listener port',
  );
});
