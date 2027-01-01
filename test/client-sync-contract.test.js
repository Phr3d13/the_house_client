import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { namespaceHouseSessionCookiesForClient } from '../src/server/session-cookies.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = await readFile(path.join(root, 'index.html'), 'utf8');
const client = await readFile(path.join(root, 'src/ui/client.js'), 'utf8');
const server = await readFile(path.join(root, 'server.js'), 'utf8');
const sessionCookies = await readFile(path.join(root, 'src/server/session-cookies.js'), 'utf8');
const clientOrigin = await readFile(path.join(root, 'src/server/client-origin.js'), 'utf8');
const residentConnection = await readFile(path.join(root, 'src/ui/resident-connection.js'), 'utf8');

test('client serves the first-party House chat module without admin-only model configuration code', () => {
  assert.match(html, /<script type="module" src="\/src\/ui\/client\.js"><\/script>/);
  assert.doesNotMatch(client, /model-catalog\.js/);
});

test('standalone client is a chat/work interface, not a House administration panel', () => {
  for (const id of [
    'houseSettingsBtn', 'toolProposalsBtn', 'toolApprovalsBtn',
    'editResidentBtn', 'memoryPalaceBtn', 'addResidentBtn',
    'houseSettingsModal', 'editResidentModal', 'memoryPalaceModal',
    'toolProposalsModal', 'toolApprovalsModal', 'addResidentModal'
  ]) assert.doesNotMatch(html, new RegExp(`id=["']${id}["']`), `unexpected admin control: ${id}`);
  assert.match(html, /Chat &amp; Work/);
  assert.match(html, /The House Client/);
  assert.doesNotMatch(html, /Add Resident Modal|Memory Palace|Tool Proposals/);
  assert.match(client, /getResidentEmptyState/);
  assert.match(residentConnection, /Create residents in the House admin panel/);
  for (const adminFunction of [
    'openSettings', 'loadModels', 'openResidentEditor', 'saveResidentConfiguration',
    'updateResidentCapability', 'updateResidentAutonomy', 'openToolProposals',
    'loadMemoryPalace', 'createResident'
  ]) assert.doesNotMatch(client, new RegExp(`function ${adminFunction}\\b`));
});

test('resident sidebar remains a read-only selector', () => {
  assert.match(html, /id="residentList"/);
  assert.match(client, /residentItem\.addEventListener\("click", \(\) => selectResident\(resident\.id\)\)/);
  assert.match(client, /GET|fetchResidents/);
  assert.doesNotMatch(html, /id="addResidentBtn"/);
});

test('chat renders persisted and live Markdown without injecting raw HTML', () => {
  assert.match(client, /function appendInlineMarkdown/);
  assert.match(client, /function renderMarkdown/);
  assert.match(client, /renderMarkdown\(contentDiv, message\.content\)/);
  assert.match(client, /renderMarkdown\(content, item\.text\)/);
  assert.doesNotMatch(client, /innerHTML\s*=\s*(?:message\.content|stream\.text)/);
});

test('assistant output remains split into separate bubbles around tool calls', () => {
  assert.match(client, /pendingSegmentBreak/);
  assert.match(client, /tool\.call\.status/);
  assert.match(client, /renderLiveStream/);
});

test('tool notices wait for their originating prompt and reconcile by live call ID', () => {
  assert.ok(client.includes("payload.data?.user_message?.id || payload.user_message_id"));
  assert.ok(client.includes('const callId = latest.call_id || latest.callId || ""'));
  assert.ok(client.includes("if (group.dataset.toolCallId !== callId) group.dataset.toolCallId = callId"));
  assert.ok(client.includes("tool-use-notice live-tool-notice"));
  assert.ok(client.includes("if (!userMessage)"));
  assert.ok(client.includes("existingGroup?.remove();"));
  assert.ok(!client.includes("else chatContainer.appendChild(notice)"));
  assert.ok(client.includes("Keep it detached until"));
  assert.ok(client.includes("if (element.parentElement === chatContainer) element.remove()"));
});
test('tool calls are collapsed into one expandable summary with the newest call and total count', () => {
  assert.match(client, /function renderToolUseGroupElement\(group, calls, residentName\)/);
  assert.match(client, /const latest = orderedCalls\.at\(-1\)/);
  assert.match(client, /tool-use-group-count/);
  assert.match(client, /kind: "tool-group"/);
  assert.match(html, /\.tool-use-group > summary/);
  assert.match(html, /\.tool-use-group-calls/);
});
test('tool-use notices are visible live and reconstructed from durable House state', () => {
  assert.match(client, /renderToolCallNotice/);
  assert.match(client, /tool_calls/);
  assert.match(client, /\$\{residentName\} used \$\{capability\}/);
});

test('Markdown underscore emphasis does not consume underscores inside capability identifiers', () => {
  const delimiter = "(?<![\\w])_([^_\\n]+)_(?![\\w])";
  assert.ok(client.includes(delimiter), 'expected underscore emphasis to respect word boundaries');
  const emphasis = new RegExp("(?<![\\w])_([^_\\n]+)_(?![\\w])", "g");
  assert.equal('house_thing_thing'.replace(emphasis, '<em>$1</em>'), 'house_thing_thing');
  assert.equal('_italic text_'.replace(emphasis, '<em>$1</em>'), '<em>italic text</em>');
});
test('authenticated House SSE streams assistant deltas, tool status, and turn lifecycle', () => {
  assert.match(client, /const eventUrl = savedCursor && \/\^\\d\+\$\/\.test\(savedCursor\)[\s\S]*?: "\/api\/v1\/events"/);
  assert.match(client, /new EventSource\(eventUrl,\s*\{\s*withCredentials: true\s*\}\)/);
  for (const event of ['resident.lifecycle.changed', 'turn.started', 'turn.progress', 'tool.call.status', 'assistant.content.delta', 'turn.completed', 'turn.failed', 'turn.cancelled', 'turn.uncertain']) {
    assert.ok(client.includes(event), `missing House event listener: ${event}`);
  }
});

test('human users receive live conversation events without owner-only state requests', () => {
  const streamStart = client.indexOf('function connectHouseEventStream()');
  const streamEnd = client.indexOf('function init()', streamStart);
  const stream = client.slice(streamStart, streamEnd);
  assert.match(stream, /function connectHouseEventStream\(\) \{\s*if \(houseEventSource\) return;/);
  assert.doesNotMatch(stream, /currentAccessRole === "user" \|\| houseEventSource/);
  assert.match(stream, /if \(currentAccessRole !== "user"\) \{\s*void refreshResidentLifecycles\(\);/);
  assert.match(stream, /if \(type === "turn\.completed"\)[\s\S]*?if \(currentAccessRole !== "user"\) void refreshResidentLifecycles\(\);/);
  assert.match(client, /connectHouseEventStream\(\);\s*window\.setInterval\(syncConversationState/);
});

test('standalone client receives resident lifecycle changes live and reconciles after reconnect', () => {
  assert.match(client, /addEventListener\("resident\.lifecycle\.changed"/);
  assert.match(client, /residentLifecycleStates\.set\(residentId, \{ \.\.\.previous, \.\.\.lifecycle \}\)/);
  assert.match(client, /void refreshResidentLifecycles\(\)/);
  assert.match(client, /if \(state\.phase === "reviewing"\) return "Reviewing"/);
});

test('resident activity distinguishes queued, waiting, active, and resting states', () => {
  assert.match(client, /waiting_for_model_slot: "Waiting for inference slot"/);
  assert.match(client, /if \(state\.scheduler\?\.inference_queued > 0\) return "Queued for inference"/);
  assert.match(client, /if \(state\.pending_work_count > 0 && state\.mode === "awake"\) return "Work queued"/);
  assert.match(client, /updateResidentLiveActivity\(payload\.resident_id, "responding"\)/);
});

test('conversation UI restores canonical messages and durable partial-turn checkpoints', () => {
  assert.match(client, /partial_turns/);
  assert.match(client, /restoreConversationStreamCheckpoints/);
  assert.match(client, /renderConversationMessages/);
  assert.match(client, /window\.setInterval\(syncConversationState, 15_000\)/);
});

test('conversation history is guarded by the newest thread selection and shows its loading state', () => {
  assert.match(client, /let conversationHistoryRevision = 0;/);
  assert.match(client, /const historyRevision = \+\+conversationHistoryRevision;/);
  assert.match(client, /const isCurrentLoad = \(\) => historyRevision === conversationHistoryRevision[\s\S]*?activeConversationId === conversationId/);
  assert.match(client, /showEmptyState\("Loading conversation…"\)/);
  assert.match(client, /if \(conversationHistoryLoadInFlight\) \{\s*conversationSyncRequested = true;/);
  assert.match(client, /historyRevision !== conversationHistoryRevision \|\| conversationHistoryLoadInFlight/);
});

test('interjection-yield partial responses remain visible and are marked interrupted', () => {
  const renderer = client.match(/function renderMessage\(message\) \{[\s\S]*?\n\}/)?.[0] || '';
  assert.match(renderer, /metadata\.source === "house_cooperative_yield"/);
  assert.match(renderer, /metadata\.yielded_for_interjection === true/);
  assert.match(renderer, /messageDiv\.classList\.add\("message-interrupted"\)/);
  assert.match(renderer, /originLabel\.textContent = "Response interrupted"/);
  assert.doesNotMatch(renderer, /existing\?\.remove\(\)/);
  assert.match(client, /stream\.terminalStatus = "interrupted"/);
  assert.doesNotMatch(client, /if \(type === "turn\.completed" && payload\.data\?\.yielded_for_interjection === true\) \{\s*removeLiveStream/);
});

test('live responses are static and already-placed stream bubbles are never moved per delta', () => {
  assert.ok(!html.includes("@keyframes house-soft-arrive"));
  assert.ok(!html.includes("animation:"));
  assert.ok(client.includes("while (cursor && cursor !== nextUserMessage && cursor !== element)"));
});

test('live turn output is anchored to its canonical user message', () => {
  assert.match(client, /if \(payload\.data\?\.user_message\) \{[\s\S]*?renderMessage\(payload\.data\.user_message\);[\s\S]*?\}/);
  assert.match(client, /userMessageId: payload\.data\?\.user_message\?\.id \|\| payload\.user_message_id/);
  assert.match(client, /turn\.user_message_id \|\| null/);
  assert.match(client, /data-stream-user-message-id/);
  assert.match(client, /chatContainer\.insertBefore\(messageDiv, followingStream \|\| null\)/);
  assert.match(client, /chatContainer\.insertBefore\(element, nextUserMessage\)/);
});

test('chat supports active-turn cancellation and guarded runtime recovery', () => {
  assert.match(html, /id="stopBtn"/);
  assert.match(client, /cancelActiveTurn/);
  assert.match(client, /runtime-recovery\/cancel/);
});

test('tool approvals appear contextually in chat and remain one-shot decisions', () => {
  assert.match(client, /function renderPendingApprovals/);
  assert.match(client, /contextual-approval-card/);
  assert.match(html, /\.approval-decision-status/);
  assert.match(client, /filter\(request => request\.resident_id === selectedResidentId\)/);
  assert.match(client, /\/tool-approvals\/\$\{encodeURIComponent\(request\.id\)\}\/decision/);
  assert.match(client, /Approve once/);
  assert.match(client, /Deny/);
  assert.doesNotMatch(html, /id="toolApprovalsBtn"/);
  assert.doesNotMatch(html, /id="toolApprovalsModal"/);
});

test('message submission remains House-owned and protected against duplicate retries', () => {
  assert.match(client, /idempotency_key/);
  assert.match(client, /\/conversations\/\$\{targetConversationId\}\/messages/);
  assert.doesNotMatch(client, /localhost:8283|127\.0\.0\.1:8283|letta\.ai\/api/);
});

test('client proxy preserves authenticated same-origin API access and closes orphaned SSE requests', () => {
  assert.match(server, /pathname\.startsWith\('\/api\/'\)/);
  assert.match(server, /const headers = prepareHouseProxyHeaders\(req\.headers, API_TARGET\.host\)/);
  assert.match(server, /isAllowedClientOrigin\(req\.headers\.origin, \{/);
  assert.match(clientOrigin, /allowedOrigins\.has\(parsed\.origin\)/);
  assert.match(clientOrigin, /originPort !== port/);
  assert.match(sessionCookies, /rewriteClientSessionCookiesForHouse\(requestHeaders\.cookie \|\| ''\)/);
  assert.match(sessionCookies, /if \(houseCookies\) headers\.cookie = houseCookies;[\s\S]*?else delete headers\.cookie/);
  assert.match(sessionCookies, /delete headers\.origin/);
  assert.doesNotMatch(server, /origin: API_TARGET\.origin|headers\.origin = API_TARGET\.origin/);
  assert.match(server, /namespaceHouseSessionCookiesForClient\([\s\S]*?upstreamResponse\.headers\['set-cookie'\]/);
  assert.match(server, /trackProxyDownstreamClose\(res,/);
  assert.match(server, /downstream\.wasClosedBeforeFinish\(\)/);
  assert.match(server, /upstream\.on\('close', downstream\.cleanup\)/);
});

test('client static server prevents path traversal while serving the UI module tree', () => {
  assert.match(server, /path\.resolve\(__dirname, relativePath\)/);
  assert.match(server, /assetPath\.startsWith\(__dirname \+ path\.sep\)/);
  assert.match(server, /X-Content-Type-Options/);
});

test('standalone client pushes asset updates over SSE and checks version on reconnect', () => {
  assert.ok(server.includes('startClientAssetWatch'));
  assert.ok(server.includes("pathname === '/client-events'"));
  assert.ok(server.includes('clientUpdateStreams'));
  assert.ok(server.includes('event: client.update_available'));
  assert.ok(client.includes('new EventSource("/client-events")'));
  assert.ok(client.includes('addEventListener("client.update_available"'));
  assert.ok(client.includes('source.onopen = () =>'));
  assert.ok(client.includes('void checkClientVersion();'));
  assert.ok(!client.includes("window.setInterval(() => { void checkClientVersion(); maybeReloadForClientUpdate(); }, 10_000)"));
  assert.ok(server.includes("pathname === '/client-version'"));
  assert.ok(client.includes('fetch("/client-version"'));
});
test('resident visual identity is fetched from House and only owner-approved palettes are applied', () => {
  assert.match(client, /loadResidentVisualIdentity/);
  assert.match(client, /visual-identity/);
  assert.match(client, /applyResidentPalette\(identity\.active_palette\)/);
  assert.match(client, /Approve and apply/);
  assert.match(client, /Save to library only/);
  assert.match(client, /Decline/);
  assert.match(client, /visual-identity\/proposals/);
  assert.match(html, /--house-bg/);
  assert.match(html, /--house-assistant-message/);
  assert.match(html, /\.palette-swatches/);
});

test('client client keeps interrupted-work review and checkpoint continuation in parity', () => {
  assert.match(client, /refreshResidentWorkRecovery/);
  assert.match(client, /appendResidentWorkRecoveryControls/);
  assert.match(client, /reviewResidentRecoveryToolCall/);
  assert.match(client, /continueResidentWorkFromCheckpoint/);
  for (const decision of ['confirmed_applied', 'confirmed_not_applied', 'unable_to_determine', 'deferred']) {
    assert.ok(client.includes(decision), `missing owner reconciliation decision: ${decision}`);
  }
  assert.match(client, /work-recovery/);
  assert.match(client, /original turn will not be replayed/);
});


test('standalone client does not display stale autonomy phases when autonomy is disabled', () => {
  assert.match(client, /if \(state\.enabled !== true\) return "Autonomy disabled"/);
  assert.ok(
    client.indexOf('if (state.live_turn_status && liveLabels[state.live_turn_status])') <
    client.indexOf('if (state.enabled !== true) return "Autonomy disabled"'),
  );
  assert.ok(
    client.indexOf('if (state.enabled !== true) return "Autonomy disabled"') <
    client.indexOf('if (state.phase === "considering" && state.mode === "awake") return "Considering"'),
  );
});

test('standalone client keeps resident-chosen rest visible even with autonomy disabled', () => {
  assert.match(client, /if \(state\.rest_kind === "resident_choice"\) return "Resident resting"/);
  assert.ok(
    client.indexOf('if (state.live_turn_status && liveLabels[state.live_turn_status])') <
    client.indexOf('if (state.rest_kind === "resident_choice") return "Resident resting"'),
  );
  assert.ok(
    client.indexOf('if (state.rest_kind === "resident_choice") return "Resident resting"') <
    client.indexOf('if (state.enabled !== true) return "Autonomy disabled"'),
  );
  assert.match(client, /if \(type === "turn.completed"\) \{[\s\S]*?void refreshResidentLifecycles\(\);/);
});


test('client tucks interrupted work behind an accessible neutral control', () => {
  assert.match(client, /classifyResidentRecoveryRecord/);
  assert.match(client, /Checkpoint preserved/);
  assert.match(client, /Review needed/);
  assert.match(client, /Outcome uncertain/);
  assert.match(client, /aria-expanded/);
  assert.match(client, /residentWorkRecoveryOpen/);
  assert.match(client, /panel\.hidden = !open/);
  assert.match(client, /Continue this checkpoint once/);
  assert.match(html, /resident-work-recovery-toggle/);
  assert.match(html, /resident-work-recovery-panel/);
});


test('tool approval cards support session-scoped grants without adding an admin panel', () => {
  assert.match(client, /Allow all of this type for this session/);
  assert.match(client, /approveSession\.disabled = !request\.session_id/);
  assert.match(client, /decide\("approve_session"\)/);
  assert.match(client, /decision === "approve_session"/);
});

test('standalone composer sends validated images through the House message API', () => {
  assert.match(html, /id="imageInput" type="file" accept="image\/jpeg,image\/png,image\/webp" multiple hidden/);
  assert.match(html, /id="attachImageBtn"/);
  assert.match(client, /Attach no more than four images per message/);
  assert.match(client, /Combined image size must not exceed 8 MiB/);
  assert.match(client, /file\.size > 6 \* 1024 \* 1024/);
  assert.match(client, /readAsDataURL\(file\)/);
  assert.match(client, /images: imageDataUrls/);
  assert.match(client, /message\.attachments/);
  assert.match(client, /\/attachments\/\$\{encodeURIComponent\(attachment\.id\)\}/);
});

test('chat scroll-follow behavior preserves reader position and exposes an explicit latest control', () => {
  assert.match(client, /const CHAT_BOTTOM_THRESHOLD_PX = 72/);
  assert.match(client, /chatFollowsBottom = isChatNearBottom\(\)/);
  assert.match(client, /function scrollToBottom\(\{ force = false \} = \{\}\)/);
  assert.match(html, /id="backToBottomBtn"/);
});

test('provider uncertainty detail is anchored to its originating partial-turn bubble, not appended at feed bottom', () => {
  const noticeStart = client.indexOf('function showUncertainTurnNotice(turn)');
  const noticeEnd = client.indexOf('\n}', noticeStart) + 2;
  const notice = client.slice(noticeStart, noticeEnd);
  assert.match(notice, /restoreDurableTurnStream/);
  assert.match(notice, /renderLiveStream\(stream\)/);
  assert.doesNotMatch(notice, /showSystemMessage/);
  assert.match(client, /stream\.outcomeNotice = turnOutcomeNotice\(turn\)/);
  assert.match(client, /detail\.className = "live-message-detail"/);
  assert.match(client, /const detailText = isLatest \? \(stream\.outcomeNotice \|\| ""\) : ""/);
  assert.match(client, /if \(detail\.textContent !== detailText\) detail\.textContent = detailText/);
  assert.match(client, /stream\.active \|\| stream\.text \|\| stream\.outcomeNotice/);
  const uncertainHandler = client.match(/source\.addEventListener\("turn\.uncertain", event => \{[\s\S]*?\n    \}\);/)?.[0] || '';
  assert.match(uncertainHandler, /showUncertainTurnNotice/);
  assert.match(uncertainHandler, /status: "interrupted"/);
  assert.match(uncertainHandler, /outcome_uncertain: true/);
  assert.doesNotMatch(uncertainHandler, /showSystemMessage/);
});


test('client recovery UI defers the matching interrupted checkpoint through owner follow-through', () => {
  const start = client.indexOf('function appendResidentWorkRecoveryControls(');
  const end = client.indexOf('function appendLegacyProviderBatchReview(', start + 1);
  const method = client.slice(start, end);

  assert.ok(method.includes('const allRecords = recovery?.items || [];'));
  assert.ok(method.includes('allRecords.filter(record => record.defer_display_until_owner_work_settles !== true)'));
  assert.ok(method.includes('getStandaloneProviderOutcomes(allRecords, providerOutcomes)'));
  assert.ok(method.includes('getStandaloneCapabilityOutcomes(allRecords, capabilityOutcomes)'));
});


test('turn duration is owned by House and pinned beneath the final assistant message', () => {
  assert.match(client, /const turnTimingsByUserMessage = new Map\(\)/);
  assert.match(client, /function applyHouseTurnTiming\(timing\)/);
  assert.match(client, /state\.turn_timings \|\| \[\]/);
  assert.match(client, /payload\.data\?\.timer_tick/);
  assert.match(client, /getHouseTurnTimingForAssistantMessage/);
  assert.match(client, /assistant_message_id/);
  assert.match(client, /finished_at/);
  assert.match(client, /message-turn-duration/);
  assert.match(client, /element\._houseRenderedText \|\| element\.querySelector\("\.message-content"\)\?\.textContent \|\| ""/);
  assert.match(client, /const userMessageId = stream\.userMessageId \|\| ""/);
  assert.match(client, /if \(status\.dataset\.userMessageId !== userMessageId\) status\.dataset\.userMessageId = userMessageId/);
  assert.match(client, /resident-thinking-elapsed/);
  assert.match(client, /live-message-elapsed/);
  assert.doesNotMatch(client, /promptElapsedTimers|activePromptByResident|registerPromptElapsedTicker|finishPromptElapsedTicker|registerPromptElapsedForMessage|setInterval\(tickPromptElapsedTimers/);
  assert.match(html, /\.message-turn-duration/);
});

test('live response rendering batches updates and preserves unchanged message nodes', () => {
  assert.match(client, /stream\.renderFrame = window\.requestAnimationFrame\(\(\) => \{[\s\S]*?renderLiveStreamNow\(stream\)/);
  assert.match(client, /message\._houseRenderedText !== item\.text/);
  assert.match(client, /const alreadyInOrder = stream\.elements\.every/);
  assert.match(client, /window\.cancelAnimationFrame\(stream\.renderFrame\)/);
});

test('standalone message history uses the House owner display name without an admin-only input', () => {
  assert.doesNotMatch(html, /id=["']ownerDisplayName["']/);
  const renderer = client.match(/function renderMessage\(message\) \{[\s\S]*?\n\}/)?.[0] || '';
  assert.match(client, /let ownerDisplayName = "Owner";/);
  assert.match(client, /async function loadOwnerDisplayName\(\)/);
  assert.match(client, /const configuredName = result\.data\?\.owner_display_name;/);
  assert.match(client, /if \(currentAccessRole === "owner"\) await loadOwnerDisplayName\(\);/);
  assert.match(renderer, /speaker\.textContent = ownerDisplayName;/);
  assert.doesNotMatch(renderer, /getElementById\(["']ownerDisplayName["']\)/);
  assert.doesNotMatch(renderer, /speaker\.textContent = ownerDisplayName\s*\|\|/);
});

test('live chat updates preserve DOM nodes and skip unchanged snapshot work', () => {
  const renderStart = client.indexOf('function renderLiveStreamNow(stream)');
  const renderEnd = client.indexOf('function renderActiveStreamsForResident', renderStart);
  const liveRenderer = client.slice(renderStart, renderEnd);
  assert.ok(liveRenderer.includes('const renderMode = stream.active ? "plain" : "markdown"'));
  assert.ok(liveRenderer.includes('textNode.data = item.text'));
  assert.ok(liveRenderer.includes('if (elapsedLabel.textContent !== elapsedText) elapsedLabel.textContent = elapsedText;'));
  assert.ok(liveRenderer.includes('if (detail.textContent !== detailText) detail.textContent = detailText;'));
  assert.ok(liveRenderer.includes('if (message.title !== messageTitle) message.title = messageTitle;'));
  assert.ok(liveRenderer.includes('renderMarkdown(content, item.text)'));
  assert.ok(html.includes('.live-stream-message[data-render-mode="plain"] .message-content { white-space: pre-wrap; }'));
  assert.ok(client.includes('if (changedOnly && !stream.snapshotRenderPending) continue;'));
  assert.ok(client.includes('renderActiveStreamsForResident(residentId, { changedOnly: true })'));
  assert.ok(liveRenderer.includes('renderToolUseGroupElement(message, item.calls, residentName)'));
  assert.ok(client.includes('threadSignature !== conversationThreadOptionsSignature'));
  assert.ok(client.includes('targetSignature !== conversationTargetOptionsSignature'));
});

test('resident palette reconciliation does not rewrite unchanged CSS variables', () => {
  const start = client.indexOf('function applyResidentPalette(palette)');
  const end = client.indexOf('\n}', start) + 2;
  const applyPalette = client.slice(start, end);
  assert.ok(applyPalette.includes('root.style.getPropertyValue(variable).trim().toLowerCase() !== value.toLowerCase()'));
  assert.ok(applyPalette.includes('else if (root.style.getPropertyValue(variable))'));
});

test('optimistic message bubbles hydrate persisted image attachments', () => {
  const renderStart = client.indexOf('function renderMessage(message)');
  const renderEnd = client.indexOf('function renderConversationMessages', renderStart);
  const renderer = client.slice(renderStart, renderEnd);
  assert.ok(renderer.includes('renderMessageAttachments(existing, message)'),
    'a canonical message must hydrate an already-rendered optimistic bubble');
  assert.ok(renderer.includes('renderMessageAttachments(messageDiv, message)'));
  const helperStart = client.indexOf('function renderMessageAttachments(messageDiv, message)');
  const helperEnd = client.indexOf('\n}', helperStart) + 2;
  const helper = client.slice(helperStart, helperEnd);
  assert.ok(helper.includes('message.attachments'));
  assert.ok(helper.includes('image.dataset.attachmentId = attachment.id'));
  assert.ok(helper.includes('renderedIds.has(attachment.id)'), 'repeated snapshots must not duplicate images');
  assert.ok(helper.includes('void loadConversationAttachmentImage(image, attachmentUrl)'));
  const loaderStart = client.indexOf('async function loadConversationAttachmentImage(image, attachmentUrl)');
  const loaderEnd = client.indexOf('\n}', loaderStart) + 2;
  const loader = client.slice(loaderStart, loaderEnd);
  assert.ok(loader.includes('await apiFetch(attachmentUrl'), 'private attachment reads use the authenticated API wrapper');
  assert.ok(loader.includes('image.src = objectUrl'), 'images render from a temporary object URL after validation');
});

test('uncertain turn events clear the Stop control and explain owner recovery', () => {
  const start = client.indexOf('source.addEventListener("turn.uncertain"');
  const end = client.indexOf('for (const type of ["turn.completed", "turn.failed", "turn.cancelled"])', start);
  const handler = client.slice(start, end);
  assert.ok(handler.includes("activeTurnId = null;"));
  assert.ok(handler.includes("activeTurnOutcomeUncertain = false;"));
  assert.ok(handler.includes("setResidentThinking(false);"));
  assert.ok(handler.includes('status: "interrupted"'));

  assert.ok(client.includes("Admin → Recovery"));
  assert.ok(!handler.includes("activeTurnOutcomeUncertain = true;"),
    "provider uncertainty belongs in recovery state, not the active-turn control");
});

test('resident thinking status uses the selected resident name', () => {
  const start = client.indexOf('function setResidentThinking(');
  const end = client.indexOf('\n}', start) + 2;
  const thinking = client.slice(start, end);
  assert.ok(thinking.includes('residents.find(item => item.id === selectedResidentId)'));
  assert.ok(thinking.includes('model_processing: `${residentName} is processing the request...`'));
  assert.ok(thinking.includes('model_thinking: `${residentName} is thinking; private reasoning is hidden...`'));
  assert.ok(thinking.includes('waiting_for_model_slot: "Waiting for an inference slot..."'));
  assert.ok(!thinking.includes('The model') && !thinking.includes('Model is'));
});

test('progress events preserve the runtime phase and canonical turn state', () => {
  const start = client.indexOf('source.addEventListener("turn.progress"');
  const end = client.indexOf('source.addEventListener("tool.call.status"', start);
  const handler = client.slice(start, end);
  assert.ok(handler.includes("payload.data?.turn_status || payload.data?.status || \"running\""));
  assert.ok(handler.includes("const status = payload.data?.status;"),
    "the live label must use the actual progress phase");
  assert.ok(handler.includes('residents.find(item => item.id === payload.resident_id)'));
  assert.ok(handler.includes('model_processing: `${residentName} is processing…`'));
  assert.ok(handler.includes('model_thinking: `${residentName} is thinking · private reasoning hidden…`'));
  assert.ok(handler.includes('resident_model_handoff: `${residentName} is consulting a specialist…`'));
  assert.ok(handler.includes('resident_model_returned: `Specialist work complete · ${residentName} is continuing…`'));
  assert.ok(handler.includes('waiting_for_model_slot: "Waiting for an inference slot…"'));
});


test('standalone client supports native HTTPS on LAN with exact allowed browser origins', () => {
  assert.match(server, /CLIENT_TLS_KEY_FILE/);
  assert.match(server, /CLIENT_TLS_CERT_FILE/);
  assert.match(server, /https\.createServer\(tlsOptions, requestHandler\)/);
  assert.match(server, /CLIENT_ALLOWED_ORIGINS/);
  assert.match(clientOrigin, /allowedOrigins\.has\(parsed\.origin\)/);
  assert.match(clientOrigin, /originPort !== port/);
  assert.ok(
    clientOrigin.indexOf('if (allowedOrigins.has(parsed.origin))') <
      clientOrigin.indexOf('const originPort'),
    'explicit public origins must be checked before the internal listener port',
  );
  assert.match(server, /if \(!isLoopbackBindHost\(HOST\) && !CLIENT_TLS_ENABLED && !allowInsecureRemote\)/);
});

test('client-facing session cookies gain Secure when TLS terminates in the client server', () => {
  const houseCookies = [
    'house_owner_session=opaque; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800',
    'house_user_session=opaque; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800; Secure',
  ];
  assert.deepEqual(
    namespaceHouseSessionCookiesForClient(houseCookies, true),
    [
      'house_client_owner_session=opaque; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800; Secure',
      'house_client_user_session=opaque; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800; Secure',
    ],
  );
  assert.deepEqual(
    namespaceHouseSessionCookiesForClient(houseCookies, false),
    [
      'house_client_owner_session=opaque; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800',
      'house_client_user_session=opaque; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800; Secure',
    ],
  );
});


test('active turn elapsed time is interpolated locally without server heartbeat events', () => {
  assert.match(client, /elapsed_observed_at_ms: Date\.now\(\)/);
  assert.match(client, /baseElapsed \+ Math\.max\(0, Date\.now\(\) - observedAt\)/);
  assert.match(client, /window\.setInterval\(\(\) => \{\s*if \(document\.hidden\) return;\s*for \(const userMessageId of new Set\(activeTurnMessageByResident\.values\(\)\)\) \{\s*updateTurnElapsedDisplay\(userMessageId\);\s*\}\s*\}, 1000\)/);
});

test('interjection bubbles render after the exact turn they interrupt', () => {
  assert.match(client, /function placeInterjectionAfterTargetTurn\(messageElement, targetTurnId\)/);
  assert.match(client, /timing\.turn_id === targetTurnId/);
  assert.match(client, /liveTurnStreams\.get\(targetTurnId\)/);
  assert.match(client, /cursor\.dataset\.streamTurnId === targetTurnId/);
  assert.match(client, /cursor\.dataset\.toolTurnId === targetTurnId/);
  assert.match(client, /dataset\.interjectionAfterTurnId = metadata\.interjection_after_turn_id/);
  assert.match(client, /placeInterjectionAfterTargetTurn\(messageDiv, interjectionTargetTurnId\)/);
  assert.match(client, /for \(const interjection of chatContainer\.querySelectorAll\("\.message\.user\[data-interjection-after-turn-id\]"\)\)/);
  assert.match(client, /originLabel\.textContent = "Interjection"/);
});
