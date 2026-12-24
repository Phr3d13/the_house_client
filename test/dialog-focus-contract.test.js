import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
const controller = await readFile(new URL("../src/ui/client.js", import.meta.url), "utf8");

test("standalone authentication dialog uses shared initial-focus and restoration behavior", () => {
    assert.ok(controller.includes('from "./dialog-focus.js"'));
    assert.match(controller, /createDialogFocusManager\(ownerLoginModal\)/);
    assert.ok(controller.includes("ownerLoginDialogFocus.activate({ initialFocus: ownerApiKeyInput });"));
    assert.ok(controller.includes("ownerLoginDialogFocus.deactivate();"));
    assert.match(html, /id="ownerLoginModal" role="dialog" aria-modal="true"/);
});

test("standalone settings dialog traps focus and supports Escape dismissal", () => {
    assert.match(controller, /createDialogFocusManager\(clientSettingsModal,\s*\{\s*onEscape:/);
    assert.ok(controller.includes("clientSettingsDialogFocus.activate();"));
    assert.ok(controller.includes("clientSettingsDialogFocus.deactivate();"));
    assert.ok(controller.includes("function closeClientSettings()"));
    assert.match(html, /id="clientSettingsModal" role="dialog" aria-modal="true"/);
});
