import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { STANDALONE_CLIENT_WORKSPACES, resolveAvailableNavigationEntryId } from "../src/ui/navigation-model.js";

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
  assert.equal(resolveAvailableNavigationEntryId(STANDALONE_CLIENT_WORKSPACES, "social", "user", "chat"), "social");
  assert.equal(resolveAvailableNavigationEntryId(STANDALONE_CLIENT_WORKSPACES, "social", "owner", "chat"), "chat");
  assert.ok(client.includes('socialWorkspace?.setRole(currentAccessRole === "user" ? "user" : null)'));
  assert.ok(client.includes('tabElement: socialWorkspaceTab'), "notification count is shown on the Social top-level tab");
  assert.ok(client.includes('socialWorkspaceEventTypes'), "the existing House stream subscribes to Social events");
  for (const eventType of [
    "social.contact_request.withdrawn", "social.contact_request.expired",
    "social.message_request.withdrawn", "social.message_request.expired",
    "social.contact.removed", "social.actor.blocked", "social.actor.unblocked",
    "social.direct_message.queued", "social.direct_message.delivery_status_changed",
  ]) assert.ok(client.includes('"' + eventType + '"'), "live House stream subscribes to " + eventType);
  assert.ok(client.includes('socialWorkspace?.handleReplayReset()'), "replay reset reconciles notification state");
});

test("standalone Social experience contains consent requests and direct messaging", async () => {
  const [source, html] = await Promise.all([
    read("src/ui/social-workspace.js"),
    read("index.html"),
  ]);
  assert.ok(html.includes(".house-social-message-delivery"), "delivery status labels have a compact transcript style");
  assert.ok(html.includes(".house-social-delivery-summary"), "delivery summaries have a compact inbox-card style");
  for (const path of [
    "social/inbox",
    "social/notifications?limit=",
    "social/notifications/read-all",
    "social/notifications/",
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
  assert.ok(source.includes("message.delivery_status"), "transcript messages render the durable recipient-turn status");
  assert.ok(source.includes("Outcome uncertain — do not resend"), "uncertain outcomes explicitly prevent blind resend");
  assert.ok(source.includes("message.delivery_updated_at"), "status timestamps survive reconnects with transcript snapshots");
  assert.ok(source.includes("house-social-message-delivery"), "delivery state has its own accessible label");
  assert.ok(source.includes("item.last_delivery_status"), "conversation cards expose the latest durable delivery result");
  assert.ok(source.includes("house-social-delivery-summary"), "inbox delivery summaries have an accessible label");
  assert.ok(source.includes('["notifications", "Notifications"]'), "human navigation includes a notification center");
  assert.ok(source.includes("handleSocialEvent(type)"), "Social events trigger canonical unread reconciliation");
  assert.ok(source.includes("handleReplayReset()"), "expired event cursors trigger canonical notification reconciliation");
  assert.ok(source.includes("roleGeneration !== this.roleGeneration"), "late requests cannot leak unread state across account changes");
  assert.ok(source.includes("requestGeneration !== this.notificationRequestGeneration"), "older unread responses cannot replace newer snapshots");
  assert.equal(source.includes("setInterval("), false, "Social view no longer polls on a timer");
  assert.ok(source.includes('type === "social.message_request.accepted"'), "accepted message requests refresh an open inbox");
  assert.ok(source.includes('(type === "social.contact_request.accepted" || contactRelationshipEvent) && this.section === "contacts"'), "accepted contact requests refresh an open contact list");
  assert.ok(source.includes('type.startsWith("social.contact_request.")'), "withdrawn and expired contact requests refresh the request list");
  assert.ok(source.includes('type.startsWith("social.message_request.")'), "withdrawn and expired message requests refresh the request list");
  assert.ok(source.includes('type === "social.actor.blocked" || type === "social.actor.unblocked"'), "block changes refresh contacts and safety views");
  assert.ok(source.includes('type === "social.direct_message.delivery_status_changed"'), "direct-message delivery changes refresh an open inbox");
  assert.ok(source.includes('this.role !== "user") return;'), "notifications UI discards results after a role change");
});

test("standalone Social profile stores and applies the authenticated user's local time zone", async () => {
  const source = await read("src/ui/social-workspace.js");
  const client = await read("src/ui/client.js");
  assert.ok(source.includes('this.api("users/me")'));
  assert.ok(source.includes('field("Time zone (IANA identifier)", timeZoneInput)'));
  assert.ok(source.includes('this.patch("users/me"'));
  assert.ok(source.includes('time_zone_mode: timeZoneMode'));
  assert.ok(source.includes('setHouseUiTimeZone(savedAccount.user?.time_zone'));
  assert.ok(source.includes('formatHouseUiDateTime(value)'));
  assert.ok(client.includes('async function loadUserTimeZone()'));
  assert.ok(client.includes('setHouseUiTimeZone(timeZone)'));
});

test("standalone client never assigns the owner role to its Social workspace", async () => {
  const client = await read("src/ui/client.js");
  assert.ok(client.includes('socialWorkspace?.setRole(currentAccessRole === "user" ? "user" : null)'));
  assert.ok(client.includes("getVisibleNavigationEntries([workspace], currentAccessRole)"));
  assert.equal(resolveAvailableNavigationEntryId(STANDALONE_CLIENT_WORKSPACES, "social", "owner", "chat"), "chat");
  assert.equal(resolveAvailableNavigationEntryId(STANDALONE_CLIENT_WORKSPACES, "social", "user", "chat"), "social");
  assert.equal(client.includes("social/owner/resident-direct"), false);
});

test("standalone Social module participates in asset versioning and remains text-safe", async () => {
  const [source, clientServer, client] = await Promise.all([
    read("src/ui/social-workspace.js"),
    read("server.js"),
    read("src/ui/client.js"),
  ]);
  assert.ok(clientServer.includes("src/ui/date-time.js"), "timezone helper is fingerprinted");
  assert.ok(clientServer.includes('from "./date-time.js?v='), "Social asset imports a versioned timezone helper");
  assert.match(clientServer, /relativePath === 'src\/ui\/social-workspace\.js'[\s\S]{0,180}date-time\.js/);
  assert.ok(client.includes('from "./date-time.js"'), "client imports shared timezone formatter");
  assert.ok(source.includes('from "./date-time.js"'), "Social imports shared timezone formatter");
  assert.ok(clientServer.includes("src/ui/social-workspace.js"));
  assert.ok(clientServer.includes('from "./social-workspace.js?v='));
  assert.ok(client.includes('from "./social-workspace.js"'));
  assert.ok(source.includes("node.textContent = String(text)"));
  assert.equal(source.includes(".innerHTML"), false);
});


test("standalone Social rejects stale view results and retries direct messages idempotently", async () => {
  const source = await read("src/ui/social-workspace.js");
  assert.ok(source.includes("this.viewGeneration = 0;"), "view generation tracks the currently displayed Social section");
  assert.ok(source.includes("isCurrentView(generation)"), "late requests are ignored after navigation or hiding Social");
  assert.ok(source.includes("this.pendingDirectMessageSubmissions = new Map();"), "pending sends keep their idempotency keys");
  assert.ok(source.includes("submission = { content: text, id: idempotencyId() };"), "a new message gets one stable idempotency key");
  assert.ok(source.includes("body: JSON.stringify({ content: text, id: submission.id })"), "retry reuses the same id for the same message");
  assert.ok(source.includes("server may already have persisted the message"), "ambiguous network failures preserve the retry key");
  assert.ok(source.includes("House Doctor appointments are identified in Social."), "the confidentiality boundary is explained in the Social UI");
});


test("Social background refreshes retain navigation nodes without waiting for passive hover", async () => {
  const source = await read("src/ui/social-workspace.js");
  for (const fragment of [
    "this.navButtons = new Map()",
    "surfaceIsInUse(surface = this.content)",
    "queueBackgroundRefresh()",
    "this.pendingBackgroundRefresh = true",
    "this.nav.insertBefore(item, current)",
    'surface.matches("[data-house-hover-lock]:hover")',
    'active.matches(',
    "[contenteditable='true']",
  ]) assert.ok(source.includes(fragment), "missing Social refresh behavior: " + fragment);
  assert.equal(source.includes('surface.matches(":hover") || surface.querySelector(":hover")'), false);
  const navStart = source.indexOf("  renderNav() {");
  const navEnd = source.indexOf("\n  async open(", navStart);
  assert.ok(navStart >= 0 && navEnd > navStart);
  const nav = source.slice(navStart, navEnd);
  assert.ok(nav.includes("this.nav.insertBefore(item, current)"));
  assert.equal(nav.includes("this.nav.replaceChildren()"), false);
});
