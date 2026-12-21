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
  assert.match(ui, /function describeSystemPauseReason/);
  assert.match(ui, /ownerPaused && systemPaused/);
  assert.match(ui, /Paused by owner/);
  assert.match(ui, /Paused by House/);
  assert.match(ui, /state\.system_pause_reason/);
  assert.match(ui, /state\?\.owner_paused \|\| state\?\.system_paused/);
  assert.match(ui, /This is an owner pause and will not page the Doctor/);
});


test("standalone resident cards show live activity with pause state separated", () => {
  const start = ui.indexOf("function renderResidentList()");
  const end = ui.indexOf("function updateResidentLiveActivity(", start);
  const renderer = ui.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.ok(renderer.includes("residentLifecycleLabel(lifecycleState)"), "active residents show lifecycle activity instead of a generic Active label");
  assert.ok(renderer.includes("residentPauseLabel(lifecycleState)"), "pause state is rendered separately from active prompt status");
  assert.ok(renderer.includes("resident-pause-indicator"), "pause status has a distinct visual indicator");
  assert.ok(renderer.includes('pause.dataset.kind = safetyHold ? "safety" : "owner"'), "House safety holds are distinguishable from owner pauses");
  assert.match(ui, /function residentPauseLabel\(state\)/);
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
  assert.match(ui, /function houseUiSurfaceIsInUse\\(surface\\)/);
  assert.match(ui, /surface\\.matches\\(":hover"\\)/);
  assert.match(ui, /function updateHouseUiSurface\\(surface, update\\)/);
  assert.match(ui, /deferredHouseUiUpdates\\.set\\(surface, update\\)/);
  assert.match(ui, /selection\\.anchorNode/);
  assert.match(ui, /document\\.addEventListener\\("selectionchange"/);
  assert.match(ui, /function setHouseUiText\\(element, value\\)/);
});

test('resident sidebar refreshes reconcile stable cards and update only the affected live card', () => {
  assert.match(ui, /const residentListItemCache = new Map\\(\\)/);
  const start = ui.indexOf('function renderResidentListNow()');
  const end = ui.indexOf('function updateResidentLiveActivity(', start);
  const renderer = ui.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.match(renderer, /residentList\\.insertBefore\\(entry\\.item, current\\)/);
  assert.doesNotMatch(renderer, /residentList\\.innerHTML = ""/);
  const liveStart = ui.indexOf('function updateResidentLiveActivity(');
  const liveEnd = ui.indexOf('function describeSystemPauseReason(', liveStart);
  assert.match(ui.slice(liveStart, liveEnd), /updateResidentListItem\\(resident\\)/);
});

test('tool-use notices keep their disclosure and call rows stable across snapshots', () => {
  const start = ui.indexOf('function renderToolUseGroupElement(group, calls, residentName)');
  const end = ui.indexOf('function renderToolCallNotice(', start);
  const renderer = ui.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.match(renderer, /updateHouseUiSurface\\(group/);
  assert.match(renderer, /existingRows = new Map/);
  assert.match(renderer, /callList\\.insertBefore\\(row, current\\)/);
  assert.doesNotMatch(renderer, /group\\.replaceChildren/);
});

test('inference usage history reconciles keyed rows and skips unchanged snapshots', () => {
  assert.match(ui, /const inferenceUsageSnapshotSignatures = new Map\\(\\)/);
  assert.match(ui, /function renderInferenceUsageHistory\\(invocations\\)/);
  assert.match(ui, /const inferenceUsageRows = new Map\\(\\)/);
  assert.match(ui, /inferenceUsageSnapshotSignatures\\.get\\(residentId\\) === signature/);
});
