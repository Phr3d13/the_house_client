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
