import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = await readFile(path.join(root, 'index.html'), 'utf8');
const client = await readFile(path.join(root, 'src/ui/client.js'), 'utf8');
const server = await readFile(path.join(root, 'server.js'), 'utf8');



test('composer places Attach, expanding input, Send, and stacked Interject/Stop in one row', () => {
  const rowStart = html.indexOf('<div class="composer-input-row">');
  assert.ok(rowStart >= 0, 'composer input row exists');
  const attach = html.indexOf('id="attachImageBtn"', rowStart);
  const input = html.indexOf('id="messageInput"', rowStart);
  const send = html.indexOf('id="sendBtn"', rowStart);
  const stack = html.indexOf('class="composer-side-actions"', rowStart);
  const interject = html.indexOf('id="interjectBtn"', stack);
  const stop = html.indexOf('id="stopBtn"', stack);
  assert.ok(attach < input && input < send && send < stack && stack < interject && interject < stop,
    'composer order is Attach, message, Send, Interject, Stop');
  assert.match(html, /\.composer-side-actions\s*\{[\s\S]*?grid-template-rows:\s*repeat\(2/);
  assert.match(html, /\.composer-side-actions\s*\{[\s\S]*?height:\s*48px/);
  assert.match(html, /\.composer-input-row \.message-input\s*\{[\s\S]*?max-height:\s*min\(240px,\s*38vh\)/);
  assert.match(client, /const resizeComposer = \(\) =>/);
  assert.match(client, /messageInput\.style\.overflowY = messageInput\.scrollHeight > maxHeight \? "auto" : "hidden"/);
  assert.match(client, /interjectBtn\?\.addEventListener\("click", interjectActiveWorkRun\)/);
});

test('inference metrics and Details share the conversation thread toolbar', () => {
  assert.match(client, /conversationToolbar\.append\([\s\S]*?conversationInvitationsButton, inferenceUsagePanel\)/);
  assert.match(client, /inferenceUsagePanel\.hidden = false/);
  assert.match(client, /inferenceUsageDetails\.hidden = !expanded/);
  assert.match(html, /\.house-conversation-toolbar \.inference-usage\s*\{[\s\S]*?flex: 1 1 320px/);
  assert.match(html, /\.house-conversation-toolbar \.inference-usage-summary > span\s*\{[\s\S]*?text-overflow: ellipsis/);
  assert.match(html, /\.house-conversation-toolbar \.inference-usage-details\s*\{[\s\S]*?padding: 8px 0 2px/);
});

test('standalone client accepts the separate human user key and role-bound session', () => {
  assert.match(client, /apiKey\.startsWith\("house_user_"\)/);
  assert.match(client, /\/api\/auth\/user\/login/);
  assert.match(client, /setAccessRole\(session\.data\.role\)/);
});

test('standalone client remains a chat interface without owner account administration', () => {
  for (const id of ['manageUsersBtn', 'manageUsersModal', 'houseSettingsBtn', 'toolProposalsBtn']) {
    assert.doesNotMatch(html, new RegExp('id=["\\x27]' + id + '["\\x27]'));
  }
  assert.doesNotMatch(client, /function openHouseUserManagement\b/);
});

test('standalone client supports multiple threads and mixed group conversations', () => {
  assert.match(client, /houseConversationThreadSelect/);
  assert.match(client, /async function createConversationThread\(\)/);
  assert.match(client, /async function openNewGroupConversation\(\)/);
  assert.match(client, /async function openConversationInvitations\(\)/);
  assert.match(client, /target_resident_id: conversationTargetSelect\?\.value \|\| selectedResidentId/);
  assert.match(client, /conversations\.find\(item => item\.id === activeConversationId\)/);
  assert.match(client, /conversation\.unread_count/);
});

test('user mode skips owner-only recovery, resource telemetry, and approval polling', () => {
  assert.match(client, /if \(currentAccessRole !== "user"\) await syncRuntimeRecovery\(residentId\)/);
  assert.match(client, /if \(currentAccessRole === "owner"\) \{[\s\S]*?pollToolApprovalQueue/);
  assert.match(client, /if \(currentAccessRole === "user"\) return;[\s\S]{0,100}startHostResourceStatusWatch/);
});

test('standalone proxy continues forwarding same-origin authentication cookies', () => {
  assert.match(server, /pathname\.startsWith\('\/api\/'\)/);
  assert.ok(server.includes('if (req.headers.cookie) headers.cookie = req.headers.cookie;'));
  assert.ok(server.includes("if (upstreamResponse.headers['set-cookie'])"));
  assert.ok(server.includes("responseHeaders['set-cookie'] = upstreamResponse.headers['set-cookie'];"));
});

test('human prompts show a live elapsed ticker that freezes when the turn ends', () => {
  assert.ok(client.includes('function registerPromptElapsedTicker('));
  assert.ok(client.includes('function updatePromptElapsedTicker('));
  assert.ok(client.includes('function finishPromptElapsedTicker('));
  assert.ok(client.includes('registerPromptElapsedTicker(optimisticMessage.id, promptStartedAt, targetResidentId)'));
  assert.ok(client.includes('registerPromptElapsedForMessage(payload.data?.user_message, payload.resident_id)'));
  assert.ok(client.includes('turn.user_message_id'));
  assert.ok(client.includes('finishPromptElapsedTicker(stream?.userMessageId'));
});
