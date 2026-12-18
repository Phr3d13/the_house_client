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
  const reverseProxyOrigins = configuration.update({
    CLIENT_ALLOWED_ORIGINS: 'https://house.example,https://archlinux:1234',
  });
  assert.equal(reverseProxyOrigins.CLIENT_ALLOWED_ORIGINS, 'https://house.example,https://archlinux:1234');
  assert.throws(() => configuration.update({
    CLIENT_ALLOWED_ORIGINS: 'https://house.example/some/path',
  }), /exact HTTP\(S\) browser origin/);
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


test('migrates legacy environment-based client TLS paths from an existing default settings file', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'house-client-legacy-tls-existing-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const configPath = join(directory, 'client.env');
  const fs = await import('node:fs/promises');
  await fs.writeFile(configPath, [
    'CLIENT_HOST="127.0.0.1"',
    'CLIENT_PORT=9008',
    'HOUSE_API_URL="http://127.0.0.1:8000"',
    'HOUSE_API_CA_FILE=""',
    'CLIENT_TLS_ENABLED=false',
    'CLIENT_TLS_KEY_FILE=""',
    'CLIENT_TLS_CERT_FILE=""',
    'CLIENT_ALLOWED_ORIGINS=""',
    '',
  ].join('\n'));

  const env = {
    CLIENT_HOST: '0.0.0.0',
    CLIENT_PORT: '9443',
    CLIENT_TLS_ENABLED: '1',
    HOUSE_API_URL: 'https://archlinux:8443',
    NODE_EXTRA_CA_CERTS: '/home/test/My TLS/ca cert.pem',
    CLIENT_TLS_KEY_FILE: '/home/test/My TLS/client key.pem',
    CLIENT_TLS_CERT_FILE: '/home/test/My TLS/client cert.pem',
    CLIENT_ALLOWED_ORIGINS: 'https://archlinux:9443,https://192.168.0.183:9443',
  };
  const migrated = loadClientConfiguration({ env, configPath });
  assert.equal(migrated.settings.CLIENT_TLS_ENABLED, true);
  assert.equal(migrated.settings.CLIENT_HOST, '0.0.0.0');
  assert.equal(migrated.settings.CLIENT_PORT, 9443);
  assert.equal(migrated.settings.HOUSE_API_URL, env.HOUSE_API_URL);
  assert.equal(migrated.settings.HOUSE_API_CA_FILE, env.NODE_EXTRA_CA_CERTS);
  assert.equal(migrated.settings.CLIENT_ALLOWED_ORIGINS, env.CLIENT_ALLOWED_ORIGINS);
  assert.equal(migrated.settings.CLIENT_TLS_KEY_FILE, env.CLIENT_TLS_KEY_FILE);
  assert.equal(migrated.settings.CLIENT_TLS_CERT_FILE, env.CLIENT_TLS_CERT_FILE);
  assert.equal(env.CLIENT_TLS_ENABLED, 'true');

  const restarted = loadClientConfiguration({ env: {}, configPath });
  assert.equal(restarted.settings.CLIENT_TLS_ENABLED, true);
  assert.equal(restarted.settings.CLIENT_HOST, '0.0.0.0');
  assert.equal(restarted.settings.CLIENT_PORT, 9443);
  assert.equal(restarted.settings.HOUSE_API_URL, 'https://archlinux:8443');
  assert.equal(restarted.settings.HOUSE_API_CA_FILE, '/home/test/My TLS/ca cert.pem');
  assert.equal(restarted.settings.CLIENT_ALLOWED_ORIGINS, env.CLIENT_ALLOWED_ORIGINS);
  assert.equal(restarted.settings.CLIENT_TLS_KEY_FILE, '/home/test/My TLS/client key.pem');
  assert.equal(restarted.settings.CLIENT_TLS_CERT_FILE, '/home/test/My TLS/client cert.pem');
});
