import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const designSystemCss = await readFile(new URL('../src/ui/design-system.css', import.meta.url), 'utf8');
const server = await readFile(new URL('../server.js', import.meta.url), 'utf8');
const client = await readFile(new URL('../src/ui/client.js', import.meta.url), 'utf8');

test('Standalone client design system: resident-aware workspace header is present and updated from House data', () => {
  assert.ok(html.includes('class="workspace-header"'));
  assert.ok(html.includes('id="workspaceResidentName"'));
  assert.ok(html.includes('id="workspaceResidentMeta"'));
  assert.ok(client.includes('function updateWorkspaceHeader()'));
  assert.ok(client.includes('workspaceResidentName.textContent'));
  assert.ok(client.includes('updateWorkspaceHeader();'));
});

test('Standalone client design system: all ten resident palette tokens remain the design-system color source', () => {
  const tokens = ['--house-bg', '--house-surface', '--house-text', '--house-muted', '--house-primary', '--house-accent', '--house-user-message', '--house-assistant-message', '--house-border', '--house-link'];
  for (const token of tokens) assert.ok(designSystemCss.includes(token), 'missing semantic palette token ' + token);
});

test('Standalone client design system: scrollbars are slim, palette-aware, and preserve native scrolling', () => {
  assert.ok(designSystemCss.includes('scrollbar-width: thin'));
  assert.ok(designSystemCss.includes('::-webkit-scrollbar-thumb'));
  assert.ok(designSystemCss.includes('scrollbar-color:'));
  assert.ok(!html.includes('scroll-behavior: smooth'));
});

test('Standalone client design system: reduced motion and responsive workspace layouts are supported', () => {
  assert.ok(designSystemCss.includes('prefers-reduced-motion: reduce'));
  assert.ok(designSystemCss.includes('max-width: 680px'));
  assert.ok(designSystemCss.includes('workspace-header'));
});

test('resident operational status indicators follow the active palette', () => {
  assert.ok(designSystemCss.includes('data-mode="normal"] .host-resource-status-dot { background: var(--house-primary'));
  assert.ok(designSystemCss.includes('data-mode="constrained"] .host-resource-status-dot { background: var(--house-accent'));
  assert.ok(designSystemCss.includes('data-mode="critical"] .host-resource-status-dot { background: var(--house-link'));
  assert.ok(designSystemCss.includes('.resident-work-recovery-attention, .resident-work-recovery-blockers'));
});

test('Standalone client workspace navigation remains touch-friendly and scrollable on narrow screens', () => {
  assert.match(html, /\.house-workspace-tabs\s*\{[\s\S]*?overflow-x:\s*auto/);
  assert.match(html, /\.house-workspace-tabs\s*\{[\s\S]*?overscroll-behavior-x:\s*contain/);
  assert.match(html, /\.house-workspace-tabs button\s*\{[\s\S]*?min-width:\s*44px[\s\S]*?min-height:\s*44px/);
  assert.match(html, /@media \(max-width:\s*680px\)\s*\{[\s\S]*?\.house-workspace-tabs\s*\{[^}]*padding:\s*8px 12px/);
  assert.ok(!html.includes('scroll-behavior: smooth'));
});

test('Standalone client loads and fingerprints the shared design-system stylesheet', () => {
  assert.ok(html.includes('<link rel="stylesheet" href="/src/ui/design-system.css">'));
  assert.ok(server.includes("path.join(__dirname, 'src/ui/design-system.css')"));
  assert.ok(server.includes('href="/src/ui/design-system.css?v='));
  assert.ok(server.includes("'.css': 'text/css; charset=utf-8'"));
});

test('standalone client exposes a keyboard skip link to its focusable main workspace', () => {
  assert.ok(html.includes('<a class="house-skip-link" href="#mainContent">Skip to main content</a>'));
  assert.ok(html.includes('<main class="main" id="mainContent" tabindex="-1">'));
  assert.match(designSystemCss, /\.house-skip-link\s*\{[\s\S]*?transform:\s*translateY\(calc\(-100% - 20px\)\)/);
  assert.match(designSystemCss, /\.house-skip-link:focus,\s*\.house-skip-link:focus-visible\s*\{[^}]*transform:\s*translateY\(0\)/);
});
