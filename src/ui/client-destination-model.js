/**
 * Standalone Client destination model.
 *
 * This is deliberately independent from the built-in House WebUI navigation.
 * Visibility is presentation only; House APIs remain the authorization boundary.
 */
const DESTINATIONS = [
    {
        id: "community",
        label: "Community",
        mark: "C",
        access: "authenticated",
        status: "planned",
        disabledReason: "Room membership APIs are not available in this release.",
    },
    {
        id: "work",
        label: "Work",
        mark: "W",
        access: "authenticated",
        status: "available",
    },
    {
        id: "social",
        label: "Social",
        mark: "S",
        access: "user",
        status: "available",
    },
    {
        id: "library",
        label: "Library",
        mark: "L",
        access: "authenticated",
        status: "planned",
        disabledReason: "The owner-supplied Library is not available in this release.",
    },
    {
        id: "spaces",
        label: "Spaces",
        mark: "P",
        access: "authenticated",
        status: "planned",
        disabledReason: "Personal Space and House Space views are not available in this release.",
    },
];

export const CLIENT_DESTINATIONS = Object.freeze(
    DESTINATIONS.map(destination => Object.freeze(destination)),
);

export function isClientDestinationVisible(destination, role) {
    if (!destination || typeof destination !== "object") return false;
    switch (destination.access) {
        case "authenticated":
            return role === "owner" || role === "user";
        case "user":
            return role === "user";
        default:
            return false;
    }
}

export function getVisibleClientDestinations(role, destinations = CLIENT_DESTINATIONS) {
    return (Array.isArray(destinations) ? destinations : [])
        .filter(destination => isClientDestinationVisible(destination, role));
}

export function resolveAvailableClientDestinationId(
    requestedId,
    role,
    fallbackId = "work",
    destinations = CLIENT_DESTINATIONS,
) {
    const available = getVisibleClientDestinations(role, destinations)
        .filter(destination => destination.status === "available");
    const requested = available.find(destination => destination.id === requestedId);
    if (requested) return requested.id;
    const fallback = available.find(destination => destination.id === fallbackId);
    return fallback?.id ?? available[0]?.id ?? null;
}
