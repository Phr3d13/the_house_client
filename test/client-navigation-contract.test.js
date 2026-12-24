import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { STANDALONE_CLIENT_WORKSPACES } from "../src/ui/navigation-model.js";

const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
const controller = await readFile(new URL("../src/ui/client.js", import.meta.url), "utf8");

test("standalone client markup contains each manifest workspace tab and panel", () => {
    for (const workspace of STANDALONE_CLIENT_WORKSPACES) {
        assert.ok(html.includes(`id="${workspace.tabId}"`), `missing workspace tab ${workspace.tabId}`);
        assert.ok(html.includes(`id="${workspace.panelId}"`), `missing workspace panel ${workspace.panelId}`);
    }
});

test("standalone client controller resolves destinations and role visibility from the manifest", () => {
    assert.ok(controller.includes('from "./navigation-model.js"'));
    assert.ok(controller.includes("resolveAvailableNavigationEntryId("));
    assert.ok(controller.includes("STANDALONE_CLIENT_WORKSPACES"));
    assert.ok(controller.includes("getVisibleNavigationEntries([workspace], currentAccessRole)"));
});

test("standalone workspace tabs expose ARIA relationships and keyboard navigation", () => {
    assert.ok(html.includes('id="houseWorkspaceTabs" role="tablist"'));
    for (const workspace of STANDALONE_CLIENT_WORKSPACES) {
        assert.ok(html.includes(`id="${workspace.tabId}"`));
        assert.ok(html.includes(`role="tab"`));
        assert.ok(html.includes(`aria-controls="${workspace.panelId}"`));
        assert.ok(html.includes(`id="${workspace.panelId}"`));
        assert.ok(html.includes(`aria-labelledby="${workspace.tabId}"`));
        assert.ok(html.includes('role="tabpanel"'));
    }
    assert.ok(controller.includes('tab.setAttribute("aria-selected", String(active))'));
    assert.ok(controller.includes("tab.tabIndex = active ? 0 : -1"));
    assert.ok(controller.includes("resolveNextNavigationEntryId("));
    assert.ok(controller.includes('workspaceTabs?.addEventListener("keydown"'));
    assert.ok(controller.includes("nextTab.focus()"));
});

test("standalone workspace tablist explicitly identifies its horizontal orientation", () => {
    assert.ok(html.includes('role="tablist" aria-label="Workspace" aria-orientation="horizontal"'));
});
