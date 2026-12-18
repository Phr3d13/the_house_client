import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Script } from "node:vm";
import { fileURLToPath } from "node:url";

const clientPath = fileURLToPath(new URL("../src/ui/client.js", import.meta.url));

test("browser client script parses before it is served", () => {
    const source = readFileSync(clientPath, "utf8");
    assert.doesNotThrow(() => new Script(source, { filename: "src/ui/client.js" }));
});
