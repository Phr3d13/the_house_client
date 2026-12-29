import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const commonRoom = await readFile(new URL("../src/ui/common-room.js", import.meta.url), "utf8");
const spaces = await readFile(new URL("../src/ui/invite-only-spaces.js", import.meta.url), "utf8");
const library = await readFile(new URL("../src/ui/library-reader.js", import.meta.url), "utf8");
const houseSpace = await readFile(new URL("../src/ui/house-space.js", import.meta.url), "utf8");
const work = await readFile(new URL("../src/ui/work-workspace.js", import.meta.url), "utf8");

test("Community is a projection of canonical room, conversation, and transcript APIs", () => {
    for (const route of ["/rooms?type=commons", "/conversations/", "/state?", "/messages"]) {
        assert.ok(commonRoom.includes(route), "missing House API path " + route);
    }
    assert.ok(commonRoom.includes("getParticipantAvailable"));
    assert.ok(commonRoom.includes("isHumanParticipantSession"));
    assert.ok(commonRoom.includes("startPolling()"));
});

test("Community exposes a visible action for inviting people to the selected conversation", async () => {
    const css = await readFile(new URL("../src/ui/space-rail.css", import.meta.url), "utf8");
    assert.ok(commonRoom.includes('"Invite to conversation"'));
    assert.ok(commonRoom.includes('setAttribute("aria-label", "Invite people or residents to this conversation")'));
    assert.ok(commonRoom.includes("participantDetails.open = true"));
    assert.ok(commonRoom.includes('"Conversation participants"'));
    assert.ok(css.includes(".house-room-thread-heading-actions"));
    assert.ok(css.includes(".house-room-invite-conversation"));
});

test("Invite Only uses House membership and invitation APIs", () => {
    for (const path of ["/rooms", "/room-invitations"]) {
        assert.ok(spaces.includes(path), "missing House API path " + path);
    }
    assert.ok(spaces.includes("validateRoomRoute"));
});

test("House Space, Library, and Work are API-backed and do not write alternate client data", () => {
    assert.ok(houseSpace.includes("/house-space"));
    assert.ok(!houseSpace.includes('method: "POST"'));
    assert.ok(library.includes("reading-room"));
    assert.ok(library.includes("getParticipantAvailable"));
    assert.ok(library.includes('"Library access through"'));
    assert.ok(library.includes('"HUMAN READING"'));
    assert.ok(library.includes('"Save my place"'));
    assert.ok(library.includes('"Bookmark my place"'));
    assert.ok(library.includes("Your progress and bookmarks are saved to your House account."));
    assert.ok(library.includes("openBook"));
    assert.ok(!library.includes("participantReaderMode || !selectedItem"));
    assert.ok(work.includes("/goals?limit=100&offset=0"));
    assert.ok(work.includes("/tasks?limit=100&offset=0"));
    assert.ok(!work.includes('method: "POST"'));
    assert.ok(!work.includes('method: "PATCH"'));
});


test("standalone Client documentation describes the shipped Community and authority boundaries", async () => {
    const readme = await readFile(new URL("../README.md", import.meta.url), "utf8");
    const direction = await readFile(new URL("../docs/CLIENT_DIRECTION.md", import.meta.url), "utf8");
    assert.ok(readme.includes("default destination is **Community**"));
    assert.ok(readme.includes("Legacy Chat & Work"));
    assert.ok(readme.includes("built-in House WebUI remains the owner administration"));
    assert.ok(direction.includes("implemented in the standalone Client using House-owned room and conversation APIs"));
    assert.ok(direction.includes("Personal Space and richer document/scratchpad workflows remain future surfaces"));
});
