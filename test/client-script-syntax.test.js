import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const clientPath = fileURLToPath(new URL("../src/ui/client.js", import.meta.url));

test("browser client module parses before it is served", () => {
    const result = spawnSync(process.execPath, ["--check", clientPath], {
        encoding: "utf8",
    });

    assert.equal(
        result.status,
        0,
        [result.stdout, result.stderr].filter(Boolean).join("\n") || "Node syntax check failed."
    );
});
