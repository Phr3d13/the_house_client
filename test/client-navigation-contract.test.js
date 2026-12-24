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
