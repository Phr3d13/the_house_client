import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const client = await readFile(new URL('../src/ui/client.js', import.meta.url), 'utf8');

test('standalone owner client can inspect complete durable work-run records', () => {
  assert.match(client, /async function inspectResidentWorkRun/);
  assert.ok(client.includes('work-runs/${encodeURIComponent(run.id)}'));
  assert.match(client, /data\.checkpoint/);
  assert.match(client, /data\.work_items/);
  assert.match(client, /data\.interjections/);
  assert.match(client, /data\.recovery_reviews/);
});

test('standalone owner client can reveal archived work-run history without deleting it', () => {
  assert.match(client, /include_archived/);
  assert.match(client, /residentWorkRunsIncludeArchived/);
  assert.match(client, /JSON\.stringify\(\{ action \}\)/);
  assert.match(client, /action === "clear"/);
  assert.match(client, /archives it and retains its history; it is not deleted/);
  assert.match(client, /Archived \(history retained\)/);
  assert.match(client, /history remains available under Show archived/);
});

test('only settled runs expose the clear/archive action', () => {
  assert.match(client, /\["completed", "failed", "cancelled", "expired"\]\.includes\(run\.status\)/);
  assert.match(client, /addAction\("clear", "Clear"/);
  assert.match(client, /run\.recovery_requires_owner_attestation === true/);
});
