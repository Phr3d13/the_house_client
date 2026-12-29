import test from "node:test";
import assert from "node:assert/strict";

import {
  parseResidentListPage,
  describeResidentConnectionError,
  getResidentEmptyState,
} from "../src/ui/resident-connection.js";

test("resident list parser accepts the House paginated response and retains pagination", () => {
  const parsed = parseResidentListPage({
    success: true,
    data: {
      data: [{ id: "resident-a", name: "Resident A" }],
      pagination: { total_pages: 3 },
    },
  });
  assert.deepEqual(parsed.residents, [{ id: "resident-a", name: "Resident A" }]);
  assert.equal(parsed.totalPages, 3);
});

test("resident list parser accepts the direct-array compatibility response", () => {
  const parsed = parseResidentListPage({ success: true, data: [{ id: "resident-a" }] });
  assert.deepEqual(parsed.residents, [{ id: "resident-a" }]);
  assert.equal(parsed.totalPages, null);
});

test("resident list parser rejects unsuccessful or malformed envelopes instead of treating them as empty", () => {
  assert.throws(() => parseResidentListPage({ success: false, error: "Authentication required" }), /Authentication required/);
  assert.throws(() => parseResidentListPage({ success: true, data: { pagination: {} } }), /unexpected resident-list response/);
});

test("connection failures distinguish auth, permission, and unreachable House", () => {
  assert.match(describeResidentConnectionError(401), /authentication is missing or expired/i);
  assert.match(describeResidentConnectionError(403), /not allowed/i);
  assert.match(describeResidentConnectionError(403, "Client origin is not allowed"), /before the request reached House Core/i);
  assert.match(describeResidentConnectionError(502), /cannot reach House Core/i);
});

test("empty resident state tells human users about grants and owners about an empty House", () => {
  assert.match(getResidentEmptyState("user"), /no residents are shared/i);
  assert.match(getResidentEmptyState("owner"), /returned no residents/i);
  assert.equal(getResidentEmptyState("owner", "House API unavailable"), "House API unavailable");
});

import { readFile } from "node:fs/promises";

test("standalone login recognizes both owner and human-user keys", async () => {
  const client = await readFile(new URL("../src/ui/client.js", import.meta.url), "utf8");
  assert.match(client, /apiKey\.startsWith\("house_user_"\) \? "\/api\/auth\/user\/login" : "\/api\/auth\/login"/);
  assert.match(client, /setAccessRole\\(result\\.data\\?\\.role \\|\\| "owner", result\\.data\\?\\.participant\\)/);
});

test("a valid session exposes an account switch that clears both role-specific sessions", async () => {
  const client = await readFile(new URL("../src/ui/client.js", import.meta.url), "utf8");
  const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
  assert.match(html, /id="houseSignOutButton"/);
  assert.match(client, /if \(houseSignOutButton\) houseSignOutButton\.hidden = false/);
  assert.match(client, /for \(const endpoint of \["\/api\/auth\/logout", "\/api\/auth\/user\/logout"\]\)/);
  assert.match(client, /window\.location\.reload\(\)/);
});

test("connection status distinguishes a valid user session from an owner session", async () => {
  const client = await readFile(new URL("../src/ui/client.js", import.meta.url), "utf8");
  assert.match(client, /currentAccessRole === "user" \? "Human user"/);
  assert.match(client, /currentAccessRole === "owner" \? "Owner"/);
  const residentConnection = await readFile(new URL("../src/ui/resident-connection.js", import.meta.url), "utf8");
  assert.match(residentConnection, /no residents are shared with this account/);
});
