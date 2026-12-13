import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { getStandaloneProviderOutcomes } from '../src/ui/work-recovery-counts.js';

const client = await readFile(new URL('../src/ui/client.js', import.meta.url), 'utf8');

test('standalone client reads the same server-owned actionable recovery queue', () => {
  assert.match(client, /\/residents\/\$\{encodeURIComponent\(residentId\)\}\/work-recovery/);
  assert.match(client, /cache: "no-store"/);
});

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


test('standalone client starts durable long-running work through the shared House endpoint', () => {
  assert.match(client, /startResidentWorkRun/);
  assert.match(client, /\/residents\/\$\{encodeURIComponent\(residentId\)\}\/work-runs/);
  assert.match(client, /max_duration_ms: 6 \* 60 \* 60 \* 1000/);
  assert.match(client, /slice_timeout_ms: 30 \* 60 \* 1000/);
  assert.match(client, /closing this page will not cancel it/);
});

test('standalone recovery badge excludes provider outcomes already shown inside checkpoint cards', () => {
  const records = [
    { turn: { id: 'turn-a' } },
    { turn: { id: 'turn-b' } },
  ];
  const providerOutcomes = [
    { turn_id: 'turn-a' },
    { turn_id: 'turn-c' },
  ];

  assert.deepEqual(
    getStandaloneProviderOutcomes(records, providerOutcomes).map(outcome => outcome.turn_id),
    ['turn-c'],
  );
  assert.match(client, /records\.length \+ standaloneProviderOutcomes\.length/);
  assert.match(client, /records\.filter\(record =>[\s\S]*standaloneProviderOutcomes\.length/);
  assert.match(client, /for \(const providerRecovery of standaloneProviderOutcomes\)/);
});


test('standalone client fingerprints and versions the imported recovery helper module', async () => {
  const server = await readFile(new URL('../server.js', import.meta.url), 'utf8');
  assert.match(server, /path\.join\(__dirname, 'src\/ui\/work-recovery-counts\.js'\)/);
  assert.match(server, /relativePath === 'src\/ui\/client\.js'[\s\S]*work-recovery-counts\.js\?v=/);
  assert.match(client, /from "\.\/work-recovery-counts\.js"/);
});
