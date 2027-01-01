import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const client = await readFile(new URL('../src/ui/client.js', import.meta.url), 'utf8');
const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const designSystemCss = await readFile(new URL('../src/ui/design-system.css', import.meta.url), 'utf8');

test('the normal composer sends corrections as exact-turn interruptions', () => {
  assert.doesNotMatch(html, /id="interjectBtn"/);
  assert.doesNotMatch(client, /interjectActiveWorkRun/);
  assert.match(client, /async function sendMessage\(\)/);
  assert.match(client, /activeConversationTurnFor\(targetResidentId, activeConversationId\)/);
  assert.match(client, /interjection_after_turn_id: interjectionTargetTurnId/);
  assert.match(client, /TURN_INTERRUPTION_PENDING/);
});

test('the composer remains available during an active response', () => {
  assert.match(client, /const canInterrupt = Boolean\(activeConversationTurnFor/);
  assert.match(client, /busy && !canInterrupt/);
  assert.match(client, /correction; the active response will be interrupted and reconsidered/);
});


test('interrupted partial assistant responses remain visible and are marked unfinished', () => {
  assert.match(client, /const isInterjectionYield = message\.role === "assistant"/);
  assert.doesNotMatch(client, /metadata\.source === "house_cooperative_yield"[\s\S]{0,240}existing\?\.remove\(\)[\s\S]{0,80}return;/);
  assert.match(client, /messageDiv\.classList\.add\("message-interrupted"\)/);
  assert.match(client, /originLabel\.textContent = "Response interrupted"/);
  assert.match(client, /stream\.terminalStatus = "interrupted"/);
  assert.match(client, /Response interrupted · partial output preserved/);
  assert.match(designSystemCss, /\.message\.message-interrupted\s*\{\s*border-style:\s*dashed/);
});

test('yielded live output is retained until its canonical transcript message reconciles', () => {
  assert.match(client, /Keep the partial output visible until the canonical yielded/);
  assert.doesNotMatch(client, /if \(type === "turn\.completed" && payload\.data\?\.yielded_for_interjection === true\) \{\s*removeLiveStream/);
  assert.match(client, /reconcileLiveStreamWithMessage\(message\)/);
});
