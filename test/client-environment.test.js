import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { loadClientConfiguration } from '../src/config/client-environment.js';

test('creates private standalone client settings and preserves defaults across restart', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'house-client-config-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const configPath = join(directory, 'config', 'client.env');
  const configuration = loadClientConfiguration({ env: {}, configPath });

  assert.equal(configuration.settings.CLIENT_HOST, '127.0.0.1');
  assert.equal(configuration.settings.CLIENT_PORT, 9008);
  assert.equal(configuration.settings.HOUSE_API_URL, 'http://127.0.0.1:8000');
  assert.equal(configuration.settings.CLIENT_TLS_ENABLED, false);
  assert.equal(configuration.settings.CLIENT_TLS_KEY_FILE, '');
  assert.equal(configuration.settings.CLIENT_TLS_CERT_FILE, '');
  assert.equal(configuration.settings.CLIENT_ALLOWED_ORIGINS, '');

  const updated = configuration.update({
    CLIENT_HOST: '0.0.0.0',
    CLIENT_PORT: 9443,
    HOUSE_API_URL: 'https://archlinux:8000',
    HOUSE_API_CA_FILE: '/home/test/.config/the-house/tls/ca-cert.pem',
    CLIENT_TLS_ENABLED: true,
    CLIENT_TLS_KEY_FILE: '/home/test/.config/the-house/tls/server-key.pem',
    CLIENT_TLS_CERT_FILE: '/home/test/.config/the-house/tls/server-cert.pem',
    CLIENT_ALLOWED_ORIGINS: 'https://archlinux:9443,https://192.168.0.183:9443',
  });
  assert.equal(updated.CLIENT_HOST, '0.0.0.0');
  assert.equal(updated.CLIENT_PORT, 9443);
  assert.equal(updated.HOUSE_API_URL, 'https://archlinux:8000');
  assert.equal(updated.HOUSE_API_CA_FILE, '/home/test/.config/the-house/tls/ca-cert.pem');
  assert.equal(updated.CLIENT_TLS_ENABLED, true);
  assert.equal(updated.CLIENT_ALLOWED_ORIGINS, 'https://archlinux:9443,https://192.168.0.183:9443');

  const persisted = await readFile(configPath, 'utf8');
  assert.match(persisted, /CLIENT_TLS_ENABLED=true/);
  assert.match(persisted, /CLIENT_TLS_KEY_FILE=/);
  assert.doesNotMatch(persisted, /PRIVATE KEY-----/);

  const reloaded = loadClientConfiguration({ env: {}, configPath });
  assert.deepEqual(reloaded.settings, updated);
  if (process.platform !== 'win32') {
    assert.equal((await stat(dirname(configPath))).mode & 0o777, 0o700);
    assert.equal((await stat(configPath)).mode & 0o777, 0o600);
  }
});

test('validates listener, upstream URL, TLS paths, and allowed origins before persistence', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'house-client-config-validation-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const configuration = loadClientConfiguration({ env: {}, configPath: join(directory, 'client.env') });

  assert.throws(() => configuration.update({ CLIENT_PORT: 0 }), /CLIENT_PORT/);
  assert.throws(() => configuration.update({ CLIENT_HOST: 'bad host' }), /CLIENT_HOST/);
  assert.throws(() => configuration.update({ CLIENT_HOST: '0.0.0.0' }), /non-loopback client listener requires HTTPS/);
  assert.throws(() => configuration.update({ HOUSE_API_URL: 'https://example.com/api/v1' }), /HOUSE_API_URL/);
  assert.throws(() => configuration.update({
    CLIENT_TLS_ENABLED: true,
    CLIENT_TLS_KEY_FILE: '',
    CLIENT_TLS_CERT_FILE: '',
  }), /HTTPS requires both/);
  assert.throws(() => configuration.update({
    CLIENT_TLS_ENABLED: true,
    CLIENT_TLS_KEY_FILE: '/key.pem',
    CLIENT_TLS_CERT_FILE: '/cert.pem',
    CLIENT_ALLOWED_ORIGINS: 'http://archlinux:9008',
  }), /using HTTPS/);
  assert.throws(() => configuration.update({
    CLIENT_ALLOWED_ORIGINS: 'https://archlinux:1234',
  }), /port 9008/);
});

test('migrates existing environment-provided TLS paths into the first client settings file', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'house-client-config-legacy-tls-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const env = {
    CLIENT_TLS_KEY_FILE: '/legacy/server-key.pem',
    CLIENT_TLS_CERT_FILE: '/legacy/server-cert.pem',
  };
  const configuration = loadClientConfiguration({ env, configPath: join(directory, 'client.env') });
  assert.equal(configuration.settings.CLIENT_TLS_ENABLED, true);
  assert.equal(env.CLIENT_TLS_ENABLED, 'true');
});
