import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
    buildReadingRoomPath,
    buildReadingRoomCatalogPath,
    buildReadingRoomCoverPath,
    formatLibraryFileSize,
    describeReadingRoomError,
} from "../src/ui/library-workspace.js";

test("Reading Room paths keep resident and item identifiers inside one URL segment", () => {
    assert.equal(buildReadingRoomPath("resident one/with-slash"), "residents/resident%20one%2Fwith-slash/reading-room");
    assert.equal(buildReadingRoomCoverPath("resident-1", "book/1"), "residents/resident-1/reading-room/items/book%2F1/cover");
    assert.throws(() => buildReadingRoomPath("  "), /resident ID is required/);
    assert.throws(() => buildReadingRoomCoverPath("resident-1", ""), /item ID is required/);
});

test("catalog paths distinguish browse from search and apply bounded pagination", () => {
    assert.equal(
        buildReadingRoomCatalogPath("r1"),
        "residents/r1/reading-room?limit=50&offset=0",
    );
    assert.equal(
        buildReadingRoomCatalogPath("r1", { query: "quiet stars", offset: 25, limit: 90 }),
        "residents/r1/reading-room/search?q=quiet+stars&limit=25&offset=25",
    );
    assert.equal(
        buildReadingRoomCatalogPath("r1", { query: "  ", offset: -4, limit: 0 }),
        "residents/r1/reading-room?limit=50&offset=0",
    );
});

test("file sizes are readable and reject invalid values", () => {
    assert.equal(formatLibraryFileSize(0), "0 B");
    assert.equal(formatLibraryFileSize(1024), "1.0 KB");
    assert.equal(formatLibraryFileSize(10 * 1024 * 1024), "10 MB");
    assert.equal(formatLibraryFileSize(-1), "Size unavailable");
    assert.equal(formatLibraryFileSize(Number.NaN), "Size unavailable");
});

test("Reading Room permission failures explain the actual House access boundary", () => {
    assert.match(describeReadingRoomError({ code: "RESIDENT_ACCESS_REQUIRED" }), /access to the selected resident/);
    assert.match(describeReadingRoomError({ code: "LIBRARY_READER_CAPABILITY_REQUIRED" }), /Library Reader capability/);
    assert.match(describeReadingRoomError({ code: "LIBRARY_READER_USER_REQUIRED" }), /human House user account/);
    assert.match(describeReadingRoomError({ code: "LIBRARY_UNAVAILABLE" }), /source folder/);
    assert.equal(describeReadingRoomError({ message: "network unavailable" }), "network unavailable");
});


test("Library workspace is fingerprinted and served with a cache-busted module import", async () => {
    const [clientSource, serverSource] = await Promise.all([
        readFile(new URL("../src/ui/client.js", import.meta.url), "utf8"),
        readFile(new URL("../server.js", import.meta.url), "utf8"),
    ]);
    assert.ok(clientSource.includes('from "./library-workspace.js"'));
    assert.ok(serverSource.includes("src/ui/library-workspace.js"));
    assert.ok(serverSource.includes('from "./library-workspace.js?v='));
});
