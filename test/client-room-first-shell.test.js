import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { CLIENT_DESTINATIONS } from "../src/ui/client-destination-model.js";
import { readSpaceRailRoute, buildSpaceRailRouteUrl } from "../src/ui/space-rail.js";

const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
const controller = await readFile(new URL("../src/ui/client.js", import.meta.url), "utf8");
const shellCss = await readFile(new URL("../src/ui/space-rail.css", import.meta.url), "utf8");

test("standalone Client mounts the current House room-first workspace", () => {
    assert.ok(html.includes('id="houseSpaceShell"'));
    for (const route of ["common-room", "library", "house-space", "work", "legacy", "direct-messages", "invitations"]) {
        assert.ok(html.includes('data-space-route="' + route + '"'), "missing route " + route);
    }
    for (const id of ["houseSpaceInviteRooms", "houseSpaceConversationList", "houseSpaceMainContent",
        "houseSpacePeoplePanel", "houseSpaceWorkArea", "houseSpaceDirectMessagesRoot"]) {
        assert.ok(html.includes('id="' + id + '"'), "missing " + id);
    }
    assert.ok(html.includes('href="/src/ui/space-rail.css"'));
    assert.ok(!html.includes('id="houseSpaceAdminButton"'), "owner administration stays in the House WebUI");
});

test("Community is available and Legacy Chat & Work remains an explicit fallback", () => {
    assert.equal(CLIENT_DESTINATIONS.find(item => item.id === "community")?.status, "available");
    assert.equal(CLIENT_DESTINATIONS.find(item => item.id === "work")?.status, "available");
    assert.equal(CLIENT_DESTINATIONS.find(item => item.id === "spaces")?.status, "planned");
    assert.ok(html.includes('data-space-route="legacy"'));
    assert.ok(html.includes('id="chatContainer"'));
    assert.ok(html.includes('id="socialWorkspacePanel"'));
    assert.ok(controller.includes('clientSpaceRail?.navigate("common-room")'));
});

test("route integration mounts Community, Invite Only, House Space, Library, and Work", () => {
    for (const modulePath of ["./space-rail.js", "./common-room.js", "./invite-only-spaces.js",
        "./house-space.js", "./work-workspace.js", "./library-reader.js"]) {
        assert.ok(controller.includes('from "' + modulePath + '"'), "missing " + modulePath);
    }
    for (const mount of ["mountSpaceRail(", "mountCommonRoomWorkspace(", "mountInviteOnlySpaces(",
        "mountHouseSpaceWorkspace(", "mountHouseWorkWorkspace(", "mountHouseLibraryWorkspace("]) {
        assert.ok(controller.includes(mount), "missing " + mount);
    }
    assert.ok(controller.includes("commonRoomWorkspace?.setRoute(route, visible, roomId)"));
    assert.ok(controller.includes("inviteOnlySpaces?.setRoute(route, visible, roomId)"));
    assert.ok(controller.includes("houseLibraryWorkspace?.setRoute(route, visible, currentAccessRole)"));
    assert.ok(controller.includes("houseWorkWorkspace?.setRoute(route, visible, currentAccessRole)"));
});

test("the owner principal and linked human participant are kept separate", () => {
    assert.ok(controller.includes('currentParticipantAvailable = currentAccessRole === "user" || participant?.available === true'));
    assert.ok(controller.includes('setAccessRole(result.data?.role || "owner", result.data?.participant)'));
    assert.ok(controller.includes("setAccessRole(session.data.role, session.data.participant)"));
    assert.ok(controller.includes("getParticipantAvailable: () => currentParticipantAvailable"));
    assert.ok(controller.includes('directMessagesWorkspace?.setRole(currentParticipantAvailable ? "user" : null)'));
});

test("room routes preserve unrelated URL state and require an ID for invite-only spaces", () => {
    assert.equal(readSpaceRailRoute(new URL("https://house.test/")), "common-room");
    assert.equal(readSpaceRailRoute(new URL("https://house.test/?house_space=room&house_room=room-123")), "room");
    assert.equal(readSpaceRailRoute(new URL("https://house.test/?house_space=room")), "common-room");
    const source = new URL("https://house.test/?theme=dark#chat");
    assert.equal(buildSpaceRailRouteUrl(source, "common-room"), "/?theme=dark&house_space=common-room#chat");
    assert.equal(buildSpaceRailRouteUrl(source, "room", "room-123"),
        "/?theme=dark&house_space=room&house_room=room-123#chat");
});

test("room-first CSS contains responsive navigation, history, and a stable composer", () => {
    assert.ok(shellCss.includes(".house-space-shell{"));
    assert.ok(shellCss.includes(".house-room-messages{"));
    assert.ok(shellCss.includes(".house-room-composer{"));
    assert.ok(shellCss.includes("@media(max-width:760px)"));
    assert.ok(shellCss.includes(".house-space-invite-room-list"));
});
