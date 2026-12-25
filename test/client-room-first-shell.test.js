import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { CLIENT_DESTINATIONS } from "../src/ui/client-destination-model.js";

const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
const controller = await readFile(new URL("../src/ui/client.js", import.meta.url), "utf8");

test("standalone Client exposes the room-first primary destination rail", () => {
    assert.ok(html.includes('id="clientDestinationNav"'));
    assert.ok(html.includes('aria-label="Primary destinations"'));
    for (const destination of CLIENT_DESTINATIONS) {
        assert.ok(
            html.includes(`data-client-destination="${destination.id}"`),
            `missing destination button ${destination.id}`,
        );
        assert.ok(
            html.includes(`<span class="client-destination-label">${destination.label}</span>`),
            `missing accessible label ${destination.label}`,
        );
    }
});

test("the shell keeps planned destinations visibly unavailable instead of fabricating data", () => {
    for (const id of ["community", "spaces"]) {
        const start = html.indexOf(`data-client-destination="${id}"`);
        const end = html.indexOf("</button>", start);
        const button = html.slice(start, end);
        assert.ok(button.includes("disabled"), `${id} must remain unavailable until its House API exists`);
        assert.ok(button.includes('aria-disabled="true"'));
        assert.ok(button.includes("Planned"));
    }
    assert.ok(!html.includes('id="commonRoomConversation"'));
    assert.ok(!html.includes('id="roomDirectoryData"'));
});

test("Library is an available, separate resident Reading Room surface", () => {
    const start = html.indexOf('data-client-destination="library"');
    const end = html.indexOf("</button>", start);
    const button = html.slice(start, end);
    assert.ok(start >= 0);
    assert.equal(button.includes("disabled"), false);
    assert.equal(button.includes("Planned"), false);
    assert.ok(html.includes('id="libraryWorkspacePanel"'));
    assert.ok(html.includes('id="libraryWorkspaceRoot"'));
    assert.ok(controller.includes('from "./library-workspace.js"'));
    assert.ok(controller.includes("new HouseLibraryWorkspace"));
    assert.ok(controller.includes('libraryWorkspace?.setRole(currentAccessRole === "user" ? "user" : null)'));
});

test("Work and Social reuse the existing conversation and Social panels during migration", () => {
    assert.ok(html.includes('data-client-destination="work"'));
    assert.ok(html.includes('data-client-destination="social"'));
    assert.ok(html.includes('id="chatWorkspacePanel"'));
    assert.ok(html.includes('id="socialWorkspacePanel"'));
    assert.ok(html.includes('id="houseWorkspaceTabs"') && html.includes('id="houseWorkspaceTabs" role="tablist"'));
    assert.match(html, /id="houseWorkspaceTabs"[^>]*hidden/);
    assert.ok(html.includes('id="residentList"'));
    assert.ok(html.includes('id="chatContainer"'));
});

test("client controller resolves visible destinations and preserves the server authorization boundary", () => {
    assert.ok(controller.includes('from "./client-destination-model.js"'));
    assert.ok(controller.includes("getVisibleClientDestinations(currentAccessRole)"));
    assert.ok(controller.includes("resolveAvailableClientDestinationId("));
    assert.ok(controller.includes('clientDestinationNav?.addEventListener("click"'));
    assert.ok(controller.includes('clientApp.dataset.activeDestination = next'));
    assert.ok(controller.includes('button.disabled || button.hidden'));
    assert.ok(controller.includes('clientApp.dataset.clientReady = "true"'));
    assert.ok(controller.includes('socialWorkspace?.setRole(currentAccessRole === "user" ? "user" : null)'));
});

test("destination rail, contextual navigator, and work surface form responsive three-region and mobile layouts", () => {
    assert.ok(html.includes("grid-template-columns: 76px 280px minmax(0, 1fr)"));
    assert.ok(html.includes(".client-destination-rail"));
    assert.ok(html.includes(".sidebar {"));
    assert.ok(html.includes(".main { min-width: 0; min-height: 0; }"));
    assert.ok(html.includes("@media (max-width: 760px)"));
    assert.ok(html.includes("grid-template-rows: auto minmax(104px, auto) minmax(0, 1fr)"));
    assert.ok(html.includes(".app[data-active-destination=\"social\"] .sidebar"));
});
