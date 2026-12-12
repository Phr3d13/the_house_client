import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const client = await readFile(new URL('../src/ui/client.js', import.meta.url), 'utf8');
const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');

test('standalone chat exposes an explicit safe-boundary work-run interjection action', () => {
  assert.match(html, /id="interjectBtn"/);
  assert.match(client, /interjectActiveWorkRun/);
  assert.match(client, /work-runs/);
  assert.match(client, /interjections/);
  assert.match(client, /next work-run boundary/);
});


test('paused work-run interjections explain that guidance waits until resume', () => {
  assert.match(client, /run\.status === "paused"/);
  assert.match(client, /guidance will be delivered after you resume it/);
});
