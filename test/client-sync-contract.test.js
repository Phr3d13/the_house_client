import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = await readFile(path.join(root, 'index.html'), 'utf8');
const client = await readFile(path.join(root, 'src/ui/client.js'), 'utf8');
const modelCatalog = await readFile(path.join(root, 'src/ui/model-catalog.js'), 'utf8');
const server = await readFile(path.join(root, 'server.js'), 'utf8');

test('client serves the first-party House chat UI module and model catalog', () => {
  assert.match(html, /<script type="module" src="\/src\/ui\/client\.js"><\/script>/);
  assert.match(client, /from "\.\/model-catalog\.js"/);
  assert.match(modelCatalog, /mergeModelCatalogs/);
});

test('chat uses safe Markdown rendering for persisted and live assistant content', () => {
  assert.match(client, /function appendInlineMarkdown/);
  assert.match(client, /function renderMarkdown/);
  assert.match(client, /renderMarkdown\(content, message\.content\)/);
  assert.match(client, /renderMarkdown\(content, stream\.text\)/);
  assert.doesNotMatch(client, /innerHTML\s*=\s*(?:message\.content|stream\.text)/);
});

test('assistant output is split into separate message segments around tool calls', () => {
  assert.match(client, /segments:/);
  assert.match(client, /pendingSegmentBreak/);
  assert.match(client, /tool\.call\.status/);
  assert.match(client, /renderLiveStream/);
});

test('tool-use notices are shown live and reconstructed from durable House state', () => {
  assert.match(client, /renderToolCallNotice/);
  assert.match(client, /tool_calls/);
  assert.match(client, /Jarvis used \$\{capability\}/);
  assert.match(client, /tool-use-notice/);
});

test('authenticated House SSE streams deltas, tool status, and turn lifecycle events', () => {
  assert.match(client, /new EventSource\(.*\/api\/v1\/events/);
  for (const event of ['turn.started', 'turn.progress', 'tool.call.status', 'assistant.content.delta', 'turn.completed', 'turn.failed', 'turn.cancelled', 'turn.uncertain']) {
    assert.ok(client.includes(event), `missing House event listener: ${event}`);
  }
});

test('conversation UI restores canonical messages and durable partial-turn checkpoints', () => {
  assert.match(client, /partial_turns/);
  assert.match(client, /restoreConversationStreamCheckpoints/);
  assert.match(client, /renderConversationMessages/);
});

test('chat supports active-turn cancellation and guarded runtime recovery', () => {
  assert.match(html, /id="stopBtn"/);
  assert.match(client, /cancelActiveTurn/);
  assert.match(client, /runtime-recovery\/cancel/);
  assert.match(client, /runtime-recovery/);
});

test('owner can review pending tool approvals from the chat client', () => {
  assert.match(html, /id="toolApprovalsBtn"/);
  assert.match(client, /loadToolApprovals/);
  assert.match(client, /Approve once/);
  assert.match(client, /decision, reason/);
  assert.match(client, /startToolApprovalWatch/);
});

test('owner can review resident tool proposals', () => {
  assert.match(html, /id="toolProposalsBtn"/);
  assert.match(client, /openToolProposals/);
  assert.match(client, /\/api\/tools\/proposals/);
});

test('resident controls expose autonomy and capability configuration', () => {
  assert.match(html, /id="editResidentAutonomy"/);
  assert.match(html, /id="residentCapabilityList"/);
  assert.match(client, /updateResidentAutonomy/);
  assert.match(client, /updateResidentCapability/);
});

test('Memory Palace provides resident-scoped memory browsing and search', () => {
  assert.match(html, /id="memoryPalaceBtn"/);
  assert.match(client, /function loadMemoryPalace/);
  assert.match(client, /\/memories\?/);
  assert.match(client, /renderMemoryPalace/);
});

test('resident and House settings are available without moving state into the client', () => {
  assert.match(html, /id="houseSettingsBtn"/);
  assert.match(html, /id="editResidentBtn"/);
  assert.match(client, /openSettings/);
  assert.match(client, /saveResidentConfiguration/);
  assert.match(client, /fetchResidents/);
});

test('message submission remains House-owned and protected against duplicate retries', () => {
  assert.match(client, /idempotency_key/);
  assert.match(client, /\/residents\/\$\{encodeURIComponent\(selectedResidentId\)\}\/message/);
  assert.doesNotMatch(client, /localhost:8283|127\.0\.0\.1:8283|letta\.ai\/api/);
});

test('client proxy preserves authenticated same-origin API access and closes orphaned SSE requests', () => {
  assert.match(server, /pathname\.startsWith\('\/api\/'\)/);
  assert.match(server, /headers\.origin = API_TARGET\.origin/);
  assert.match(server, /res\.once\('close', closeUpstream\)/);
  assert.match(server, /upstream\.on\('close', \(\) => res\.off\('close', closeUpstream\)\)/);
});

test('client static server prevents path traversal while serving the UI module tree', () => {
  assert.match(server, /path\.resolve\(__dirname, relativePath\)/);
  assert.match(server, /assetPath\.startsWith\(__dirname \+ path\.sep\)/);
  assert.match(server, /X-Content-Type-Options/);
});
