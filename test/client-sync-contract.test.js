import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = await readFile(path.join(root, 'index.html'), 'utf8');
const server = await readFile(path.join(root, 'server.js'), 'utf8');
const script = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)]
  .map(match => match[1])
  .filter(source => source.trim())
  .join('\n');

test('client polls House-owned conversation state on a bounded interval', () => {
  assert.match(script, /window\.setInterval\(syncConversationState,\s*1500\)/);
  assert.match(script, /apiFetch/);
  assert.match(script, /\/conversations\/\$\{latestConversation\.id\}\/state\?limit=100/);
});

test('client refreshes shared state when a backgrounded tab becomes visible', () => {
  assert.match(script, /document\.addEventListener\('visibilitychange'/);
  assert.match(script, /if \(!document\.hidden\) syncConversationState\(\)/);
});

test('client avoids overlapping synchronization requests', () => {
  assert.match(script, /conversationSyncInFlight/);
  assert.match(script, /conversationSyncInFlight = true/);
  assert.match(script, /conversationSyncInFlight = false/);
});

test('client keeps polling shared activity during local sends', () => {
  assert.match(script, /Continue polling during a local send/);
  assert.match(script, /if \(document\.hidden \|\| isLoadingResident \|\| !selectedResident \|\| conversationSyncInFlight\) return/);
  assert.doesNotMatch(script, /if \(document\.hidden \|\| isSending \|\| isLoadingResident \|\| !selectedResident \|\| conversationSyncInFlight\) return/);
});

test('messages are deduplicated by canonical House message ID', () => {
  assert.match(script, /data-message-id/);
  assert.match(script, /element\.dataset\.messageId === messageId/);
  assert.match(script, /addMessage\(message\.role, message\.content, message\.id\)/);
});

test('shared active turns control the resident thinking indicator', () => {
  assert.match(script, /state\.active_turns \|\| \[\]/);
  assert.match(script, /loadingIndicator\.classList\.add\('show'\)/);
  assert.match(script, /loadingIndicator\.classList\.remove\('show'\)/);
});

test('client discovers conversations created by another interface', () => {
  assert.match(script, /\/residents\/\$\{residentId\}\/conversations/);
  assert.match(script, /currentConversationId !== latestConversation\.id/);
});

test('client discards stale responses after resident selection changes', () => {
  assert.match(script, /residentSelectionRevision/);
  assert.match(script, /revision !== residentSelectionRevision/);
  assert.match(script, /selectedResident\?\.id !== residentId/);
});

test('client uses House APIs and does not connect to Letta directly', () => {
  assert.match(script, /const API_BASE/);
  assert.doesNotMatch(script, /localhost:8283|127\.0\.0\.1:8283|letta\.ai\/api/);
});

test('message submission uses an idempotency key to protect retries', () => {
  assert.match(script, /idempotency_key: userMessageId/);
  assert.match(script, /Idempotency-Key|idempotency_key/);
});

test('client exposes owner cancellation for the active House conversation turn', () => {
  assert.match(html, /id="stop-btn"/);
  assert.match(script, /activeTurnId/);
  assert.match(script, /stopBtn\.addEventListener\('click', cancelActiveTurn\)/);
  assert.match(script, /turns\/\$\{encodeURIComponent\(turnId\)\}\/cancel/);
  assert.match(script, /Could not stop the resident's response/);
});


test('client subscribes to authenticated House SSE and renders incremental assistant deltas', () => {
  assert.match(script, /new EventSource\('\/api\/v1\/events', \{ withCredentials: true \}\)/);
  assert.match(script, /'assistant\.content\.delta'/);
  assert.match(script, /stream\.text \+= payload\.data\?\.text/);
  assert.match(script, /await connectHouseEvents\(\)/);
});

test('client restores durable partial-turn checkpoints while retaining polling recovery', () => {
  assert.match(script, /state\?\.partial_turns \|\| \[\]/);
  assert.match(script, /reconcileLiveState\(state, residentId\)/);
  assert.match(script, /window\.setInterval\(syncConversationState, 1500\)/);
});

test('client proxy closes upstream House SSE when the browser disconnects', () => {
  assert.match(server, /res\.once\('close', closeUpstream\)/);
  assert.match(server, /upstream\.on\('close', \(\) => res\.off\('close', closeUpstream\)\)/);
});
