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
  assert.match(describeResidentConnectionError(502), /cannot reach House Core/i);
});

test("empty resident state tells human users about grants and owners about an empty House", () => {
  assert.match(getResidentEmptyState("user"), /no residents are shared/i);
  assert.match(getResidentEmptyState("owner"), /returned no residents/i);
  assert.equal(getResidentEmptyState("owner", "House API unavailable"), "House API unavailable");
});
