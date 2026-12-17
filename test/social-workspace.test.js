import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = path => readFile(new URL("../" + path, import.meta.url), "utf8");

test("standalone client keeps Social separate from Chat & Work and limits the view to human accounts", async () => {
  const [html, client] = await Promise.all([
    read("index.html"),
    read("src/ui/client.js"),
  ]);
  assert.match(html, /id="chatWorkspacePanel"/);
  assert.match(html, /id="socialWorkspacePanel"/);
  assert.match(html, /id="socialWorkspaceRoot"/);
  assert.match(client, /new HouseSocialWorkspace/);
  assert.ok(client.includes('const next = mode === "social" && currentAccessRole === "user" ? "social" : "chat";'));
  assert.ok(client.includes('socialWorkspace?.setRole(currentAccessRole === "user" ? "user" : null)'));
});

test("standalone Social experience contains consent requests and direct messaging", async () => {
  const source = await read("src/ui/social-workspace.js");
  for (const path of [
    "social/inbox",
    "social/requests?direction=incoming",
    "social/message-requests?direction=incoming",
    "social/contacts",
    "social/discover?q=",
    "social/profile",
    "social/preferences",
    "social/message-preferences",
    "social/direct/",
  ]) assert.ok(source.includes(path), "Missing Social endpoint: " + path);
  assert.match(source, /Accept/);
  assert.match(source, /Decline/);
  assert.match(source, /Withdraw/);
  assert.match(source, /Send message/);
  assert.ok(source.includes("/messages?limit=100&offset="), "human direct history is paginated");
  assert.ok(source.includes("sender?.id === this.selfProfile?.actor_id"), "message alignment follows the authenticated sender identity");
  assert.ok(source.includes('resident turn ended as " + delivery'), "failed recipient turns are not reported as sent");
});

test("standalone client never assigns the owner role to its Social workspace", async () => {
  const client = await read("src/ui/client.js");
  assert.ok(client.includes('socialWorkspace?.setRole(currentAccessRole === "user" ? "user" : null)'));
  assert.ok(client.includes("socialWorkspaceTab.hidden = currentAccessRole !== \"user\""));
  assert.ok(client.includes('const next = mode === "social" && currentAccessRole === "user" ? "social" : "chat";'));
  assert.equal(client.includes("social/owner/resident-direct"), false);
});

test("standalone Social module participates in asset versioning and remains text-safe", async () => {
  const [source, clientServer, client] = await Promise.all([
    read("src/ui/social-workspace.js"),
    read("server.js"),
    read("src/ui/client.js"),
  ]);
  assert.ok(clientServer.includes("src/ui/social-workspace.js"));
  assert.ok(clientServer.includes('from "./social-workspace.js?v='));
  assert.ok(client.includes('from "./social-workspace.js"'));
  assert.ok(source.includes("node.textContent = String(text)"));
  assert.equal(source.includes(".innerHTML"), false);
});
