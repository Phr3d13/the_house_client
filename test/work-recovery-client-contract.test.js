import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const client = await readFile(new URL('../src/ui/client.js', import.meta.url), 'utf8');

test('standalone client exposes provider reconciliation and durable interrupted-work evidence', () => {
  assert.match(client, /appendProviderRecoveryCard/);
  assert.match(client, /runtime-recovery\/reconcile/);
  assert.match(client, /I_VERIFIED_PROVIDER_IDLE/);
  assert.match(client, /Arguments and recorded result/);
  assert.match(client, /Checkpoint findings and remaining questions/);
  assert.match(client, /provider_outcome_uncertain/);
});

test('standalone client controls blocked long-running work through the original work run', () => {
  assert.match(client, /appendResidentWorkRunControls/);
  assert.match(client, /controlResidentWorkRun/);
  assert.match(client, /blocked_uncertain/);
  assert.match(client, /Resume the original work run/);
  assert.match(client, /recovery_requires_owner_attestation/);
  assert.match(client, /reconcileResidentWorkRunRecovery/);
  assert.match(client, /work-runs.*recovery/);
});
