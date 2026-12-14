import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const client = await readFile(new URL('../src/ui/client.js', import.meta.url), 'utf8');

test('standalone client loads the configured House owner display name', () => {
  assert.match(client, /let ownerDisplayName = "Owner";/);
  assert.match(client, /async function loadOwnerDisplayName\(\)/);
  assert.match(client, /apiFetch\(\x60\$\{API_BASE_URL\}\/settings\x60, \{ cache: "no-store" \}\)/);
  assert.match(client, /ownerDisplayName = typeof configuredName === "string" && configuredName\.trim\(\)[\s\S]*?\? configuredName\.trim\(\)[\s\S]*?:\s*"Owner"/);
  assert.match(client, /if \(currentAccessRole === "owner"\) await loadOwnerDisplayName\(\);/);
  assert.match(client, /await loadOwnerDisplayName\(\);/);
  assert.match(client, /speaker\.textContent = ownerDisplayName;/);
  assert.doesNotMatch(client, /getElementById\("ownerDisplayName"\)/);
});
