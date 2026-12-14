import {
  closeSync, chmodSync, existsSync, fchmodSync, mkdirSync, openSync,
  readFileSync, renameSync, statSync, unlinkSync, writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { randomBytes } from 'node:crypto';
import { isIP } from 'node:net';

export const CLIENT_NETWORK_DEFAULTS = Object.freeze({
  CLIENT_HOST: '127.0.0.1',
  CLIENT_PORT: 9008,
  HOUSE_API_URL: 'http://127.0.0.1:8000',
  HOUSE_API_CA_FILE: '',
  CLIENT_TLS_ENABLED: false,
  CLIENT_TLS_KEY_FILE: '',
  CLIENT_TLS_CERT_FILE: '',
  CLIENT_ALLOWED_ORIGINS: '',
});

const BOOLEAN_KEYS = new Set(['CLIENT_TLS_ENABLED']);
const STRING_KEYS = new Set([
  'CLIENT_HOST', 'HOUSE_API_URL', 'HOUSE_API_CA_FILE', 'CLIENT_TLS_KEY_FILE',
  'CLIENT_TLS_CERT_FILE', 'CLIENT_ALLOWED_ORIGINS',
]);
const ALLOWED_KEYS = new Set(Object.keys(CLIENT_NETWORK_DEFAULTS));

function parseClientEnvironment(contents, filePath) {
  const values = {};
  for (const [index, rawLine] of contents.split(/\r?\n/).entries()) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const match = line.match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!match) throw new Error('Invalid client setting at ' + filePath + ':' + (index + 1));
    const name = match[1];
    let value = match[2].trim();
    if (value.startsWith('"') && value.endsWith('"')) {
      try { value = JSON.parse(value); }
      catch { throw new Error('Invalid quoted client setting at ' + filePath + ':' + (index + 1)); }
    } else if (value.startsWith("'") && value.endsWith("'")) {
      value = value.slice(1, -1);
    } else {
      value = value.replace(/\s+#.*$/, '').trim();
    }
    values[name] = value;
  }
  return values;
}

function secureFile(filePath) {
  if (process.platform === 'win32') return;
  const mode = statSync(filePath).mode & 0o777;
  if ((mode & 0o077) !== 0) chmodSync(filePath, 0o600);
  if ((statSync(filePath).mode & 0o777) !== 0o600) {
    throw new Error('Client settings file must be private (0600): ' + filePath);
  }
}

function isLoopbackBindHost(host) {
  const raw = typeof host === 'string' ? host.toLowerCase() : '';
  const value = raw.startsWith('[') && raw.endsWith(']') ? raw.slice(1, -1) : raw;
  if (value === 'localhost') return true;
  if (isIP(value) === 4) return Number(value.split('.')[0]) === 127;
  return isIP(value) === 6 && value === '::1';
}

function validateClientNetworkSettings(settings, env = process.env) {
  if (typeof settings.CLIENT_HOST !== 'string' || !settings.CLIENT_HOST.trim() ||
      settings.CLIENT_HOST.length > 255 || settings.CLIENT_HOST.includes('/') ||
      settings.CLIENT_HOST.includes('\\') || /\s/.test(settings.CLIENT_HOST) ||
      /[\0\r\n]/.test(settings.CLIENT_HOST)) {
    throw new TypeError('CLIENT_HOST must be a hostname or IP address without spaces or path separators');
  }
  if (!Number.isSafeInteger(settings.CLIENT_PORT) || settings.CLIENT_PORT < 1 || settings.CLIENT_PORT > 65535) {
    throw new TypeError('CLIENT_PORT must be an integer between 1 and 65535');
  }
  if (typeof settings.HOUSE_API_URL !== 'string' || settings.HOUSE_API_URL.length > 4096) {
    throw new TypeError('HOUSE_API_URL must be a valid HTTP(S) origin');
  }
  let apiUrl;
  try { apiUrl = new URL(settings.HOUSE_API_URL); }
  catch { throw new TypeError('HOUSE_API_URL must be a valid HTTP(S) origin'); }
  if (!['http:', 'https:'].includes(apiUrl.protocol) || apiUrl.pathname !== '/' ||
      apiUrl.search || apiUrl.hash || apiUrl.username || apiUrl.password) {
    throw new TypeError('HOUSE_API_URL must be an HTTP(S) origin without credentials, path, query, or fragment');
  }
  if (typeof settings.HOUSE_API_CA_FILE !== 'string' || settings.HOUSE_API_CA_FILE.length > 4096 || /[\0\r\n]/.test(settings.HOUSE_API_CA_FILE)) {
    throw new TypeError('HOUSE_API_CA_FILE must be a certificate file path no longer than 4096 characters');
  }
  if (typeof settings.CLIENT_TLS_ENABLED !== 'boolean') {
    throw new TypeError('CLIENT_TLS_ENABLED must be true or false');
  }
  for (const key of ['CLIENT_TLS_KEY_FILE', 'CLIENT_TLS_CERT_FILE']) {
    if (typeof settings[key] !== 'string' || settings[key].length > 4096 || /[\0\r\n]/.test(settings[key])) {
      throw new TypeError(key + ' must be a file path no longer than 4096 characters');
    }
  }
  if (settings.CLIENT_TLS_ENABLED &&
      (!settings.CLIENT_TLS_KEY_FILE.trim() || !settings.CLIENT_TLS_CERT_FILE.trim())) {
    throw new TypeError('HTTPS requires both a TLS private key file and certificate file path');
  }
  if (!isLoopbackBindHost(settings.CLIENT_HOST) && !settings.CLIENT_TLS_ENABLED && env.CLIENT_ALLOW_INSECURE_REMOTE !== 'true') {
    throw new TypeError('A non-loopback client listener requires HTTPS unless CLIENT_ALLOW_INSECURE_REMOTE=true is explicitly set');
  }
  if (typeof settings.CLIENT_ALLOWED_ORIGINS !== 'string' ||
      settings.CLIENT_ALLOWED_ORIGINS.length > 8192 || /[\0\r\n]/.test(settings.CLIENT_ALLOWED_ORIGINS)) {
    throw new TypeError('CLIENT_ALLOWED_ORIGINS must be a comma-separated list of browser origins');
  }
  for (const value of settings.CLIENT_ALLOWED_ORIGINS.split(',').map(item => item.trim()).filter(Boolean)) {
    let origin;
    try { origin = new URL(value); }
    catch { throw new TypeError('Invalid allowed browser origin: ' + value); }
    const originPort = Number(origin.port || (origin.protocol === 'https:' ? 443 : 80));
    if (origin.origin !== value || originPort !== settings.CLIENT_PORT ||
        !['http:', 'https:'].includes(origin.protocol) ||
        (settings.CLIENT_TLS_ENABLED && origin.protocol !== 'https:')) {
      throw new TypeError('Allowed origin must be an exact origin on port ' + settings.CLIENT_PORT +
        (settings.CLIENT_TLS_ENABLED ? ' using HTTPS' : ''));
    }
  }
  return settings;
}

function readClientSettings(env, settingsPath) {
  const fileValues = parseClientEnvironment(readFileSync(settingsPath, 'utf8'), settingsPath);
  const values = {};
  for (const key of ALLOWED_KEYS) {
    let raw;
    if (key === 'CLIENT_TLS_ENABLED' && env[key] === undefined) {
      const legacyEnvironmentTls = Boolean(env.CLIENT_TLS_KEY_FILE && env.CLIENT_TLS_CERT_FILE);
      raw = legacyEnvironmentTls ? true : fileValues[key] ?? CLIENT_NETWORK_DEFAULTS[key];
    } else {
      raw = env[key] !== undefined && env[key] !== ''
        ? env[key]
        : fileValues[key] ?? CLIENT_NETWORK_DEFAULTS[key];
    }
    if (BOOLEAN_KEYS.has(key)) {
      if (raw === true || raw === false) values[key] = raw;
      else if (['true', '1', 'yes', 'on'].includes(String(raw).toLowerCase())) values[key] = true;
      else if (['false', '0', 'no', 'off'].includes(String(raw).toLowerCase())) values[key] = false;
      else throw new TypeError(key + ' must be true or false');
    } else if (STRING_KEYS.has(key)) {
      values[key] = String(raw).trim();
    } else {
      const number = Number(raw);
      if (!Number.isSafeInteger(number)) throw new TypeError(key + ' must be an integer');
      values[key] = number;
    }
  }
  return validateClientNetworkSettings(values, env);
}

function writeClientSettings(settingsPath, updates) {
  const existing = parseClientEnvironment(readFileSync(settingsPath, 'utf8'), settingsPath);
  const values = { ...existing, ...updates };
  const lines = [
    '# The House standalone client listener and upstream connection settings.',
    '# TLS private key contents are never stored here; only the local file path is recorded.',
    ...Object.entries(CLIENT_NETWORK_DEFAULTS).map(([key, fallback]) => {
      const value = values[key] ?? fallback;
      return key + '=' + (typeof value === 'string' ? JSON.stringify(value) : String(value));
    }),
    '',
  ];
  const temporaryPath = join(dirname(settingsPath),
    '.' + basename(settingsPath) + '.' + process.pid + '.' + randomBytes(6).toString('hex') + '.tmp');
  let descriptor;
  try {
    descriptor = openSync(temporaryPath, 'wx', 0o600);
    writeFileSync(descriptor, lines.join('\n'), 'utf8');
    if (process.platform !== 'win32') fchmodSync(descriptor, 0o600);
    closeSync(descriptor);
    descriptor = undefined;
    renameSync(temporaryPath, settingsPath);
    secureFile(settingsPath);
  } catch (error) {
    if (descriptor !== undefined) closeSync(descriptor);
    try { unlinkSync(temporaryPath); } catch {}
    throw new Error('Unable to persist standalone client settings: ' + error.message, { cause: error });
  }
}

export function loadClientConfiguration(options = {}) {
  const env = options.env ?? process.env;
  const settingsPath = resolve(options.configPath ?? env.CLIENT_CONFIG_FILE ??
    join(homedir(), '.config', 'the-house', 'client.env'));
  const directoryPath = dirname(settingsPath);
  mkdirSync(directoryPath, { recursive: true, mode: 0o700 });
  if (process.platform !== 'win32') chmodSync(directoryPath, 0o700);
  if (!existsSync(settingsPath)) {
    const initial = Object.fromEntries(Object.entries(CLIENT_NETWORK_DEFAULTS).map(([key, value]) => [
      key,
      env[key] !== undefined && env[key] !== '' ? env[key] : value,
    ]));
    // Existing deployments that supplied TLS paths before client.env existed
    // retain HTTPS automatically on their first settings-file migration.
    if (env.CLIENT_TLS_ENABLED === undefined && env.CLIENT_TLS_KEY_FILE && env.CLIENT_TLS_CERT_FILE) {
      initial.CLIENT_TLS_ENABLED = true;
    }
    const temporaryPath = join(directoryPath, '.' + basename(settingsPath) + '.' + process.pid + '.tmp');
    let descriptor;
    try {
      descriptor = openSync(temporaryPath, 'wx', 0o600);
      const lines = [
        '# The House standalone client listener and upstream connection settings.',
        ...Object.entries(initial).map(([key, value]) =>
          key + '=' + (typeof value === 'string' ? JSON.stringify(value) : String(value))),
        '',
      ];
      writeFileSync(descriptor, lines.join('\n'), 'utf8');
      if (process.platform !== 'win32') fchmodSync(descriptor, 0o600);
      closeSync(descriptor);
      descriptor = undefined;
      renameSync(temporaryPath, settingsPath);
    } catch (error) {
      if (descriptor !== undefined) closeSync(descriptor);
      try { unlinkSync(temporaryPath); } catch {}
      if (error.code !== 'EEXIST') throw error;
    }
  }
  // Persist environment-based listener/upstream overrides once when the
  // private file still contains first-run defaults. This keeps legacy long
  // startup commands working after switching to plain npm start, while later
  // explicit environment overrides still take precedence for that process.
  const storedSettings = parseClientEnvironment(readFileSync(settingsPath, 'utf8'), settingsPath);
  const legacyUpdates = {};
  const migrationCandidates = [
    'CLIENT_HOST', 'CLIENT_PORT', 'HOUSE_API_URL', 'HOUSE_API_CA_FILE',
    'CLIENT_TLS_KEY_FILE', 'CLIENT_TLS_CERT_FILE', 'CLIENT_ALLOWED_ORIGINS',
  ];
  for (const key of migrationCandidates) {
    const environmentValue = env[key];
    if (environmentValue === undefined || environmentValue === '') continue;
    const storedValue = storedSettings[key] ?? String(CLIENT_NETWORK_DEFAULTS[key]);
    if (String(storedValue) === String(CLIENT_NETWORK_DEFAULTS[key])) {
      legacyUpdates[key] = key === 'CLIENT_PORT' ? Number(environmentValue) : String(environmentValue);
    }
  }
  // Older launch commands may have used Node's generic extra-CA variable.
  // Persist it as the client-specific upstream CA path so the proxy keeps
  // trusting House after the environment prefix is removed.
  if (env.NODE_EXTRA_CA_CERTS && !legacyUpdates.HOUSE_API_CA_FILE &&
      String(storedSettings.HOUSE_API_CA_FILE ?? '') === String(CLIENT_NETWORK_DEFAULTS.HOUSE_API_CA_FILE)) {
    legacyUpdates.HOUSE_API_CA_FILE = String(env.NODE_EXTRA_CA_CERTS);
  }
  const defaultTlsValue = String(CLIENT_NETWORK_DEFAULTS.CLIENT_TLS_ENABLED);
  if (env.CLIENT_TLS_ENABLED !== undefined && env.CLIENT_TLS_ENABLED !== '' &&
      String(storedSettings.CLIENT_TLS_ENABLED ?? defaultTlsValue).toLowerCase() === defaultTlsValue) {
    const value = String(env.CLIENT_TLS_ENABLED).trim().toLowerCase();
    if (['true', '1', 'yes', 'on'].includes(value)) legacyUpdates.CLIENT_TLS_ENABLED = true;
    else if (['false', '0', 'no', 'off'].includes(value)) legacyUpdates.CLIENT_TLS_ENABLED = false;
  } else if (env.CLIENT_TLS_ENABLED === undefined && env.CLIENT_TLS_KEY_FILE && env.CLIENT_TLS_CERT_FILE &&
      String(storedSettings.CLIENT_TLS_ENABLED ?? defaultTlsValue).toLowerCase() === defaultTlsValue) {
    legacyUpdates.CLIENT_TLS_ENABLED = true;
  }
  if (Object.keys(legacyUpdates).length) {
    const currentSettings = readClientSettings({}, settingsPath);
    validateClientNetworkSettings({ ...currentSettings, ...legacyUpdates }, env);
    writeClientSettings(settingsPath, legacyUpdates);
  }
  secureFile(settingsPath);

  const get = () => readClientSettings(env, settingsPath);
  const update = updates => {
    if (!updates || typeof updates !== 'object' || Array.isArray(updates)) {
      throw new TypeError('Client settings must be an object');
    }
    const unknown = Object.keys(updates).filter(key => !ALLOWED_KEYS.has(key));
    if (unknown.length) throw new TypeError('Unsupported client setting: ' + unknown[0]);
    const current = get();
    const normalized = { ...current };
    for (const [key, value] of Object.entries(updates)) {
      if (STRING_KEYS.has(key)) {
        if (typeof value !== 'string') throw new TypeError(key + ' must be text');
        normalized[key] = value.trim();
      } else {
        normalized[key] = value;
      }
    }
    validateClientNetworkSettings(normalized, env);
    writeClientSettings(settingsPath, normalized);
    for (const [key, value] of Object.entries(normalized)) env[key] = String(value);
    return normalized;
  };

  const settings = get();
  for (const [key, value] of Object.entries(settings)) {
    if (env[key] === undefined || env[key] === '') env[key] = String(value);
  }
  // server.js consumes a canonical boolean environment value.
  env.CLIENT_TLS_ENABLED = String(settings.CLIENT_TLS_ENABLED);
  return { settingsPath, directoryPath, get, update, settings };
}
