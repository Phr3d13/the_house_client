import test from "node:test";
import assert from "node:assert/strict";

import { isAllowedClientOrigin } from "../src/server/client-origin.js";

test("explicit public HTTPS origin is allowed when a reverse proxy fronts the client on port 9008", () => {
  const allowedOrigins = new Set(["https://house.example"]);
  assert.equal(isAllowedClientOrigin("https://house.example", {
    port: 9008,
    allowedOrigins,
    tlsEnabled: false,
    requestHost: "127.0.0.1:9008",
  }), true);
});

test("an unlisted public reverse-proxy origin is rejected", () => {
  assert.equal(isAllowedClientOrigin("https://house.example", {
    port: 9008,
    allowedOrigins: new Set(),
    tlsEnabled: false,
    requestHost: "127.0.0.1:9008",
  }), false);
});

test("same-origin direct listener access still requires the listener scheme and port", () => {
  assert.equal(isAllowedClientOrigin("http://house.example:9008", {
    port: 9008,
    allowedOrigins: new Set(),
    tlsEnabled: false,
    requestHost: "house.example:9008",
  }), true);
  assert.equal(isAllowedClientOrigin("https://house.example:9008", {
    port: 9008,
    allowedOrigins: new Set(),
    tlsEnabled: false,
    requestHost: "house.example:9008",
  }), false);
});

test("allowlist matching is exact and rejects paths or unlisted origins", () => {
  const allowedOrigins = new Set(["https://house.example"]);
  assert.equal(isAllowedClientOrigin("https://house.example/path", {
    port: 9008, allowedOrigins, tlsEnabled: false,
  }), false);
  assert.equal(isAllowedClientOrigin("https://other.example", {
    port: 9008, allowedOrigins, tlsEnabled: false,
  }), false);
});
