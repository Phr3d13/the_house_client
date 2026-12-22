import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const ui = await readFile(new URL('../src/ui/client.js', import.meta.url), 'utf8');
const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');

test('standalone client attributes live and persisted tool notices to the originating resident', () => {
  assert.match(ui, /function residentNameForToolCall/);
  assert.match(ui, /residentNameForToolCall\(call\)/);
  assert.match(ui, /residentNameForToolCall\(stream\.residentId\)/);
  assert.doesNotMatch(ui, /Jarvis (?:requested|used|is using|tried|did not execute|is waiting)/);
});

test('standalone palette library opens from the workspace header instead of the message history', () => {
  assert.ok(html.includes('id="paletteLibraryToggle"'));
  assert.ok(html.includes('id="paletteLibraryPopover"'));
  assert.ok(ui.includes('paletteLibraryPopover.appendChild(panel)'));
  const start = ui.indexOf('function renderPaletteLibrary(');
  const end = ui.indexOf('const inferenceUsagePanel', start);
  const renderer = ui.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.ok(!renderer.includes('chatContainer.appendChild(panel)'));
  assert.ok(ui.includes('event.key !== "Escape"'));
});

test('standalone client restores the last selected resident and valid conversation across reloads', () => {
  assert.ok(ui.includes('rememberResidentSelection(residentId)'));
  assert.ok(ui.includes('rememberedResidentSelection()'));
  assert.ok(ui.includes('resolveResidentSelection(residents, rememberedResidentSelection())'));
  assert.ok(ui.includes('resolveConversationSelection('));
  assert.ok(ui.includes('rememberConversationSelection(selectedResidentId, targetConversationId)'));
  assert.ok(ui.includes('readActiveConversationId('));
  assert.ok(!ui.includes('sessionStorage.getItem("house.activeConversation.'));
});
test('standalone client exposes preview, restore, favorites, duplicates, and editable palette variations', () => {
  for (const label of ['Preview', 'Restore / apply', 'Favorite', 'Duplicate', 'Customize', 'Save variation', 'Save to library only']) {
    assert.ok(ui.includes(label), `missing palette library control: ${label}`);
  }
  assert.match(ui, /visual-identity\/library/);
  assert.match(ui, /created_by/);
  assert.match(ui, /approvedDate/);
  assert.match(ui, /Created by/);
  assert.match(ui, /visual-identity\/proposals/);
});


test('standalone resident lifecycle distinguishes owner pauses from House safety holds', () => {
  assert.match(ui, /deferred_provider_lane: "Waiting for provider\/model lane recovery"/);
  assert.match(ui, /function describeSystemPauseReason/);
  assert.match(ui, /ownerPaused && systemPaused/);
  assert.match(ui, /Paused by owner/);
  assert.match(ui, /Paused by House/);
  assert.match(ui, /state\.system_pause_reason/);
  assert.match(ui, /state\?\.owner_paused \|\| state\?\.system_paused/);
  assert.match(ui, /This is an owner pause and will not page the Doctor/);
});


test("standalone resident cards show live activity with pause state separated", () => {
  const start = ui.indexOf("function updateResidentListItemNow(resident)");
  const end = ui.indexOf("function updateResidentListItem(resident)", start);
  const renderer = ui.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.ok(renderer.includes("residentLifecycleLabel(lifecycleState)"), "active residents show lifecycle activity instead of a generic Active label");
  assert.ok(renderer.includes("residentPauseLabel(lifecycleState)"), "pause state is rendered separately from active prompt status");
  assert.ok(ui.includes('pause.className = "resident-pause-indicator"'), "pause status has a distinct visual indicator");
  assert.ok(renderer.includes('entry.pause.dataset.kind = lifecycleState?.system_paused'), "House safety holds are distinguishable from owner pauses");
  assert.ok(ui.includes("function residentPauseLabel(state)"));
});

test("standalone resident sidebar respects House visibility and avoids duplicate lifecycle labels", () => {
  const listStart = ui.indexOf("function renderResidentListNow()");
  const listEnd = ui.indexOf("function renderResidentList()", listStart);
  const listRenderer = ui.slice(listStart, listEnd);
  assert.match(listRenderer, /currentAccessRole === "user" \|\| resident\.sidebar_visible !== false/);
  assert.match(listRenderer, /visibleResidents\.forEach/);

  const controlsStart = ui.indexOf("function appendResidentLifecycleControls(");
  const controlsEnd = ui.indexOf("async function refreshResidentWorkRecovery(", controlsStart);
  const controls = ui.slice(controlsStart, controlsEnd);
  assert.doesNotMatch(controls, /summary\.className = "resident-status"/);
  assert.match(ui, /if \(!state\) return "";/);
});

test("standalone provider uncertainty opens the House owner recovery workflow", () => {
  const controlsStart = ui.indexOf("function updateTurnControls()");
  const controlsEnd = ui.indexOf("function setResidentThinking(", controlsStart);
  const controls = ui.slice(controlsStart, controlsEnd);
  assert.match(controls, /Review required/);
  assert.match(ui, /async function openStoppedTurnRecovery\(\)/);
  const cancelStart = ui.indexOf("async function cancelActiveTurn()");
  const cancelEnd = ui.indexOf("\n}", cancelStart) + 2;
  assert.match(ui.slice(cancelStart, cancelEnd), /activeTurnId && activeTurnOutcomeUncertain/);

  const streamStart = ui.indexOf('source.addEventListener("turn.uncertain"');
  const streamEnd = ui.indexOf('for (const type of ["turn.completed"', streamStart);
  const handler = ui.slice(streamStart, streamEnd);
  assert.match(handler, /refreshResidentWorkRecovery\(payload\.resident_id\)/);
  assert.match(handler, /refreshResidentLifecycles\(\)/);
  assert.match(handler, /residentWorkRecoveryOpen\.add\(payload\.resident_id\)/);
});

test("standalone chat and work-run surfaces retain server-compatible layout styles", () => {
  assert.match(html, /\.chat-container\s*\{[^}]*flex:\s*1 1 0;[^}]*overscroll-behavior:\s*contain;/);
  assert.match(html, /\.resident-work-runs\s*\{\s*margin-top:\s*5px;/);
  assert.match(html, /\.resident-work-run-actions\s*\{[^}]*display:\s*flex;[^}]*flex-wrap:\s*wrap;/);
});

test("standalone chat identifies owner interjections and labels live resident streams", () => {
  assert.ok(ui.includes('messageSource === "owner_interjection"'));
  assert.ok(ui.includes('originLabel.textContent = "Owner · Interjection"'));
  const start = ui.indexOf("function renderLiveStreamNow(");
  const end = ui.indexOf("function renderActiveStreamsForResident(", start);
  const renderer = ui.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.match(renderer, /speaker\.textContent = residents\.find\(item => item\.id === stream\.residentId\)/);
  assert.ok(renderer.includes("message.append(speaker, content, status, detail)"));
});


test("standalone private image attachments use authenticated loading and revoke object URLs", () => {
  assert.match(ui, /async function loadConversationAttachmentImage\(image, attachmentUrl\)/);
  assert.ok(ui.includes("await apiFetch(attachmentUrl, { cache: \"force-cache\" })"), "attachment loads use the authenticated API wrapper");
  assert.ok(ui.includes("const blob = await response.blob()"));
  assert.ok(ui.includes('if (!blob.type.startsWith("image/"))'), "non-image responses are not rendered as images");
  assert.ok(ui.includes("URL.createObjectURL(blob)"));
  assert.ok(ui.includes("URL.revokeObjectURL(objectUrl)"), "temporary image URLs are released after decoding or failure");
  assert.ok(ui.includes("void loadConversationAttachmentImage(image, attachmentUrl)"));
});


test('standalone client defers background UI replacement while a surface is in use', () => {
  for (const fragment of [
    'function houseUiSurfaceIsInUse(surface)',
    'surface.matches("[data-house-hover-lock]:hover")',
    'surface.querySelector("[data-house-hover-lock]:hover")',
    'active.matches(',
    "[contenteditable='true']",
    'function updateHouseUiSurface(surface, update)',
    'deferredHouseUiUpdates.set(surface, update)',
    'selection.anchorNode',
    'document.addEventListener("selectionchange"',
    'function setHouseUiText(element, value)',
  ]) assert.ok(ui.includes(fragment), 'missing UI preservation behavior: ' + fragment);
  assert.match(html, /id="paletteLibraryPopover"[^>]*data-house-hover-lock/);
});

test('resident sidebar refreshes reconcile stable cards and update only the affected live card', () => {
  assert.ok(ui.includes('const residentListItemCache = new Map()'));
  const start = ui.indexOf('function renderResidentListNow()');
  const end = ui.indexOf('function updateResidentLiveActivity(', start);
  const renderer = ui.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.ok(renderer.includes('residentList.insertBefore(entry.item, current)'));
  assert.equal(renderer.includes('residentList.innerHTML = ""'), false);
  const liveStart = ui.indexOf('function updateResidentLiveActivity(');
  const liveEnd = ui.indexOf('function describeSystemPauseReason(', liveStart);
  assert.ok(ui.slice(liveStart, liveEnd).includes('updateResidentListItem(resident)'));
});

test('tool-use notices keep their disclosure and call rows stable across snapshots', () => {
  const start = ui.indexOf('function renderToolUseGroupElement(group, calls, residentName)');
  const end = ui.indexOf('function renderToolCallNotice(', start);
  const renderer = ui.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.ok(renderer.includes('updateHouseUiSurface(group'));
  assert.ok(renderer.includes('existingRows = new Map'));
  assert.ok(renderer.includes('callList.insertBefore(row, current)'));
  assert.equal(renderer.includes('group.replaceChildren'), false);
});

test('inference usage history reconciles keyed rows and skips unchanged snapshots', () => {
  assert.ok(ui.includes('const inferenceUsageSnapshotSignatures = new Map()'));
  assert.ok(ui.includes('function renderInferenceUsageHistory(invocations)'));
  assert.ok(ui.includes('const inferenceUsageRows = new Map()'));
  assert.ok(ui.includes('inferenceUsageSnapshotSignatures.get(residentId) === signature'));
});


test("standalone client distinguishes unavailable owner autonomy metadata from an explicit disabled setting", () => {
  const start = ui.indexOf("function updateResidentListItemNow(resident)");
  const end = ui.indexOf("function updateResidentListItem(resident)", start);
  const renderer = ui.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.match(renderer, /currentAccessRole === "user"\s*\?\s*typeof resident\.public_status\?\.autonomy_enabled === "boolean"\s*:\s*typeof resident\.autonomy\?\.enabled === "boolean"/);
  assert.match(renderer, /Autonomy: Checking/);
  assert.match(renderer, /Autonomy: Unavailable/);
  assert.match(ui, /async function refreshMissingResidentAutonomySettings\(\)/);
  assert.match(ui, /if \(currentAccessRole !== "owner"\) return;/);
  assert.match(ui, /\/residents\/\$\{encodeURIComponent\(resident\.id\)\}\/autonomy/);
  assert.match(html, /\.resident-autonomy\.unavailable/);
});


test("human-user resident cards show lifecycle, autonomy, and pause state without owner-only controls", () => {
  const start = ui.indexOf("function updateResidentListItemNow(resident)");
  const end = ui.indexOf("function updateResidentListItem(resident)", start);
  const renderer = ui.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.match(renderer, /resident\.public_status\?\.status/);
  assert.match(renderer, /resident\.public_status\?\.paused === true \? "Paused" : ""/);
  assert.match(renderer, /typeof resident\.public_status\?\.autonomy_enabled === "boolean"/);
  assert.match(renderer, /resident\.public_status\.autonomy_enabled/);
  assert.match(renderer, /setHouseUiText\(entry\.autonomy, "Autonomy: " \+ \(autonomyEnabled \? "Enabled" : "Disabled"\)\)/);
  assert.match(renderer, /entry\.pause\.title = currentAccessRole === "user"/);
  assert.match(renderer, /entry\.lifecycleControls\.replaceChildren\(\)/);
  assert.match(renderer, /entry\.workRunControls\.replaceChildren\(\)/);
  assert.match(renderer, /entry\.workRecoveryControls\.replaceChildren\(\)/);
  assert.doesNotMatch(renderer, /Shared with you|resident-access-label/);
});

test('owner resident cards expose a wake action for current and legacy resident-chosen rest', () => {
  const start = ui.indexOf('function appendResidentLifecycleControls(');
  const end = ui.indexOf('async function refreshResidentWorkRecovery', start);
  const controls = ui.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.match(controls, /state\?\.mode === "asleep"/);
  assert.match(controls, /state\?\.rest_kind === "resident_choice" \|\| state\?\.reason === "resident_rest"/);
  assert.match(controls, /addButton\("wake", "Wake"/);
  assert.match(controls, /Explicitly wake the resident and end their open-ended rest choice/);
});

