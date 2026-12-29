import test from "node:test";
import assert from "node:assert/strict";
import {
    CLIENT_DESTINATIONS,
    getVisibleClientDestinations,
    isClientDestinationVisible,
    resolveAvailableClientDestinationId,
} from "../src/ui/client-destination-model.js";

test("standalone Client destinations use the agreed product order and availability states", () => {
    assert.deepEqual(
        CLIENT_DESTINATIONS.map(destination => destination.id),
        ["community", "work", "social", "library", "spaces"],
    );
    assert.equal(CLIENT_DESTINATIONS.find(item => item.id === "work")?.status, "available");
    assert.equal(CLIENT_DESTINATIONS.find(item => item.id === "social")?.status, "available");
    assert.equal(CLIENT_DESTINATIONS.find(item => item.id === "library")?.status, "available");
    assert.equal(CLIENT_DESTINATIONS.find(item => item.id === "community")?.status, "available");
    assert.equal(CLIENT_DESTINATIONS.find(item => item.id === "spaces")?.status, "planned");
});

test("authenticated owners and users see only destinations allowed for their role", () => {
    assert.deepEqual(
        getVisibleClientDestinations("owner").map(destination => destination.id),
        ["community", "work", "spaces"],
    );
    assert.deepEqual(
        getVisibleClientDestinations("user").map(destination => destination.id),
        ["community", "work", "social", "library", "spaces"],
    );
    assert.deepEqual(getVisibleClientDestinations(null), []);
    assert.equal(isClientDestinationVisible({ id: "unknown", access: "admin" }, "owner"), false);
});

test("planned destinations cannot be selected and resolve to the available Work fallback", () => {
    assert.equal(resolveAvailableClientDestinationId("community", "owner"), "community");
    assert.equal(resolveAvailableClientDestinationId("library", "user"), "library");
    assert.equal(resolveAvailableClientDestinationId("library", "owner"), "work");
    assert.equal(resolveAvailableClientDestinationId("spaces", "owner"), "work");
    assert.equal(resolveAvailableClientDestinationId("unknown", "user"), "work");
});

test("Social is selectable only by authenticated human users", () => {
    assert.equal(resolveAvailableClientDestinationId("social", "user"), "social");
    assert.equal(resolveAvailableClientDestinationId("social", "owner"), "work");
    assert.equal(resolveAvailableClientDestinationId("social", null), null);
});

test("Library is selectable only by human users because Reading Room access is resident-grant scoped", () => {
    assert.equal(resolveAvailableClientDestinationId("library", "user"), "library");
    assert.equal(resolveAvailableClientDestinationId("library", "owner"), "work");
    assert.equal(resolveAvailableClientDestinationId("library", null), null);
});
