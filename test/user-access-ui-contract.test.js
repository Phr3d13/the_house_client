import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = await readFile(path.join(root, 'index.html'), 'utf8');
const designSystemCss = await readFile(path.join(root, 'src/ui/design-system.css'), 'utf8');
const client = await readFile(path.join(root, 'src/ui/client.js'), 'utf8');
const server = await readFile(path.join(root, 'server.js'), 'utf8');
const sessionCookies = await readFile(path.join(root, 'src/server/session-cookies.js'), 'utf8');



test('composer uses normal Send and a full-height Stop control', () => {
  const rowStart = html.indexOf('<div class="composer-input-row">');
  assert.ok(rowStart >= 0, 'composer input row exists');
  const attach = html.indexOf('id="attachImageBtn"', rowStart);
  const input = html.indexOf('id="messageInput"', rowStart);
  const send = html.indexOf('id="sendBtn"', rowStart);
  const stack = html.indexOf('class="composer-side-actions"', rowStart);
  const stop = html.indexOf('id="stopBtn"', stack);
  assert.ok(attach < input && input < send && send < stack && stack < stop,
    'composer order is Attach, message, Send, Stop');
  assert.equal(html.includes('id="interjectBtn"'), false);
  assert.match(designSystemCss, /\.composer-side-actions\s*\{[\s\S]*?grid-template-rows:\s*minmax\(0,\s*1fr\)/);
  assert.match(designSystemCss, /\.composer-side-actions\s*\{[\s\S]*?height:\s*48px/);
  assert.match(designSystemCss, /\.composer-input-row \.message-input\s*\{[\s\S]*?max-height:\s*min\(240px,\s*38vh\)/);
  assert.match(client, /const resizeComposer = \(\) =>/);
  assert.match(client, /messageInput\.style\.overflowY = messageInput\.scrollHeight > maxHeight \? "auto" : "hidden"/);
  assert.match(client, /activeConversationTurnFor\(targetResidentId, targetConversationIdAtSend\)/);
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
  assert.match(client, /setAccessRole\(session\.data\.role, session\.data\.participant\)/);
});

test('standalone human accounts load and persist their local time zone', () => {
  assert.match(client, /async function loadUserTimeZone\(\)/);
  assert.match(client, /apiFetch\(\`\$\{API_BASE_URL\}\/users\/me/);
  assert.match(client, /time_zone_mode: "auto"/);
  assert.match(client, /setHouseUiTimeZone\(currentAccessRole === "user" \? getBrowserTimeZone\(\) : null\)/);
  assert.match(client, /formatHouseUiDateTime\(/);
});

test('standalone client remains a chat interface without owner account administration', () => {
  for (const id of ['manageUsersBtn', 'manageUsersModal', 'houseSettingsBtn', 'toolProposalsBtn']) {
    assert.doesNotMatch(html, new RegExp('id=["\\x27]' + id + '["\\x27]'));
  }
  assert.doesNotMatch(client, /function openHouseUserManagement\b/);
});

test('owner and human users can invite eligible participants from the conversation toolbar', () => {
  assert.ok(client.includes('addConversationParticipantButton.hidden = !["owner", "user"].includes(currentAccessRole);'));
  assert.ok(client.includes('addConversationParticipantButton.disabled = !hasInviteableResident;'));
  assert.ok(client.includes('if (!["owner", "user"].includes(currentAccessRole) || !activeConversationId) return;'));
  assert.ok(client.includes('API_BASE_URL + "/conversations/" + encodeURIComponent(activeConversationId) + "/invitations"'));
});

test('standalone client supports multiple threads and mixed group conversations', () => {
  assert.match(client, /houseConversationThreadSelect/);
  assert.match(client, /async function createConversationThread\(\)/);
  assert.match(client, /async function openNewGroupConversation\(\)/);
  assert.match(client, /async function openConversationInvitations\(\)/);
  assert.match(client, /const targetResidentId = conversationTargetSelect\?\.value \|\| selectedResidentId/);
  assert.match(client, /target_resident_id: targetResidentId/);
  assert.match(client, /conversations\.find\(item => item\.id === activeConversationId\)/);
  assert.match(client, /conversation\.unread_count/);
});

test('human user sessions apply active palettes and can review pending resident proposals', () => {
  const loaderStart = client.indexOf('async function loadResidentVisualIdentity(');
  const loaderEnd = client.indexOf('function renderPaletteReviewCard(', loaderStart);
  const loader = client.slice(loaderStart, loaderEnd);
  assert.ok(loader.includes('if (!residentId) return;'));
  assert.ok(loader.includes('applyResidentPalette(identity.active_palette)'));
  assert.ok(loader.includes('(identity.proposals || []).filter(item => item.status === "pending")'));
  assert.ok(!loader.includes('currentAccessRole === "user" ? []'));
  const reviewStart = client.indexOf('function renderPaletteReviewCard(');
  const reviewEnd = client.indexOf('const inferenceUsagePanel', reviewStart);
  const review = client.slice(reviewStart, reviewEnd);
  assert.ok(review.includes('Approve and apply'));
  assert.ok(review.includes('Save to library only'));
  assert.ok(review.includes('Decline'));
  assert.ok(review.includes('/visual-identity/proposals/'));
});
test('user mode skips owner-only recovery, resource telemetry, and approval polling', () => {
  assert.match(client, /if \(currentAccessRole !== "user"\) await syncRuntimeRecovery\(residentId\)/);
  assert.match(client, /if \(currentAccessRole === "owner"\) \{[\s\S]*?pollToolApprovalQueue/);
  assert.match(client, /if \(currentAccessRole === "user"\) return;[\s\S]{0,100}startHostResourceStatusWatch/);
});

test('standalone proxy isolates client session cookies from admin session cookies', () => {
  assert.match(server, /pathname\.startsWith\('\/api\/'\)/);
  assert.match(server, /prepareHouseProxyHeaders\(req\.headers, API_TARGET\.host\)/);
  assert.match(sessionCookies, /rewriteClientSessionCookiesForHouse\(requestHeaders\.cookie \|\| ''\)/);
  assert.match(sessionCookies, /if \(houseCookies\) headers\.cookie = houseCookies;[\s\S]*?else delete headers\.cookie/);
  assert.match(sessionCookies, /delete headers\.origin/);
  assert.match(server, /namespaceHouseSessionCookiesForClient\([\s\S]*?upstreamResponse\.headers\['set-cookie'\]/);
  assert.doesNotMatch(server, /if \(req\.headers\.cookie\) headers\.cookie = req\.headers\.cookie;/);
});

test('human prompts display House-owned elapsed timing without a client-owned ticker', () => {
  assert.ok(client.includes('const turnTimingsByUserMessage = new Map()'));
  assert.ok(client.includes('function applyHouseTurnTiming(timing)'));
  assert.ok(client.includes('function updateTurnElapsedDisplay(userMessageId)'));
  assert.ok(client.includes('function pinHouseTurnElapsed(timing)'));
  assert.ok(client.includes('state.turn_timings || []'));
  assert.ok(client.includes('turn_timings'));
  assert.ok(client.includes('message-turn-duration'));
  assert.ok(client.includes('House-recorded turn duration'));
  assert.ok(!client.includes('registerPromptElapsedTicker('), 'the browser must not own a prompt timer');
  assert.ok(!client.includes('updatePromptElapsedTicker('), 'the browser must not run a local elapsed interval');
});

test('normal composer Send targets the exact active turn for a correction', () => {
  assert.match(client, /const interjectionTargetTurnId = activeConversationTurnFor\(targetResidentId, targetConversationIdAtSend\)/);
  assert.match(client, /source: currentAccessRole === "user" \? "user_interjection" : "owner_interjection"/);
  assert.match(client, /interjection_after_turn_id: interjectionTargetTurnId/);
  assert.match(client, /TURN_INTERRUPTION_PENDING/);
  assert.match(client, /busy && !canInterrupt/);
  assert.doesNotMatch(client, /async function interjectActiveWorkRun\(\)/);
  assert.equal(html.includes('id="interjectBtn"'), false);
});
