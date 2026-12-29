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

test("Invite Only uses House membership and invitation APIs", () => {
    for (const path of ["/rooms", "/room-invitations", "/invitations"]) {
        assert.ok(spaces.includes(path), "missing House API path " + path);
    }
    assert.ok(spaces.includes("validateRoomRoute"));
});

test("House Space, Library, and Work are API-backed and do not write alternate client data", () => {
    assert.ok(houseSpace.includes("/house-space"));
    assert.ok(!houseSpace.includes('method: "POST"'));
    assert.ok(library.includes("reading-room"));
    assert.ok(library.includes("getParticipantAvailable"));
    assert.ok(work.includes("/goals?limit=100&offset=0"));
    assert.ok(work.includes("/tasks?limit=100&offset=0"));
    assert.ok(!work.includes('method: "POST"'));
    assert.ok(!work.includes('method: "PATCH"'));
});
