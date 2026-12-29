import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const spaceRailCss = await readFile(new URL('../src/ui/space-rail.css', import.meta.url), 'utf8');

test('standalone client tracks the dynamic viewport so the bottom edge remains reachable', () => {
  assert.match(html, /<meta name="viewport" content="[^"]*interactive-widget=resizes-content/);
  assert.match(html, /body\s*\{[^}]*height:\s*100vh;\s*height:\s*100dvh;/s);
  assert.match(html, /\.app\s*\{[^}]*height:\s*100vh;\s*height:\s*100dvh;/s);
  assert.match(spaceRailCss, /\.house-space-shell\{[^}]*inset:0 0 auto;[^}]*height:100vh;height:100dvh;/);
});

test('room-first flex regions reserve their headers and give remaining height to scrollable content', () => {
  assert.match(spaceRailCss, /\.house-space-context-header\{flex:0 0 auto;/);
  assert.match(spaceRailCss, /\.house-space-context-content\{flex:1 1 auto;min-height:0;[^}]*overflow-y:auto/);
  assert.match(spaceRailCss, /\.house-space-main-header\{display:flex;flex:0 0 auto;/);
  assert.match(spaceRailCss, /\.house-space-main-content\{flex:1 1 0;min-height:0;[^}]*overflow:auto/);
});

test('room conversation uses the available height instead of a forced 100-percent thread height', () => {
  const threadRule = spaceRailCss.match(/\.house-room-thread\{([^}]*)\}/)?.[1] || '';
  assert.match(threadRule, /flex:1 1 0/);
  assert.match(threadRule, /min-height:0/);
  assert.doesNotMatch(threadRule, /height:100%/);
  assert.match(spaceRailCss, /\.house-room-messages\{[^}]*flex:1 1 auto;[^}]*min-height:0;[^}]*overflow:auto/);
  assert.match(spaceRailCss, /\.house-room-composer\{display:flex;flex:0 0 auto;/);
});

test('full-height destination panels keep an explicit scroll boundary', () => {
  assert.match(spaceRailCss, /\.house-space-direct-messages-area\{display:flex;flex:1 1 0;[^}]*min-height:0;[^}]*overflow:auto/);
  assert.match(spaceRailCss, /\.house-space-work-area\{display:flex;flex:1 1 0;[^}]*min-height:0;[^}]*overflow:auto/);
});

test('legacy workspace grid is bounded by the viewport and allows its sidebar to shrink', () => {
  const clientDesignCss = html.match(/<style id="house-client-only-design-system">([\\s\\S]*?)<\\/style>/)?.[1] || '';
  const appRule = clientDesignCss.match(/\\.app\\s*\\{([^}]*)\\}/)?.[1] || '';
  const sidebarRule = clientDesignCss.match(/\\.sidebar\\s*\\{([^}]*)\\}/)?.[1] || '';
  assert.match(appRule, /display:\\s*grid/);
  assert.match(appRule, /grid-template-rows:\\s*minmax\\(0,\\s*1fr\\)/);
  assert.match(sidebarRule, /min-height:\\s*0/);
  assert.match(clientDesignCss, /@media \\(max-width: 760px\\)[\\s\\S]*?grid-template-rows:\\s*auto minmax\\(104px, auto\\) minmax\\(0, 1fr\\)/);
});
