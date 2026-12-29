import {
    readActiveResidentId,
    writeActiveResidentId,
    readActiveConversationId,
    writeActiveConversationId,
    resolveResidentSelection,
    resolveConversationSelection,
} from "./active-workspace.js";
import { getStandaloneCapabilityOutcomes, getStandaloneProviderOutcomes } from "./work-recovery-counts.js";
import { CLIENT_OWNER_ONLY_ELEMENT_IDS, STANDALONE_CLIENT_WORKSPACES, getVisibleNavigationEntries, resolveAvailableNavigationEntryId, resolveNextNavigationEntryId } from "./navigation-model.js";
import { CLIENT_DESTINATIONS, getVisibleClientDestinations, resolveAvailableClientDestinationId } from "./client-destination-model.js";
import { createDialogFocusManager } from "./dialog-focus.js";
import { getBrowserTimeZone, setHouseUiTimeZone, formatHouseUiDateTime, formatHouseUiDate, formatHouseUiTime, parseHouseUiTimestamp } from "./date-time.js";
import { parseResidentListPage, describeResidentConnectionError, getResidentEmptyState } from "./resident-connection.js";

/**
 * The House Client
 * Chat and work interface for existing House residents
 */

import { describeHostResourceStatus } from "./host-resource-status.js";
import { HumanInteractionLeaseController } from "./human-interaction-lease.js";
import { HouseSocialWorkspace } from "./social-workspace.js";
import { HouseLibraryWorkspace } from "./library-workspace.js";
import { mountSpaceRail } from "./space-rail.js";
import { mountCommonRoomWorkspace } from "./common-room.js";
import { mountInviteOnlySpaces } from "./invite-only-spaces.js";
import { mountHouseSpaceWorkspace } from "./house-space.js";
import { mountHouseWorkWorkspace } from "./work-workspace.js";
import { mountHouseLibraryWorkspace } from "./library-reader.js";

const API_BASE_URL = `${window.location.origin}/api/v1`;

let ownerLoginInProgress = null;
let resolveOwnerLogin = null;
let currentAccessRole = null;
let currentParticipantAvailable = false;
let socialWorkspace = null;
let libraryWorkspace = null;
let clientSpaceRail = null;
let commonRoomWorkspace = null;
let inviteOnlySpaces = null;
let houseSpaceWorkspace = null;
let houseLibraryWorkspace = null;
let houseWorkWorkspace = null;
let directMessagesWorkspace = null;

let activeWorkspaceLocalStorage = null;
let activeWorkspaceSessionStorage = null;
try { activeWorkspaceLocalStorage = window.localStorage; } catch {}
try { activeWorkspaceSessionStorage = window.sessionStorage; } catch {}

function rememberResidentSelection(residentId) {
    writeActiveResidentId(activeWorkspaceLocalStorage, activeWorkspaceSessionStorage, currentAccessRole, residentId);
}

function rememberedResidentSelection() {
    return readActiveResidentId(activeWorkspaceLocalStorage, activeWorkspaceSessionStorage, currentAccessRole);
}

function rememberConversationSelection(residentId, conversationId) {
    writeActiveConversationId(activeWorkspaceLocalStorage, activeWorkspaceSessionStorage, currentAccessRole, residentId, conversationId);
}

function rememberedConversationSelection(residentId) {
    return readActiveConversationId(activeWorkspaceLocalStorage, activeWorkspaceSessionStorage, currentAccessRole, residentId);
}


const paletteLibraryToggle = document.getElementById("paletteLibraryToggle");
const paletteLibraryPopover = document.getElementById("paletteLibraryPopover");

function setPaletteLibraryPopoverOpen(open) {
    if (!paletteLibraryToggle || !paletteLibraryPopover) return;
    const expanded = Boolean(open) && !paletteLibraryToggle.hidden;
    paletteLibraryToggle.setAttribute("aria-expanded", String(expanded));
    paletteLibraryPopover.hidden = !expanded;
}

paletteLibraryToggle?.addEventListener("click", () => {
    setPaletteLibraryPopoverOpen(paletteLibraryToggle.getAttribute("aria-expanded") !== "true");
});

document.addEventListener("pointerdown", event => {
    if (paletteLibraryToggle?.contains(event.target) || paletteLibraryPopover?.contains(event.target)) return;
    setPaletteLibraryPopoverOpen(false);
});

document.addEventListener("keydown", event => {
    if (event.key !== "Escape" || paletteLibraryPopover?.hidden) return;
    setPaletteLibraryPopoverOpen(false);
    paletteLibraryToggle?.focus();
});
let ownerDisplayName = "Owner";

function isLoopbackClientPage() {
    const hostname = window.location.hostname.toLowerCase();
    return ["localhost", "127.0.0.1", "::1", "[::1]"].includes(hostname);
}


const chatWorkspacePanel = document.getElementById("chatWorkspacePanel");
const socialWorkspacePanel = document.getElementById("socialWorkspacePanel");
const libraryWorkspacePanel = document.getElementById("libraryWorkspacePanel");
const chatWorkspaceTab = document.getElementById("chatWorkspaceTab");
const socialWorkspaceTab = document.getElementById("socialWorkspaceTab");
const clientApp = document.querySelector(".app");
const clientDestinationNav = document.getElementById("clientDestinationNav");
let activeClientDestinationId = "work";

function renderClientDestinationNavigation() {
    if (!clientDestinationNav) return;
    const visibleIds = new Set(
        getVisibleClientDestinations(currentAccessRole).map(destination => destination.id),
    );
    clientDestinationNav.hidden = !currentAccessRole;
    for (const destination of CLIENT_DESTINATIONS) {
        const button = clientDestinationNav.querySelector(
            `[data-client-destination="${destination.id}"]`,
        );
        if (!button) continue;
        const visible = visibleIds.has(destination.id);
        const available = destination.status === "available";
        button.hidden = !visible;
        button.disabled = !available;
        button.setAttribute("aria-disabled", String(!available));
        button.classList.toggle("is-active", destination.id === activeClientDestinationId);
        if (destination.id === activeClientDestinationId) {
            button.setAttribute("aria-current", "page");
        } else {
            button.removeAttribute("aria-current");
        }
        if (destination.disabledReason) button.title = destination.disabledReason;
    }
}

function setWorkspaceMode(mode) {
    const next = resolveAvailableNavigationEntryId(
        STANDALONE_CLIENT_WORKSPACES,
        mode,
        currentAccessRole,
        "chat",
    );
    const libraryActive = activeClientDestinationId === "library";
    for (const workspace of STANDALONE_CLIENT_WORKSPACES) {
        const tab = document.getElementById(workspace.tabId);
        const panel = document.getElementById(workspace.panelId);
        const visible = getVisibleNavigationEntries([workspace], currentAccessRole).length > 0;
        const active = !libraryActive && workspace.id === next;
        if (tab) {
            tab.hidden = !visible;
            tab.classList.toggle("is-active", active);
            tab.setAttribute("aria-selected", String(active));
            tab.tabIndex = active ? 0 : -1;
        }
        if (panel) panel.hidden = libraryActive || !active;
    }
    if (libraryWorkspacePanel) libraryWorkspacePanel.hidden = !libraryActive;
    if (next === "social" && !libraryActive) {
        setHumanInteractionEngaged(false);
        socialWorkspace?.show();
    } else {
        socialWorkspace?.hide();
    }
    if (libraryActive) {
        setHumanInteractionEngaged(false);
        libraryWorkspace?.show();
    } else {
        libraryWorkspace?.hide();
    }
}

function setClientDestination(destinationId) {
    if (destinationId === "community") return Boolean(clientSpaceRail?.navigate("common-room"));
    const next = resolveAvailableClientDestinationId(
        destinationId,
        currentAccessRole,
        "work",
    );
    if (!next) return false;
    activeClientDestinationId = next;
    if (clientApp) {
        clientApp.dataset.activeDestination = next;
        clientApp.dataset.clientReady = "true";
    }
    setWorkspaceMode(next === "social" ? "social" : "chat");
    renderClientDestinationNavigation();
    return true;
}

clientDestinationNav?.addEventListener("click", event => {
    const button = event.target.closest?.("[data-client-destination]");
    if (!button || button.disabled || button.hidden) return;
    if (button.dataset.clientDestination === "community") {
        clientSpaceRail?.navigate("common-room");
        return;
    }
    setClientDestination(button.dataset.clientDestination);
});

chatWorkspaceTab?.addEventListener("click", () => setClientDestination("work"));
socialWorkspaceTab?.addEventListener("click", () => setClientDestination("social"));

const workspaceTabs = document.getElementById("houseWorkspaceTabs");
workspaceTabs?.addEventListener("keydown", event => {
    const activeTab = event.target.closest?.('[role="tab"]');
    const activeWorkspace = STANDALONE_CLIENT_WORKSPACES.find(entry => entry.tabId === activeTab?.id);
    if (!activeWorkspace) return;

    const nextWorkspaceId = resolveNextNavigationEntryId(
        STANDALONE_CLIENT_WORKSPACES,
        activeWorkspace.id,
        event.key,
        currentAccessRole,
    );
    if (!nextWorkspaceId) return;
    const nextWorkspace = STANDALONE_CLIENT_WORKSPACES.find(entry => entry.id === nextWorkspaceId);
    const nextTab = nextWorkspace ? document.getElementById(nextWorkspace.tabId) : null;
    if (!nextTab || nextTab.hidden || nextTab.disabled) return;

    event.preventDefault();
    setClientDestination(nextWorkspaceId === "social" ? "social" : "work");
    nextTab.focus();
});

function setHouseConnectionStatus(state, message) {
    if (!houseConnectionStatus) return;
    houseConnectionStatus.dataset.state = state;
    houseConnectionStatus.textContent = message;
}

function setAccessRole(role, participant = null) {
    currentAccessRole = role === "user" ? "user" : "owner";
    currentParticipantAvailable = currentAccessRole === "user" || participant?.available === true;
    setHouseUiTimeZone(currentAccessRole === "user" ? getBrowserTimeZone() : null);
    document.body.dataset.accessRole = currentAccessRole;
    if (houseSignOutButton) houseSignOutButton.hidden = false;
    if (clientApp) clientApp.dataset.clientReady = "true";
    renderClientDestinationNavigation();
    for (const workspace of STANDALONE_CLIENT_WORKSPACES) {
        const tab = document.getElementById(workspace.tabId);
        if (tab) tab.hidden = !getVisibleNavigationEntries([workspace], currentAccessRole).length;
    }
    // Owner administration and the linked human participant remain distinct.
    clientSpaceRail?.setAccessRole(currentAccessRole, currentParticipantAvailable);
    inviteOnlySpaces?.setAccessRole(currentAccessRole, currentParticipantAvailable);
    houseLibraryWorkspace?.setAccessRole(currentAccessRole, currentParticipantAvailable);
    houseWorkWorkspace?.setAccessRole(currentAccessRole);
    socialWorkspace?.setRole(currentAccessRole === "user" ? "user" : null);
    libraryWorkspace?.setRole(currentAccessRole === "user" ? "user" : null);
    directMessagesWorkspace?.setRole(currentParticipantAvailable ? "user" : null);
    commonRoomWorkspace?.refreshResidentVisibility();
    for (const id of CLIENT_OWNER_ONLY_ELEMENT_IDS) {
        const element = document.getElementById(id);
        if (element) element.hidden = currentAccessRole !== "owner";
    }
    setClientDestination("work");
}

const ownerLoginModal = document.getElementById("ownerLoginModal");
const ownerLoginForm = document.getElementById("ownerLoginForm");
const ownerApiKeyInput = document.getElementById("ownerApiKey");
const ownerLoginError = document.getElementById("ownerLoginError");
const ownerLoginSubmit = document.getElementById("ownerLoginSubmit");
const houseConnectionStatus = document.getElementById("houseConnectionStatus");
const houseSignOutButton = document.getElementById("houseSignOutButton");
const clientSettingsBtn = document.getElementById("clientSettingsBtn");
const clientSettingsModal = document.getElementById("clientSettingsModal");
const ownerLoginDialogFocus = createDialogFocusManager(ownerLoginModal);
const clientSettingsDialogFocus = createDialogFocusManager(clientSettingsModal, {
    onEscape: () => closeClientSettings(),
});
const clientSettingsStatus = document.getElementById("clientSettingsStatus");
const clientBindAddressInput = document.getElementById("clientBindAddress");
const clientPortInput = document.getElementById("clientPort");
const clientHouseApiUrlInput = document.getElementById("clientHouseApiUrl");
const clientHouseApiCaFileInput = document.getElementById("clientHouseApiCaFile");
const clientHttpsEnabledCheckbox = document.getElementById("clientHttpsEnabled");
const clientTlsKeyFileInput = document.getElementById("clientTlsKeyFile");
const clientTlsCertFileInput = document.getElementById("clientTlsCertFile");
const clientAllowedOriginsInput = document.getElementById("clientAllowedOrigins");
const saveClientSettingsBtn = document.getElementById("saveClientSettingsBtn");

function requestOwnerLogin() {
    if (!ownerLoginInProgress) {
        ownerLoginInProgress = new Promise(resolve => { resolveOwnerLogin = resolve; });
        ownerLoginError.textContent = "";
        ownerLoginModal.classList.remove("hidden");
        ownerLoginDialogFocus.activate({ initialFocus: ownerApiKeyInput });
    }
    return ownerLoginInProgress;
}

ownerLoginForm?.addEventListener("submit", async event => {
    event.preventDefault();
    const apiKey = ownerApiKeyInput.value;
    if (!apiKey) return;

    ownerLoginSubmit.disabled = true;
    ownerLoginError.textContent = "Signing in…";
    try {
        const endpoint = apiKey.startsWith("house_user_") ? "/api/auth/user/login" : "/api/auth/login";
        const login = await fetch(endpoint, {
            method: "POST",
            credentials: "same-origin",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ api_key: apiKey })
        });
        const result = await login.json().catch(() => ({}));
        if (!login.ok || result.success !== true) {
            throw new Error(result.error || "House authentication failed");
        }

        // The raw key exists only in this form and this one login request.
        // The server replaces it with an HttpOnly session cookie.
        ownerApiKeyInput.value = "";
        setAccessRole(result.data?.role || "owner", result.data?.participant);
        if (currentAccessRole === "user") await loadUserTimeZone();
        ownerLoginError.textContent = "";
        ownerLoginModal.classList.add("hidden");
        ownerLoginDialogFocus.deactivate();
        const resolve = resolveOwnerLogin;
        resolveOwnerLogin = null;
        if (resolve) resolve(true);
    } catch (error) {
        ownerLoginError.textContent = error.message;
        ownerApiKeyInput.focus();
        ownerApiKeyInput.select();
    } finally {
        ownerLoginSubmit.disabled = false;
    }
});

async function apiFetch(input, init = {}) {
    const options = { ...init, credentials: "same-origin" };
    let response = await fetch(input, options);
    if (response.status !== 401 || input === "/api/auth/login") return response;

    const authenticated = await requestOwnerLogin();
    if (!authenticated) return response;

    ownerLoginInProgress = null;
    // The key is not persisted in browser storage or sent with ordinary API
    // requests. The server retains it only as an HttpOnly session cookie.
    // The initial session probe may have run before this login completed. Start
    // contextual one-shot approval prompts after owner authentication.
    if (currentAccessRole === "owner") {
        await loadOwnerDisplayName();
        startToolApprovalWatch();
    }
    return fetch(input, options);
}

async function loadUserTimeZone() {
    if (currentAccessRole !== "user") return;
    const detectedTimeZone = getBrowserTimeZone();
    setHouseUiTimeZone(detectedTimeZone);
    try {
        const response = await apiFetch(`${API_BASE_URL}/users/me`, { cache: "no-store" });
        const result = await response.json().catch(() => ({}));
        if (!response.ok || result.success !== true || !result.data?.user) {
            throw new Error(result.error || "Could not load user preferences");
        }
        const user = result.data.user;
        const mode = user.time_zone_mode === "manual" ? "manual" : "auto";
        let timeZone = mode === "manual" && user.time_zone ? user.time_zone : detectedTimeZone;
        if (mode === "auto" && user.time_zone !== detectedTimeZone) {
            const updated = await apiFetch(`${API_BASE_URL}/users/me`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ time_zone: detectedTimeZone, time_zone_mode: "auto" }),
            });
            const outcome = await updated.json().catch(() => ({}));
            if (!updated.ok || outcome.success !== true) {
                throw new Error(outcome.error || "Could not save the detected time zone");
            }
            timeZone = outcome.data?.user?.time_zone || detectedTimeZone;
        }
        setHouseUiTimeZone(timeZone);
    } catch (error) {
        console.debug("User time-zone preference unavailable; using this device's time zone:", error.message);
        setHouseUiTimeZone(detectedTimeZone);
    }
}

async function switchHouseAccount() {
    if (!houseSignOutButton) return;
    houseSignOutButton.disabled = true;
    setHouseConnectionStatus("connecting", "Signing out of House…");
    try {
        // Clear both role-bound sessions so the next sign-in can choose either
        // the owner key or a human-user key without stale cookie ambiguity.
        for (const endpoint of ["/api/auth/logout", "/api/auth/user/logout"]) {
            const response = await fetch(endpoint, { method: "POST", credentials: "same-origin" });
            if (!response.ok) throw new Error(`House sign-out failed (HTTP ${response.status})`);
        }
        window.location.reload();
    } catch (error) {
        setHouseConnectionStatus("error", `Could not switch House account: ${error.message}`);
        houseSignOutButton.disabled = false;
    }
}

houseSignOutButton?.addEventListener("click", () => void switchHouseAccount());

socialWorkspace = new HouseSocialWorkspace({
    root: document.getElementById("socialWorkspaceRoot"),
    apiBaseUrl: API_BASE_URL,
    request: (url, init) => apiFetch(url, init),
    tabElement: socialWorkspaceTab,
});

libraryWorkspace = new HouseLibraryWorkspace({
    root: document.getElementById("libraryWorkspaceRoot"),
    apiBaseUrl: API_BASE_URL,
    request: (url, init) => apiFetch(url, init),
    getResidentId: () => selectedResidentId,
});
let residentsLoaded = false;

commonRoomWorkspace = mountCommonRoomWorkspace({
    root: document.getElementById("houseSpaceShell"),
    request: apiFetch,
    apiBaseUrl: API_BASE_URL,
    getAccessRole: () => currentAccessRole,
    getParticipantAvailable: () => currentParticipantAvailable,
    getHiddenResidentIds: () => residentsLoaded
        ? residents.filter(resident => resident.sidebar_visible === false).map(resident => resident.id)
        : null,
    onLeaveRoom: () => {
        void inviteOnlySpaces?.refresh();
        clientSpaceRail?.navigate("common-room");
    },
    onRoomAccessLost: () => {
        void inviteOnlySpaces?.refresh();
        clientSpaceRail?.navigate("common-room", { replace: true });
    },
    onRoomUpdated: () => { void inviteOnlySpaces?.refresh(); },
});

clientSpaceRail = mountSpaceRail({
    root: document.getElementById("houseSpaceShell"),
    getAccessRole: () => currentAccessRole,
    onRouteChange: (route, visible, roomId) => {
        commonRoomWorkspace?.setRoute(route, visible, roomId);
        inviteOnlySpaces?.setRoute(route, visible, roomId);
        houseSpaceWorkspace?.setRoute(route, visible);
        houseLibraryWorkspace?.setRoute(route, visible, currentAccessRole);
        houseWorkWorkspace?.setRoute(route, visible, currentAccessRole);

        const workActive = Boolean(visible && route === "work");
        const directMessagesActive = Boolean(visible && route === "direct-messages" && currentParticipantAvailable);
        const workArea = document.getElementById("houseSpaceWorkArea");
        const workContext = document.getElementById("houseSpaceWorkContext");
        const contextEmpty = document.getElementById("houseSpaceContextEmpty");
        const conversationList = document.getElementById("houseSpaceConversationList");
        const mainContent = document.getElementById("houseSpaceMainContent");
        const directMessagesArea = document.getElementById("houseSpaceDirectMessagesArea");

        if (workArea) workArea.hidden = !workActive;
        if (workContext) workContext.hidden = !workActive;
        if (contextEmpty) contextEmpty.hidden = workActive;
        if (conversationList) conversationList.hidden = workActive;
        if (directMessagesArea) directMessagesArea.hidden = !directMessagesActive;
        if (mainContent) mainContent.hidden = directMessagesActive || workActive;

        if (workActive) {
            const contextTitle = document.getElementById("houseSpaceContextTitle");
            const contextLabel = document.getElementById("houseSpaceContextLabel");
            const contextEyebrow = document.getElementById("houseSpaceContextEyebrow");
            const mainEyebrow = document.getElementById("houseSpaceMainEyebrow");
            const mainTitle = document.getElementById("houseSpaceMainTitle");
            const mainSummary = document.getElementById("houseSpaceMainSummary");
            if (contextTitle) contextTitle.textContent = "Work";
            if (contextLabel) contextLabel.textContent = "RESIDENT WORK";
            if (contextEyebrow) contextEyebrow.textContent = "HOUSE WORK";
            if (mainEyebrow) mainEyebrow.textContent = "THE HOUSE / WORK";
            if (mainTitle) mainTitle.textContent = "Work";
            if (mainSummary) mainSummary.textContent = "Projects, goals, tasks, and next actions across the residents you can access.";
        }

        if (directMessagesActive) {
            if (!directMessagesWorkspace) {
                directMessagesWorkspace = new HouseSocialWorkspace({
                    root: document.getElementById("houseSpaceDirectMessagesRoot"),
                    apiBaseUrl: API_BASE_URL,
                    request: (url, init) => apiFetch(url, init),
                    role: "user",
                    title: "Direct Messages",
                    description: "Private one-to-one conversations, contact requests, and consent controls.",
                    includeAccountSettings: currentAccessRole === "user",
                });
            } else {
                directMessagesWorkspace.setRole("user");
            }
            if (!directMessagesWorkspace.visible) directMessagesWorkspace.show();
        } else if (directMessagesWorkspace?.visible) {
            directMessagesWorkspace.hide();
        }
    },
});

inviteOnlySpaces = mountInviteOnlySpaces({
    root: document.getElementById("houseSpaceShell"),
    request: apiFetch,
    apiBaseUrl: API_BASE_URL,
    getAccessRole: () => currentAccessRole,
    onNavigate: (route, options) => clientSpaceRail?.navigate(route, options),
});

houseSpaceWorkspace = mountHouseSpaceWorkspace({
    root: document.getElementById("houseSpaceShell"),
    request: apiFetch,
    apiBaseUrl: API_BASE_URL,
});

houseLibraryWorkspace = mountHouseLibraryWorkspace({
    root: document.getElementById("houseSpaceShell"),
    request: apiFetch,
    apiBaseUrl: API_BASE_URL,
    getAccessRole: () => currentAccessRole,
    getParticipantAvailable: () => currentParticipantAvailable,
});

houseWorkWorkspace = mountHouseWorkWorkspace({
    root: document.getElementById("houseSpaceWorkRoot"),
    contextRoot: document.getElementById("houseSpaceWorkResidentList"),
    request: apiFetch,
    apiBaseUrl: API_BASE_URL,
});


const humanInteractionLeaseController = new HumanInteractionLeaseController({
    request: async payload => {
        const response = await apiFetch(`${API_BASE_URL}/human-interaction`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok || result.success !== true) {
            throw new Error(result.error || `Human interaction lease failed (HTTP ${response.status})`);
        }
        return result.data;
    },
});

function syncHumanInteractionTarget(residentId = conversationTargetSelect?.value || selectedResidentId, conversationId = activeConversationId) {
    return humanInteractionLeaseController.setTarget({ residentId, conversationId });
}

function setHumanInteractionEngaged(engaged) {
    return humanInteractionLeaseController.setEngaged(engaged);
}

function setHumanInteractionPageActive() {
    return humanInteractionLeaseController.setPageActive(
        document.visibilityState === "visible" && document.hasFocus(),
    );
}

async function loadOwnerDisplayName() {
    if (currentAccessRole !== "owner") return;
    try {
        const response = await apiFetch(`${API_BASE_URL}/settings`, { cache: "no-store" });
        const result = await response.json().catch(() => ({}));
        if (!response.ok || result.success !== true) {
            throw new Error(result.error || `House settings request failed (HTTP ${response.status})`);
        }
        const configuredName = result.data?.owner_display_name;
        ownerDisplayName = typeof configuredName === "string" && configuredName.trim()
            ? configuredName.trim()
            : "Owner";
    } catch (error) {
        // Keep a meaningful local fallback if settings are temporarily unavailable.
        console.debug("Could not load House owner display name:", error.message);
    }
}

function closeClientSettings() {
    clientSettingsModal.classList.add("hidden");
    clientSettingsDialogFocus.deactivate();
}

async function openClientSettings() {
    clientSettingsStatus.textContent = "Loading local client settings…";
    const response = await apiFetch("/api/client/settings", { cache: "no-store" });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || result.success !== true) {
        throw new Error(result.error || "Could not load standalone client settings");
    }
    const settings = result.data || {};
    clientBindAddressInput.value = settings.CLIENT_HOST || "127.0.0.1";
    clientPortInput.value = settings.CLIENT_PORT ?? 9008;
    clientHouseApiUrlInput.value = settings.HOUSE_API_URL || "http://127.0.0.1:8000";
    clientHouseApiCaFileInput.value = settings.HOUSE_API_CA_FILE || "";
    clientHttpsEnabledCheckbox.checked = settings.CLIENT_TLS_ENABLED === true;
    clientTlsKeyFileInput.value = settings.CLIENT_TLS_KEY_FILE || "";
    clientTlsCertFileInput.value = settings.CLIENT_TLS_CERT_FILE || "";
    clientAllowedOriginsInput.value = (settings.CLIENT_ALLOWED_ORIGINS || "").split(",").map(value => value.trim()).filter(Boolean).join("\n");
    clientSettingsStatus.textContent = "Settings are stored in the private client.env file. All listener and upstream changes require a client restart.";
    clientSettingsModal.classList.remove("hidden");
    clientSettingsDialogFocus.activate();
}

async function saveClientSettings() {
    const port = Number(clientPortInput.value);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
        throw new Error("Client listening port must be between 1 and 65535.");
    }
    const apiUrl = clientHouseApiUrlInput.value.trim();
    let parsedApiUrl;
    try { parsedApiUrl = new URL(apiUrl); }
    catch { throw new Error("House Core API origin must be a valid HTTP(S) origin."); }
    if (!["http:", "https:"].includes(parsedApiUrl.protocol) || parsedApiUrl.pathname !== "/" ||
        parsedApiUrl.search || parsedApiUrl.hash || parsedApiUrl.username || parsedApiUrl.password) {
        throw new Error("House Core API must be an HTTP(S) origin without a path or credentials.");
    }
    if (clientHttpsEnabledCheckbox.checked &&
        (!clientTlsKeyFileInput.value.trim() || !clientTlsCertFileInput.value.trim())) {
        throw new Error("HTTPS requires both TLS private key and certificate file paths.");
    }
    const allowedOrigins = clientAllowedOriginsInput.value.split(/[\r\n,]/).map(value => value.trim()).filter(Boolean).join(",");
    const body = {
        CLIENT_HOST: clientBindAddressInput.value.trim(),
        CLIENT_PORT: port,
        HOUSE_API_URL: apiUrl,
        HOUSE_API_CA_FILE: clientHouseApiCaFileInput.value.trim(),
        CLIENT_TLS_ENABLED: clientHttpsEnabledCheckbox.checked,
        CLIENT_TLS_KEY_FILE: clientTlsKeyFileInput.value.trim(),
        CLIENT_TLS_CERT_FILE: clientTlsCertFileInput.value.trim(),
        CLIENT_ALLOWED_ORIGINS: allowedOrigins,
    };
    saveClientSettingsBtn.disabled = true;
    clientSettingsStatus.textContent = "Saving local settings…";
    try {
        const response = await apiFetch("/api/client/settings", {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok || result.success !== true) {
            throw new Error(result.error || "Could not save standalone client settings");
        }
        clientSettingsStatus.textContent = "Saved to the private client.env file. Restart the standalone client for the new bind address, port, HTTPS, and upstream House URL to take effect.";
    } finally {
        saveClientSettingsBtn.disabled = false;
    }
}

// State
let residents = [];
const residentLifecycleStates = new Map();
const lifecycleControlInFlight = new Set();
const residentWorkRecoveryStates = new Map();
const residentWorkRecoveryOpen = new Set();
const recoveryActionInFlight = new Set();
const residentWorkRunStates = new Map();
const residentWorkRunsOpen = new Set();
const workRunControlInFlight = new Set();
const residentListItemCache = new Map();
const residentWorkRunsIncludeArchived = new Set();
const residentWorkRunInspectionStates = new Map();

let selectedResidentId = null;
let inferenceUsageRevision = 0;
const inferenceUsageSnapshotSignatures = new Map();
let conversations = [];
let activeConversationId = null;

// Multi-thread and mixed group conversation controls. The selected thread is
// explicit client state; background discovery never changes it just because a
// newer conversation exists.
let conversationToolbar = null;
let conversationThreadOptionsSignature = null;
let conversationTargetOptionsSignature = null;
let conversationThreadSelect = null;
let newConversationButton = null;
let newGroupConversationButton = null;
let conversationTargetSelect = null;
let conversationInvitationsButton = null;
let addConversationParticipantButton = null;
let conversationParticipants = [];
let groupTargetResidentId = null;

/**
 * Background refreshes must not replace a surface while the owner is reading,
 * selecting text, hovering its menu, or editing a control inside it. Keep the
 * newest update and apply it when the interaction ends.
 */
const deferredHouseUiUpdates = new Map();

function houseUiSurfaceIsInUse(surface) {
    if (!surface?.isConnected) return false;
    // Passive pointer hover must never hold ordinary background data updates.
    // Only explicit popovers opt into hover preservation; focus and selection
    // continue to protect controls and text the owner is actively using.
    if (surface.matches("[data-house-hover-lock]:hover") ||
        surface.querySelector("[data-house-hover-lock]:hover")) return true;

    const active = document.activeElement;
    if (active && (active === surface || surface.contains(active))) {
        const editingControl = active.matches(
            "input, textarea, select, [contenteditable='true'], [role='combobox'], [role='listbox']",
        );
        const focusedPopover = active.closest?.("[data-house-hover-lock]");
        if (editingControl || (focusedPopover &&
            (focusedPopover === surface || surface.contains(focusedPopover)))) return true;
    }

    const selection = window.getSelection?.();
    if (selection && !selection.isCollapsed) {
        const anchor = selection.anchorNode;
        const focus = selection.focusNode;
        if ((anchor && (anchor === surface || surface.contains(anchor))) ||
            (focus && (focus === surface || surface.contains(focus)))) return true;
    }
    return false;
}

function setHouseUiText(element, value) {
    if (!element) return;
    const next = String(value ?? "");
    if (element.textContent === next) {
        delete element.dataset.housePendingText;
        return;
    }
    const selection = window.getSelection?.();
    if (selection && !selection.isCollapsed) {
        const anchor = selection.anchorNode;
        const focus = selection.focusNode;
        if ((anchor && (anchor === element || element.contains(anchor))) ||
            (focus && (focus === element || element.contains(focus)))) {
            element.dataset.housePendingText = next;
            return;
        }
    }
    element.textContent = next;
    delete element.dataset.housePendingText;
}

function updateHouseUiSurface(surface, update) {
    if (typeof update !== "function") return false;
    if (!surface?.isConnected) {
        update();
        return true;
    }
    if (houseUiSurfaceIsInUse(surface)) {
        deferredHouseUiUpdates.set(surface, update);
        return false;
    }
    deferredHouseUiUpdates.delete(surface);
    update();
    return true;
}

function flushDeferredHouseUiUpdates() {
    for (const [surface, update] of deferredHouseUiUpdates) {
        if (!surface?.isConnected) {
            deferredHouseUiUpdates.delete(surface);
            continue;
        }
        if (houseUiSurfaceIsInUse(surface)) continue;
        deferredHouseUiUpdates.delete(surface);
        try { update(); }
        catch (error) { console.warn("Deferred House UI update failed:", error); }
    }
}

function flushHouseUiPendingText() {
    const selection = window.getSelection?.();
    if (selection && !selection.isCollapsed) return;
    for (const element of document.querySelectorAll("[data-house-pending-text]")) {
        const next = element.dataset.housePendingText;
        element.textContent = next;
        delete element.dataset.housePendingText;
    }
}

document.addEventListener("pointerout", () => {
    window.requestAnimationFrame(() => {
        flushDeferredHouseUiUpdates();
        flushHouseUiPendingText();
    });
}, true);
document.addEventListener("focusout", () => {
    window.requestAnimationFrame(() => {
        flushDeferredHouseUiUpdates();
        flushHouseUiPendingText();
    });
}, true);
document.addEventListener("selectionchange", () => {
    flushDeferredHouseUiUpdates();
    flushHouseUiPendingText();
});

function ensureConversationToolbar() {
    if (conversationToolbar || !chatContainer?.parentElement) return;
    conversationToolbar = document.createElement("div");
    conversationToolbar.className = "house-conversation-toolbar";
    conversationToolbar.style.cssText = "display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:8px 12px;border-bottom:1px solid var(--house-border);background:var(--house-surface);";
    const label = document.createElement("label");
    label.textContent = "Thread";
    label.style.cssText = "font-size:12px;color:var(--house-muted);";
    conversationThreadSelect = document.createElement("select");
    conversationThreadSelect.setAttribute("aria-label", "Conversation thread");
    conversationThreadSelect.style.cssText = "min-width:140px;max-width:360px;flex:1;min-height:34px;border:1px solid var(--house-border);border-radius:8px;padding:5px 8px;background:var(--house-bg);color:var(--house-text);";
    conversationThreadSelect.addEventListener("change", () => {
        if (conversationThreadSelect.value) void loadConversationHistory(conversationThreadSelect.value);
    });
    newConversationButton = document.createElement("button");
    newConversationButton.type = "button";
    newConversationButton.className = "btn btn-secondary";
    newConversationButton.textContent = "New thread";
    newConversationButton.addEventListener("click", () => void createConversationThread());
    newGroupConversationButton = document.createElement("button");
    newGroupConversationButton.type = "button";
    newGroupConversationButton.className = "btn btn-secondary";
    newGroupConversationButton.textContent = "New group";
    newGroupConversationButton.addEventListener("click", () => void openNewGroupConversation());
    conversationTargetSelect = document.createElement("select");
    conversationTargetSelect.setAttribute("aria-label", "Send message to resident");
    conversationTargetSelect.title = "Choose which resident should respond in this group conversation.";
    conversationTargetSelect.style.cssText = conversationThreadSelect.style.cssText;
    conversationTargetSelect.addEventListener("change", () => syncHumanInteractionTarget());
    conversationInvitationsButton = document.createElement("button");
    conversationInvitationsButton.type = "button";
    conversationInvitationsButton.className = "btn btn-secondary";
    conversationInvitationsButton.textContent = "Invitations";
    conversationInvitationsButton.addEventListener("click", () => void openConversationInvitations());
    addConversationParticipantButton = document.createElement("button");
    addConversationParticipantButton.type = "button";
    addConversationParticipantButton.className = "btn btn-secondary";
    addConversationParticipantButton.textContent = "Add participant";
    addConversationParticipantButton.addEventListener("click", () => void openAddConversationParticipant());
    label.htmlFor = "houseConversationThreadSelect";
    conversationThreadSelect.id = "houseConversationThreadSelect";
    conversationToolbar.append(label, conversationThreadSelect, newConversationButton, newGroupConversationButton, conversationTargetSelect, conversationInvitationsButton, inferenceUsagePanel);
    conversationToolbar.append(addConversationParticipantButton);
    chatContainer.parentElement.insertBefore(conversationToolbar, chatContainer);
}

function renderConversationToolbar() {
    ensureConversationToolbar();
    if (!conversationToolbar) return;
    conversationToolbar.hidden = false;

    const threadOptions = conversations.map(conversation => {
        const title = typeof conversation.summary === "string" && conversation.summary.trim()
            ? conversation.summary.trim()
            : "Conversation";
        const date = conversation.updated_at || conversation.created_at;
        const unread = Math.max(0, Number(conversation.unread_count) || 0);
        return {
            value: conversation.id,
            label: (date ? title + " · " + formatHouseUiDate(date) : title) +
                (unread ? " · " + unread + " unread" : ""),
        };
    });
    const threadSignature = JSON.stringify(threadOptions);
    if (threadSignature !== conversationThreadOptionsSignature) {
        updateHouseUiSurface(conversationThreadSelect, () => {
            if (threadSignature === conversationThreadOptionsSignature) return;
            const options = threadOptions.length ? threadOptions : [{ value: "", label: "No threads yet" }];
            const fragment = document.createDocumentFragment();
            for (const item of options) {
                const option = document.createElement("option");
                option.value = item.value;
                option.textContent = item.label;
                fragment.appendChild(option);
            }
            conversationThreadSelect.replaceChildren(fragment);
            conversationThreadSelect.disabled = threadOptions.length === 0;
            conversationThreadOptionsSignature = threadSignature;
            const selectedThread = activeConversationId || "";
            if (conversationThreadSelect.value !== selectedThread) conversationThreadSelect.value = selectedThread;
        });
    } else {
        const selectedThread = activeConversationId || "";
        if (conversationThreadSelect.value !== selectedThread) conversationThreadSelect.value = selectedThread;
    }

    newConversationButton.disabled = !selectedResidentId;
    newGroupConversationButton.disabled = !selectedResidentId;

    const residentParticipants = conversationParticipants.filter(item => item.participant_kind === "resident");
    const targetOptions = residentParticipants.map(participant => ({
        value: participant.participant_id,
        label: "Send to " + (participant.display_name || "resident"),
    }));
    const targetSignature = JSON.stringify(targetOptions);
    if (targetSignature !== conversationTargetOptionsSignature) {
        updateHouseUiSurface(conversationTargetSelect, () => {
            if (targetSignature === conversationTargetOptionsSignature) return;
            const fragment = document.createDocumentFragment();
            for (const item of targetOptions) {
                const option = document.createElement("option");
                option.value = item.value;
                option.textContent = item.label;
                fragment.appendChild(option);
            }
            conversationTargetSelect.replaceChildren(fragment);
            conversationTargetOptionsSignature = targetSignature;
        });
    }
    conversationTargetSelect.hidden = residentParticipants.length < 2;
    if (residentParticipants.length) {
        const targetValue = residentParticipants.some(item => item.participant_id === groupTargetResidentId)
            ? groupTargetResidentId : (residentParticipants.some(item => item.participant_id === selectedResidentId)
                ? selectedResidentId : residentParticipants[0].participant_id);
        if (conversationTargetSelect.value !== targetValue) conversationTargetSelect.value = targetValue;
        groupTargetResidentId = targetValue;
    }
    conversationInvitationsButton.hidden = currentAccessRole !== "user";
    addConversationParticipantButton.hidden = !["owner", "user"].includes(currentAccessRole);
    const hasInviteableResident = Boolean(activeConversationId) &&
        conversationParticipants.some(item => item.participant_kind === "resident" && item.status === "accepted");
    addConversationParticipantButton.disabled = !hasInviteableResident;
    addConversationParticipantButton.title = !activeConversationId
        ? "Select a conversation before inviting someone."
        : hasInviteableResident
            ? "Invite a House user who already has access to every resident in this conversation."
            : "This conversation has no accepted resident participants.";
}
async function createConversationThread() {
    if (!selectedResidentId) return;
    const title = window.prompt("Name this conversation:", "New conversation");
    if (title === null) return;
    try {
        const response = await apiFetch(API_BASE_URL + "/conversations", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ resident_id: selectedResidentId, summary: title.trim() || "New conversation" })
        });
        const result = await response.json();
        if (!response.ok || !result.success) throw new Error(result.error || "Could not create conversation");
        const conversation = result.data;
        conversations = [conversation, ...conversations.filter(item => item.id !== conversation.id)];
        activeConversationId = conversation.id;
        renderConversationToolbar();
        await loadConversationHistory(conversation.id);
    } catch (error) {
        showSystemMessage("Could not create conversation: " + error.message);
    }
}


async function openAddConversationParticipant() {
    if (!["owner", "user"].includes(currentAccessRole) || !activeConversationId) return;
    const residentIds = conversationParticipants
        .filter(item => item.participant_kind === "resident" && item.status === "accepted")
        .map(item => item.participant_id);
    if (!residentIds.length) {
        showSystemMessage("This conversation has no resident participants to authorize.");
        return;
    }
    const existingUserIds = new Set(conversationParticipants
        .filter(item => item.participant_kind === "user" && ["accepted", "pending"].includes(item.status))
        .map(item => item.participant_id));
    const dialog = document.createElement("dialog");
    dialog.style.cssText = "width:min(520px,calc(100vw - 28px));max-height:85vh;overflow:auto;border:1px solid var(--house-border);border-radius:14px;background:var(--house-surface);color:var(--house-text);padding:20px;";
    const heading = document.createElement("h2");
    heading.textContent = "Add participant to this conversation";
    const list = document.createElement("div");
    list.style.cssText = "display:grid;gap:8px;margin:14px 0;";
    const status = document.createElement("p");
    status.setAttribute("role", "status");
    const actions = document.createElement("div");
    actions.style.cssText = "display:flex;justify-content:flex-end;gap:8px;";
    const close = document.createElement("button");
    close.type = "button";
    close.className = "btn btn-secondary";
    close.textContent = "Close";
    close.addEventListener("click", () => dialog.close());
    actions.appendChild(close);
    dialog.append(heading, list, status, actions);
    document.body.appendChild(dialog);
    dialog.addEventListener("close", () => dialog.remove(), { once: true });
    dialog.showModal();
    status.textContent = "Loading users with access to every resident in this conversation…";
    try {
        const url = API_BASE_URL + "/users/available?resident_ids=" + encodeURIComponent(residentIds.join(","));
        const response = await apiFetch(url, { cache: "no-store" });
        const result = await response.json();
        if (!response.ok || !result.success) throw new Error(result.error || "Could not load eligible users");
        const eligible = (Array.isArray(result.data) ? result.data : [])
            .filter(user => !existingUserIds.has(user.id));
        list.replaceChildren();
        if (!eligible.length) {
            status.textContent = "No additional active users currently have grants for every resident in this conversation.";
            return;
        }
        status.textContent = "Invitees must accept before they can see the existing conversation history.";
        for (const user of eligible) {
            const row = document.createElement("div");
            row.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px;border:1px solid var(--house-border);border-radius:9px;";
            const label = document.createElement("span");
            label.textContent = user.display_name + " (" + user.login_name + ")";
            const invite = document.createElement("button");
            invite.type = "button";
            invite.className = "btn btn-primary";
            invite.textContent = "Invite";
            invite.addEventListener("click", async () => {
                invite.disabled = true;
                try {
                    const action = await apiFetch(API_BASE_URL + "/conversations/" + encodeURIComponent(activeConversationId) + "/invitations", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ user_id: user.id })
                    });
                    const outcome = await action.json();
                    if (!action.ok || !outcome.success) throw new Error(outcome.error || "Could not invite user");
                    row.remove();
                    status.textContent = outcome.data?.reason === "already_member"
                        ? user.display_name + " is already a participant."
                        : "Invitation sent to " + user.display_name + ".";
                    if (outcome.data?.invited) {
                        const participant = outcome.data.participants?.find(item =>
                            item.participant_kind === "user" && item.participant_id === user.id);
                        if (participant) conversationParticipants = [
                            ...conversationParticipants.filter(item => !(item.participant_kind === "user" && item.participant_id === user.id)),
                            participant
                        ];
                    }
                    renderConversationToolbar();
                } catch (error) {
                    status.textContent = error.message;
                    invite.disabled = false;
                }
            });
            row.append(label, invite);
            list.appendChild(row);
        }
    } catch (error) {
        status.textContent = "Could not load eligible users: " + error.message;
    }
}

async function openConversationInvitations() {
    if (currentAccessRole !== "user") return;
    const dialog = document.createElement("dialog");
    dialog.style.cssText = "width:min(560px,calc(100vw - 28px));max-height:85vh;overflow:auto;border:1px solid var(--house-border);border-radius:14px;background:var(--house-surface);color:var(--house-text);padding:20px;";
    const heading = document.createElement("h2");
    heading.textContent = "Group conversation invitations";
    const list = document.createElement("div");
    list.style.cssText = "display:grid;gap:10px;margin:12px 0;";
    const status = document.createElement("p");
    status.setAttribute("role", "status");
    const close = document.createElement("button");
    close.type = "button";
    close.className = "btn btn-secondary";
    close.textContent = "Close";
    close.addEventListener("click", () => dialog.close());
    dialog.append(heading, list, status, close);
    document.body.appendChild(dialog);
    dialog.addEventListener("close", () => dialog.remove(), { once: true });
    dialog.showModal();
    status.textContent = "Loading invitations…";
    try {
        const response = await apiFetch(API_BASE_URL + "/conversations/invitations", { cache: "no-store" });
        const result = await response.json();
        if (!response.ok || !result.success) throw new Error(result.error || "Could not load invitations");
        const invitations = Array.isArray(result.data) ? result.data : [];
        list.replaceChildren();
        if (!invitations.length) {
            status.textContent = "You have no pending invitations.";
            return;
        }
        status.textContent = invitations.length + " pending invitation" + (invitations.length === 1 ? "" : "s");
        for (const invitation of invitations) {
            const card = document.createElement("section");
            card.style.cssText = "padding:12px;border:1px solid var(--house-border);border-radius:10px;";
            const title = document.createElement("strong");
            title.textContent = invitation.summary || "Group conversation";
            const detail = document.createElement("p");
            detail.style.cssText = "color:var(--house-muted);font-size:.9rem;";
            const residentName = residents.find(item => item.id === invitation.resident_id)?.name || "a resident";
            detail.textContent = "Invited by " + (invitation.invited_by_name || "a House user") + " · includes " + residentName;
            const actions = document.createElement("div");
            actions.style.cssText = "display:flex;gap:8px;justify-content:flex-end;";
            for (const decision of ["accept", "decline"]) {
                const button = document.createElement("button");
                button.type = "button";
                button.className = decision === "accept" ? "btn btn-primary" : "btn btn-secondary";
                button.textContent = decision === "accept" ? "Accept" : "Decline";
                button.addEventListener("click", async () => {
                    button.disabled = true;
                    try {
                        const action = await apiFetch(
                            API_BASE_URL + "/conversations/" + encodeURIComponent(invitation.conversation_id) + "/invitations/" + decision,
                            { method: "POST" }
                        );
                        const actionResult = await action.json();
                        if (!action.ok || !actionResult.success) throw new Error(actionResult.error || "Could not update invitation");
                        card.remove();
                        status.textContent = decision === "accept" ? "Invitation accepted." : "Invitation declined.";
                        if (decision === "accept") {
                            await selectResident(invitation.resident_id);
                            const accepted = conversations.find(item => item.id === invitation.conversation_id);
                            if (accepted) await loadConversationHistory(accepted.id);
                        }
                    } catch (error) {
                        status.textContent = error.message;
                        button.disabled = false;
                    }
                });
                actions.appendChild(button);
            }
            card.append(title, detail, actions);
            list.appendChild(card);
        }
    } catch (error) {
        status.textContent = "Invitations unavailable: " + error.message;
    }
}
async function openNewGroupConversation() {
    if (!selectedResidentId) return;
    let eligibleUsers = [];
    const dialog = document.createElement("dialog");
    dialog.className = "house-group-conversation-dialog";
    dialog.style.cssText = "width:min(560px,calc(100vw - 28px));max-height:85vh;overflow:auto;border:1px solid var(--house-border);border-radius:14px;background:var(--house-surface);color:var(--house-text);padding:20px;";
    const form = document.createElement("form");
    const heading = document.createElement("h2");
    heading.textContent = "Create group conversation";
    const titleLabel = document.createElement("label");
    titleLabel.textContent = "Group name";
    const titleInput = document.createElement("input");
    titleInput.required = true;
    titleInput.maxLength = 120;
    titleInput.value = "Group conversation";
    titleInput.style.cssText = "display:block;width:100%;margin:6px 0 16px;padding:9px;border:1px solid var(--house-border);border-radius:8px;background:var(--house-bg);color:var(--house-text);";
    titleLabel.appendChild(titleInput);

    const residentFieldset = document.createElement("fieldset");
    residentFieldset.style.cssText = "border:1px solid var(--house-border);border-radius:10px;padding:10px;margin:0 0 14px;";
    const residentLegend = document.createElement("legend");
    residentLegend.textContent = "Additional residents";
    residentFieldset.appendChild(residentLegend);
    const residentChoices = new Map();
    for (const resident of residents.filter(item => item.id !== selectedResidentId)) {
        const label = document.createElement("label");
        label.style.cssText = "display:flex;align-items:center;gap:8px;padding:4px 0;";
        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.value = resident.id;
        checkbox.addEventListener("change", () => void refreshEligibleGroupUsers());
        label.append(checkbox, document.createTextNode(resident.name));
        residentFieldset.appendChild(label);
        residentChoices.set(resident.id, checkbox);
    }
    if (!residentChoices.size) {
        const note = document.createElement("p");
        note.textContent = "No other residents are available to add.";
        residentFieldset.appendChild(note);
    }

    const userFieldset = document.createElement("fieldset");
    userFieldset.style.cssText = "border:1px solid var(--house-border);border-radius:10px;padding:10px;margin:0 0 16px;";
    const userLegend = document.createElement("legend");
    userLegend.textContent = "Invite other human users";
    const userChoices = document.createElement("div");
    userFieldset.append(userLegend, userChoices);

    async function refreshEligibleGroupUsers() {
        const residentIds = [selectedResidentId, ...Array.from(residentChoices.values()).filter(box => box.checked).map(box => box.value)];
        userChoices.replaceChildren();
        const loading = document.createElement("p");
        loading.textContent = "Checking eligible users…";
        userChoices.appendChild(loading);
        try {
            const url = API_BASE_URL + "/users/available?resident_ids=" + encodeURIComponent(residentIds.join(","));
            const response = await apiFetch(url, { cache: "no-store" });
            const result = await response.json();
            if (!response.ok || !result.success) throw new Error(result.error || "Could not load users");
            eligibleUsers = Array.isArray(result.data) ? result.data : [];
            userChoices.replaceChildren();
            if (!eligibleUsers.length) {
                const note = document.createElement("p");
                note.textContent = "No other active users have access to every selected resident.";
                userChoices.appendChild(note);
                return;
            }
            for (const user of eligibleUsers) {
                const label = document.createElement("label");
                label.style.cssText = "display:flex;align-items:center;gap:8px;padding:4px 0;";
                const checkbox = document.createElement("input");
                checkbox.type = "checkbox";
                checkbox.name = "group-user";
                checkbox.value = user.id;
                label.append(checkbox, document.createTextNode(user.display_name + " (" + user.login_name + ")"));
                userChoices.appendChild(label);
            }
        } catch (error) {
            userChoices.replaceChildren();
            const note = document.createElement("p");
            note.textContent = "Could not load eligible users: " + error.message;
            userChoices.appendChild(note);
        }
    }

    const actions = document.createElement("div");
    actions.style.cssText = "display:flex;justify-content:flex-end;gap:8px;margin-top:14px;";
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "btn btn-secondary";
    cancel.textContent = "Cancel";
    cancel.addEventListener("click", () => dialog.close());
    const create = document.createElement("button");
    create.type = "submit";
    create.className = "btn btn-primary";
    create.textContent = "Create group";
    actions.append(cancel, create);
    form.append(heading, titleLabel, residentFieldset, userFieldset, actions);
    dialog.appendChild(form);
    document.body.appendChild(dialog);
    form.addEventListener("submit", async event => {
        event.preventDefault();
        create.disabled = true;
        try {
            const residentIds = Array.from(residentChoices.values()).filter(box => box.checked).map(box => box.value);
            const userIds = Array.from(userChoices.querySelectorAll('input[name="group-user"]:checked')).map(box => box.value);
            const response = await apiFetch(API_BASE_URL + "/conversations", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    resident_id: selectedResidentId,
                    resident_ids: residentIds,
                    user_ids: userIds,
                    participant_resident_ids: residentIds,
                    participant_user_ids: userIds,
                    summary: titleInput.value.trim() || "Group conversation"
                })
            });
            const result = await response.json();
            if (!response.ok || !result.success) throw new Error(result.error || "Could not create group conversation");
            const conversation = result.data;
            conversations = [conversation, ...conversations.filter(item => item.id !== conversation.id)];
            activeConversationId = conversation.id;
            renderConversationToolbar();
            dialog.close();
            dialog.remove();
            await loadConversationHistory(conversation.id);
            showSystemMessage("Group created. Human invitees must accept before they can view or participate.");
        } catch (error) {
            showSystemMessage("Could not create group: " + error.message);
        } finally {
            create.disabled = false;
        }
    });
    dialog.addEventListener("close", () => dialog.remove(), { once: true });
    dialog.showModal();
    await refreshEligibleGroupUsers();
}

let residentSelectionRevision = 0;
let conversationHistoryRevision = 0;
let conversationHistoryLoadInFlight = false;
// Loading and sending are tracked per resident. A slow selection/history request
// for one resident must not leave another resident's composer globally disabled.
const loadingResidentCounts = new Map();
const sendingResidentIds = new Set();

function isResidentLoading(residentId) {
    return (loadingResidentCounts.get(residentId) || 0) > 0;
}

function beginResidentLoad(residentId) {
    loadingResidentCounts.set(residentId, (loadingResidentCounts.get(residentId) || 0) + 1);
}

function endResidentLoad(residentId) {
    const remaining = (loadingResidentCounts.get(residentId) || 0) - 1;
    if (remaining > 0) loadingResidentCounts.set(residentId, remaining);
    else loadingResidentCounts.delete(residentId);
}
let conversationSyncInFlight = false;
let conversationSyncRequested = false;
let activeTurnId = null;
let activeTurnOutcomeUncertain = false;
let isCancellingTurn = false;
let runtimeRecoveryStatus = 'none';

// Browser/client lifecycle: compare this page's embedded source fingerprint
// with the server's current fingerprint and reload only when no resident turn
// or meaningful UI interaction would be interrupted.
const HOUSE_CLIENT_VERSION = document.querySelector('meta[name="house-client-version"]')?.content || null;
let clientUpdatePending = false;
let clientReloadScheduled = false;
let clientUpdateBanner = null;

function hasActiveUiWork() {
    const modalOpen = Boolean(document.querySelector(".modal:not(.hidden)"));
    return sendingResidentIds.size > 0 ||
        Boolean(activeTurnId) ||
        activeTurnOutcomeUncertain ||
        isCancellingTurn ||
        Boolean(messageInput.value.trim()) ||
        modalOpen;
}

function showClientUpdateNotice() {
    if (clientUpdateBanner) return;
    const banner = document.createElement("div");
    banner.id = "house-client-update-notice";
    banner.setAttribute("role", "status");
    banner.style.cssText = "position:fixed;z-index:2000;left:50%;bottom:18px;transform:translateX(-50%);max-width:min(680px,calc(100vw - 32px));padding:12px 16px;background:#26384b;border:1px solid #5b83aa;border-radius:8px;box-shadow:0 4px 24px #0009;color:#fff;display:flex;align-items:center;gap:14px;font:14px/1.4 system-ui,sans-serif";
    const message = document.createElement("span");
    message.textContent = "A House interface update is available. The page will reload when current activity is safe.";
    const reload = document.createElement("button");
    reload.type = "button";
    reload.textContent = "Reload now";
    reload.style.cssText = "flex:none;padding:7px 11px;border:0;border-radius:5px;background:#4a90d9;color:white;cursor:pointer";
    reload.addEventListener("click", () => window.location.reload());
    banner.append(message, reload);
    document.body.appendChild(banner);
    clientUpdateBanner = banner;
}

function maybeReloadForClientUpdate() {
    if (!clientUpdatePending || clientReloadScheduled || document.hidden || hasActiveUiWork()) return;
    clientReloadScheduled = true;
    window.setTimeout(() => {
        if (!clientUpdatePending) {
            clientReloadScheduled = false;
            return;
        }
        if (document.hidden || hasActiveUiWork()) {
            clientReloadScheduled = false;
            return;
        }
        window.location.reload();
    }, 1500);
}

function connectClientUpdateStream() {
    if (typeof EventSource !== "function") return;
    const source = new EventSource("/client-events");
    source.addEventListener("client.update_available", event => {
        let payload;
        try { payload = JSON.parse(event.data); } catch { return; }
        if (typeof payload?.version !== "string" ||
            (HOUSE_CLIENT_VERSION && payload.version === HOUSE_CLIENT_VERSION)) return;
        clientUpdatePending = true;
        showClientUpdateNotice();
        maybeReloadForClientUpdate();
    });
    source.onopen = () => {
        // Version comparison is a recovery path for updates that happened
        // while this browser was disconnected from the push stream.
        void checkClientVersion();
    };
    window.addEventListener("beforeunload", () => {
        void humanInteractionLeaseController.dispose();
        source.close();
    }, { once: true });
}

async function checkClientVersion() {
    try {
        const response = await fetch("/client-version", {
            cache: "no-store",
            credentials: "same-origin",
            headers: { "Cache-Control": "no-cache" },
        });
        if (!response.ok) return;
        const result = await response.json();
        // A page opened before fingerprint injection has no baseline. Once
        // the endpoint exists, reload it once to acquire the embedded version.
        if (typeof result.version !== "string" ||
            (HOUSE_CLIENT_VERSION && result.version === HOUSE_CLIENT_VERSION)) return;
        clientUpdatePending = true;
        showClientUpdateNotice();
        maybeReloadForClientUpdate();
    } catch (error) {
        // A transient version-check failure must never disrupt a working UI.
        console.debug("House UI version check unavailable:", error.message);
    }
}

// DOM Elements
const residentList = document.getElementById("residentList");
const workspaceResidentName = document.getElementById("workspaceResidentName");
const workspaceResidentMeta = document.getElementById("workspaceResidentMeta");

function updateWorkspaceHeader() {
    const resident = residents.find(item => item.id === selectedResidentId);
    if (workspaceResidentName) {
        workspaceResidentName.textContent = resident?.name || (selectedResidentId ? "Loading resident…" : "Choose a resident");
    }
    if (workspaceResidentMeta) {
        workspaceResidentMeta.textContent = selectedResidentId
            ? (resident?.status && resident.status !== "active" ? "Inactive resident · conversation history" : "Conversation and work space")
            : "Select a resident to begin";
    }
}
const hostResourceStatusToggle = document.getElementById("hostResourceStatusToggle");
const hostResourceStatusLabel = document.getElementById("hostResourceStatusLabel");
const hostResourceStatusChevron = document.getElementById("hostResourceStatusChevron");
const hostResourceStatusDetails = document.getElementById("hostResourceStatusDetails");
const hostResourceStatusSummary = document.getElementById("hostResourceStatusSummary");
const hostResourceStatusMemory = document.getElementById("hostResourceStatusMemory");
const hostResourceStatusStorage = document.getElementById("hostResourceStatusStorage");
const hostResourceStatusReason = document.getElementById("hostResourceStatusReason");
const hostResourceStatusUpdated = document.getElementById("hostResourceStatusUpdated");
let hostResourceStatusRefreshTimer = null;
let hostResourceStatusRefreshInFlight = false;

hostResourceStatusToggle?.addEventListener("click", () => {
    const expanded = hostResourceStatusToggle.getAttribute("aria-expanded") === "true";
    hostResourceStatusToggle.setAttribute("aria-expanded", expanded ? "false" : "true");
    hostResourceStatusDetails.hidden = expanded;
    hostResourceStatusChevron.textContent = expanded ? "Details ▾" : "Hide ▴";
});

const chatContainer = document.getElementById("chatContainer");
const messageInput = document.getElementById("messageInput");
const imageInput = document.getElementById("imageInput");
const attachImageBtn = document.getElementById("attachImageBtn");
const sendBtn = document.getElementById("sendBtn");
const stopBtn = document.getElementById("stopBtn");
const interjectBtn = document.getElementById("interjectBtn");

let residentsRefreshInFlight = false;
let residentFetchError = null;
const residentAutonomyRefreshInFlight = new Set();

async function refreshMissingResidentAutonomySettings() {
    if (currentAccessRole !== "owner") return;
    const missingResidents = residents.filter(resident =>
        resident?.id &&
        typeof resident.autonomy?.enabled !== "boolean" &&
        !residentAutonomyRefreshInFlight.has(resident.id)
    );
    if (missingResidents.length === 0) return;

    for (const resident of missingResidents) {
        residentAutonomyRefreshInFlight.add(resident.id);
        resident.autonomyLoadState = "loading";
    }
    renderResidentList();

    await Promise.all(missingResidents.map(async resident => {
        try {
            const response = await apiFetch(
                `${API_BASE_URL}/residents/${encodeURIComponent(resident.id)}/autonomy`,
                { cache: "no-store" },
            );
            const result = await response.json().catch(() => null);
            if (!response.ok || result?.success !== true ||
                typeof result.data?.enabled !== "boolean") {
                throw new Error(result?.error || "House did not return valid autonomy settings");
            }
            resident.autonomy = result.data;
            resident.autonomyLoadState = "loaded";
        } catch (error) {
            resident.autonomyLoadState = "unavailable";
            console.warn("Resident autonomy settings unavailable:", error.message);
        } finally {
            residentAutonomyRefreshInFlight.delete(resident.id);
        }
    }));

    renderResidentList();
}

async function fetchResidents({ quiet = false } = {}) {
    if (residentsRefreshInFlight) return;
    residentsRefreshInFlight = true;
    setHouseConnectionStatus("connecting", "Checking House connection…");
    try {
        const loadedResidents = [];
        const pageSize = 100;
        let totalPages = 1;

        for (let page = 1; page <= totalPages; page += 1) {
            const response = await apiFetch(
                `${API_BASE_URL}/residents?page=${page}&perPage=${pageSize}`,
                { cache: "no-store" },
            );
            const result = await response.json().catch(() => null);
            if (!response.ok) {
                throw new Error(describeResidentConnectionError(
                    response.status,
                    result?.error || result?.detail,
                ));
            }

            const parsedPage = parseResidentListPage(result);
            loadedResidents.push(...parsedPage.residents);
            if (parsedPage.totalPages !== null) {
                totalPages = parsedPage.totalPages;
            } else if (parsedPage.residents.length === pageSize) {
                totalPages = page + 1;
            } else {
                break;
            }
            if (parsedPage.residents.length === 0) break;
        }

        residents = loadedResidents;
        residentsLoaded = true;
        commonRoomWorkspace?.refreshResidentVisibility();
        void inviteOnlySpaces?.refresh();
        residentFetchError = null;
        const roleLabel = currentAccessRole === "user" ? "Human user"
            : currentAccessRole === "owner" ? "Owner" : "House";
        setHouseConnectionStatus("connected", `Connected to House · ${roleLabel}`);
        renderResidentList();
        if (currentAccessRole === "owner") void refreshMissingResidentAutonomySettings();
        if (currentAccessRole !== "user") void refreshResidentLifecycles();
    } catch (error) {
        residentFetchError = error.message || "The House connection could not be completed.";
        setHouseConnectionStatus("error", `House connection issue · ${residentFetchError}`);
        console.error("Error fetching residents:", error);
        if (residents.length === 0) renderResidentList();
        if (!quiet) showSystemMessage(`House connection issue: ${residentFetchError}`);
    } finally {
        residentsRefreshInFlight = false;
    }
}

/**
 * Render the resident list in the sidebar
 */
function isResidentActive(residentId) {
    const resident = residents.find(item => item.id === residentId);
    // Older House records without a lifecycle field retain the backend's
    // compatibility behavior and are treated as active.
    return Boolean(resident) && (!resident.status || resident.status === "active");
}

function updateSendButton() {
    const inactive = Boolean(selectedResidentId) && !isResidentActive(selectedResidentId);
    sendBtn.disabled = !selectedResidentId || inactive ||
        isResidentLoading(selectedResidentId) || sendingResidentIds.has(selectedResidentId);
    sendBtn.title = inactive
        ? "This resident is deactivated and cannot receive new messages."
        : "Send a message to the selected resident.";
}

function residentLifecycleControlsSignature(state, busy) {
    if (!state && !busy) return "empty";
    return JSON.stringify({
        owner_paused: state?.owner_paused === true,
        owner_pause_reason: state?.owner_pause_reason || null,
        system_paused: state?.system_paused === true,
        system_pause_reason: state?.system_pause_reason || null,
        reason: state?.reason || null,
        last_system_pause_reason: state?.last_system_pause_reason || null,
        rest_kind: state?.rest_kind || null,
        rest_until: state?.rest_until || null,
        current_action: state?.current_action?.summary || null,
        phase: state?.phase || null,
        pending_work_count: state?.pending_work_count ?? state?.pending_work?.length ?? null,
        last_status: state?.last_status || null,
        last_error: state?.last_error || null,
        busy,
    });
}

function createResidentListItem(resident) {
    const residentItem = document.createElement("div");
    residentItem.className = "resident-item";
    residentItem.dataset.residentId = resident.id;

    const name = document.createElement("div");
    name.className = "resident-name";
    const status = document.createElement("div");
    status.className = "resident-status";
    const pause = document.createElement("div");
    pause.className = "resident-pause-indicator";
    const autonomy = document.createElement("div");
    autonomy.className = "resident-autonomy";
    const lifecycleControls = document.createElement("div");
    lifecycleControls.className = "resident-lifecycle-controls-slot";
    const workRunControls = document.createElement("div");
    workRunControls.className = "resident-work-runs-slot";
    const workRecoveryControls = document.createElement("div");
    workRecoveryControls.className = "resident-work-recovery-slot";

    residentItem.append(name, status, pause, autonomy, lifecycleControls, workRunControls, workRecoveryControls);
    residentItem.addEventListener("click", () => selectResident(resident.id));
    return {
        item: residentItem, name, status, pause, autonomy, lifecycleControls, workRunControls, workRecoveryControls,
        lifecycleSignature: null, workRunSignature: undefined, workRecoverySignature: undefined,
    };
}

function updateResidentWorkRunButtonState(entry, resident) {
    if (!entry?.workRunControls) return;
    const busy = workRunControlInFlight.has(resident.id);
    const lifecycle = residentLifecycleStates.get(resident.id) || {};
    const residentPaused = lifecycle.owner_paused === true || lifecycle.system_paused === true;
    const runs = Array.isArray(residentWorkRunStates.get(resident.id)?.runs)
        ? residentWorkRunStates.get(resident.id).runs : [];
    for (const button of entry.workRunControls.querySelectorAll("button[data-resident-work-run-action]")) {
        const run = runs.find(item => item.id === button.dataset.residentWorkRunId);
        const action = button.dataset.residentWorkRunAction;
        const allowed = action === "inspect"
            ? Boolean(run) && residentWorkRunInspectionStates.get(residentWorkRunInspectionKey(resident.id, run.id))?.loading !== true
            : action === "pause" ? ["queued", "running"].includes(run?.status)
            : action === "resume" ? run?.status === "paused"
            : action === "cancel" ? ["queued", "running", "paused"].includes(run?.status)
            : action === "clear" ? ["completed", "failed", "cancelled", "expired"].includes(run?.status)
            : action === "interject" ? ["queued", "running", "paused"].includes(run?.status)
            : action === "recovery" ? run?.status === "blocked_uncertain" && residentPaused
            : false;
        button.disabled = busy || !allowed;
        if (action === "recovery") {
            const title = button.dataset.residentPauseTitle || "";
            button.title = residentPaused
                ? title
                : "Pause the resident or wait for a House safety hold before reviewing this structural recovery hold.";
        }
    }
}

function updateResidentListItemNow(resident) {
    if (!resident?.id) return null;
    let entry = residentListItemCache.get(resident.id);
    if (!entry) {
        entry = createResidentListItem(resident);
        residentListItemCache.set(resident.id, entry);
    }

    entry.item.classList.toggle("active", resident.id === selectedResidentId);
    setHouseUiText(entry.name, resident.name || "Unnamed resident");

    const lifecycleState = residentLifecycleStates.get(resident.id) || null;
    const currentStatus = resident.status === "deactivated"
        ? "Deactivated"
        : resident.status && resident.status !== "active"
            ? String(resident.status)
            : currentAccessRole === "user"
                ? (resident.public_status?.status || "Status unavailable")
                : residentLifecycleLabel(lifecycleState);
    setHouseUiText(entry.status, currentStatus || "Status unavailable");
    entry.status.title = residentLifecycleTitle(lifecycleState);
    entry.status.hidden = !currentStatus;

    const pauseLabel = currentAccessRole === "user"
        ? (resident.public_status?.paused === true ? "Paused" : "")
        : residentPauseLabel(lifecycleState);
    entry.pause.hidden = !pauseLabel;
    entry.pause.dataset.kind = lifecycleState?.system_paused === true ||
        ["provider_outcome_uncertain", "capability_outcome_uncertain"].includes(
            lifecycleState?.reason || lifecycleState?.system_pause_reason
        ) ? "safety" : "owner";
    setHouseUiText(entry.pause, pauseLabel);
    entry.pause.title = currentAccessRole === "user"
        ? (pauseLabel ? "Resident is paused." : "")
        : residentLifecycleTitle(lifecycleState);

    const autonomyKnown = currentAccessRole === "user"
        ? typeof resident.public_status?.autonomy_enabled === "boolean"
        : typeof resident.autonomy?.enabled === "boolean";
    entry.autonomy.hidden = false;
    if (autonomyKnown) {
        const autonomyEnabled = currentAccessRole === "user"
            ? resident.public_status.autonomy_enabled
            : resident.autonomy.enabled;
        const nextWake = currentAccessRole !== "user" && resident.autonomy.next_wake_at
            ? formatHouseUiDateTime(resident.autonomy.next_wake_at) : null;
        entry.autonomy.className = "resident-autonomy " + (autonomyEnabled ? "enabled" : "disabled");
        setHouseUiText(entry.autonomy, "Autonomy: " + (autonomyEnabled ? "Enabled" : "Disabled"));
        entry.autonomy.title = autonomyEnabled
            ? "Scheduled autonomy enabled" + (nextWake ? " · Next cycle: " + nextWake : "")
            : "Scheduled autonomy disabled";
    } else if (currentAccessRole !== "user") {
        const loading = currentAccessRole === "owner" && resident.autonomyLoadState !== "unavailable";
        entry.autonomy.className = "resident-autonomy unavailable";
        setHouseUiText(entry.autonomy, loading ? "Autonomy: Checking…" : "Autonomy: Unavailable");
        entry.autonomy.title = loading
            ? "House autonomy settings are being checked."
            : "House did not return autonomy settings for this resident.";
    } else {
        entry.autonomy.className = "resident-autonomy unavailable";
        setHouseUiText(entry.autonomy, "Autonomy: Unavailable");
        entry.autonomy.title = "House did not return public autonomy status for this shared resident.";
    }

    if (currentAccessRole !== "user") {
        const lifecycleSignature = residentLifecycleControlsSignature(
            lifecycleState, lifecycleControlInFlight.has(resident.id)
        );
        if (entry.lifecycleSignature !== lifecycleSignature) {
            entry.lifecycleControls.replaceChildren();
            appendResidentLifecycleControls(entry.lifecycleControls, resident);
            entry.lifecycleSignature = lifecycleSignature;
        }

        const workRunSignature = JSON.stringify({
            state: residentWorkRunStates.get(resident.id) || null,
            busy: workRunControlInFlight.has(resident.id),
        });
        if (entry.workRunSignature !== workRunSignature) {
            entry.workRunControls.replaceChildren();
            appendResidentWorkRunControls(entry.workRunControls, resident);
            entry.workRunSignature = workRunSignature;
        }

        const workRecoverySignature = JSON.stringify({
            state: residentWorkRecoveryStates.get(resident.id) || null,
            busy: recoveryActionInFlight.has(resident.id),
        });
        if (entry.workRecoverySignature !== workRecoverySignature) {
            entry.workRecoveryControls.replaceChildren();
            appendResidentWorkRecoveryControls(entry.workRecoveryControls, resident);
            entry.workRecoverySignature = workRecoverySignature;
        }
        entry.workRecoveryControls.setAttribute("aria-busy", String(recoveryActionInFlight.has(resident.id)));
    } else {
        entry.lifecycleControls.replaceChildren();
        entry.workRunControls.replaceChildren();
        entry.workRecoveryControls.replaceChildren();
        entry.lifecycleSignature = null;
        entry.workRunSignature = null;
        entry.workRecoverySignature = null;
    }
    return entry;
}

/**
 * Update only the selected resident card. A live activity event must not
 * replace every resident card, work panel, and action menu in the sidebar.
 */
function updateResidentListItem(resident) {
    if (!resident?.id) return null;
    const existing = residentListItemCache.get(resident.id);
    if (!existing) {
        renderResidentList();
        return residentListItemCache.get(resident.id) || null;
    }
    updateResidentWorkRunButtonState(existing, resident);
    updateHouseUiSurface(existing.item, () => {
        const latest = residents.find(item => item.id === resident.id) || resident;
        updateResidentListItemNow(latest);
    });
    return existing;
}

function renderResidentListNow() {
    updateWorkspaceHeader();

    if (!residents.length) {
        for (const entry of residentListItemCache.values()) entry.item.remove();
        residentListItemCache.clear();
        let emptyState = residentList.querySelector(".resident-empty-state");
        if (!emptyState) {
            emptyState = document.createElement("div");
            emptyState.className = "resident-empty-state";
        }
        setHouseUiText(emptyState, getResidentEmptyState(currentAccessRole, residentFetchError));
        let retry = residentList.querySelector(".resident-retry-button");
        if (!retry) {
            retry = document.createElement("button");
            retry.type = "button";
            retry.className = "btn btn-secondary resident-retry-button";
            retry.textContent = "Retry House connection";
            retry.addEventListener("click", () => void fetchResidents());
        }
        if (residentList.children.length !== 2 ||
            residentList.children[0] !== emptyState || residentList.children[1] !== retry) {
            residentList.replaceChildren(emptyState, retry);
        }
        return;
    }

    const visibleResidents = residents.filter(resident =>
        currentAccessRole === "user" || resident.sidebar_visible !== false
    );
    if (visibleResidents.length === 0) {
        for (const entry of residentListItemCache.values()) entry.item.remove();
        residentListItemCache.clear();
        let emptyState = residentList.querySelector(".resident-empty-state");
        if (!emptyState) {
            emptyState = document.createElement("div");
            emptyState.className = "resident-empty-state";
        }
        setHouseUiText(emptyState,
            "No residents are visible in this sidebar. Ask an owner to make a resident visible.");
        residentList.replaceChildren(emptyState);
        return;
    }

    const wanted = new Set(visibleResidents.map(resident => resident.id));
    for (const child of [...residentList.children]) {
        if (!child.dataset?.residentId || !wanted.has(child.dataset.residentId)) child.remove();
    }
    visibleResidents.forEach((resident, index) => {
        const entry = updateResidentListItemNow(resident);
        const current = residentList.children[index] || null;
        if (current !== entry.item) residentList.insertBefore(entry.item, current);
    });
    for (const [residentId, entry] of residentListItemCache) {
        if (wanted.has(residentId)) continue;
        entry.item.remove();
        residentListItemCache.delete(residentId);
    }
}

function renderResidentList() {
    if (!residentList) return;
    for (const resident of residents) {
        const entry = residentListItemCache.get(resident.id);
        if (entry) updateResidentWorkRunButtonState(entry, resident);
    }
    return updateHouseUiSurface(residentList, renderResidentListNow);
}

function updateResidentLiveActivity(residentId, status) {
    if (typeof residentId !== "string") return;
    const previous = residentLifecycleStates.get(residentId) || {};
    if ((status || null) === (previous.live_turn_status || null)) return;
    const next = { ...previous };
    if (status) next.live_turn_status = status;
    else delete next.live_turn_status;
    residentLifecycleStates.set(residentId, next);
    const resident = residents.find(item => item.id === residentId);
    if (resident) updateResidentListItem(resident);
}

function describeSystemPauseReason(reason) {
    const labels = {
        provider_outcome_uncertain: "provider outcome needs review",
        capability_outcome_uncertain: "capability outcome needs review",
    };
    return labels[reason] || (reason ? String(reason).replaceAll("_", " ") : "safety hold");
}

function residentLifecycleLabel(state) {
    if (!state) return "";
    const liveLabels = {
        thinking: "Thinking",
        responding: "Responding",
        using_tool: "Using a tool",
        awaiting_approval: "Awaiting approval",
        waiting_for_resident_slot: "Waiting for resident slot",
        waiting_for_model_slot: "Waiting for inference slot",
        preparing_runtime: "Preparing runtime",
        outcome_uncertain: "Turn uncertain",
    };
    if (state.live_turn_status && liveLabels[state.live_turn_status]) return liveLabels[state.live_turn_status];
    if (state.scheduler?.inference_queued > 0) return "Queued for inference";
    if (state.scheduler?.deferred_busy) return "Waiting for active turn";
    if (state.rest_kind === "resident_choice") return "Resident resting";
    if (state.enabled !== true) return "Autonomy disabled";
    if (state.current_action) {
        if (state.phase === "reviewing") return "Reviewing";
        if (state.phase === "saving_memory") return "Saving memory";
        if (state.phase === "dreaming") return "Dreaming";
        return "Working";
    }
    if (state.phase === "dreaming") return "Dreaming";
    if (state.phase === "considering" && state.mode === "awake") return "Considering";
    if (state.pending_work_count > 0 && state.mode === "awake") return "Work queued";
    if (state.mode === "awake") return "Awake";
    if (state.mode === "asleep") return "Resting";
    return state.phase || "Unknown";
}

function residentPauseLabel(state) {
    if (!state) return "";
    const reason = state.reason || state.system_pause_reason;
    const activeSystemHold = ["provider_outcome_uncertain", "capability_outcome_uncertain"].includes(reason);
    const systemPaused = state.system_paused === true || activeSystemHold;
    const ownerPaused = state.owner_paused === true;
    if (ownerPaused && systemPaused) return "Paused by owner + House safety hold";
    if (ownerPaused) return "Paused by owner";
    if (systemPaused) return activeSystemHold
        ? `Paused by House · ${describeSystemPauseReason(reason)}`
        : "Paused by House · review complete; owner resume required";
    return "";
}

function describeResidentLifecycleStatus(status) {
    const labels = {
        yielded_for_human_interaction: "Yielded safely while you were here",
        deferred_human_interaction: "Waiting while you are here",
        deferred_busy: "Waiting for the resident's turn queue",
        deferred_provider_lane: "Waiting for provider/model lane recovery",
        blocked_uncertain: "House safety hold · outcome review required",
    };
    return labels[status] || String(status).replaceAll("_", " ");
}

function residentLifecycleTitle(state) {
    if (!state) return "Lifecycle details have not loaded yet.";
    const details = [
        state.owner_paused ? `Paused by owner${state.owner_pause_reason ? `: ${state.owner_pause_reason}` : ""}` : null,
        state.system_paused ? `Paused by House${state.system_pause_reason ? `: ${describeSystemPauseReason(state.system_pause_reason)}` : ""}` : null,
        state.rest_kind ? `Rest: ${state.rest_kind}` : null,
        state.current_action?.summary ? `Current work: ${state.current_action.summary}` : null,
        state.phase ? `Phase: ${state.phase}` : null,
        Number.isInteger(state.pending_work_count) ? `Queued work: ${state.pending_work_count}` :
            (state.pending_work?.length ? `Queued work: ${state.pending_work.length}` : null),
        state.last_status ? `Last status: ${describeResidentLifecycleStatus(state.last_status)}` : null,
        state.last_error ? `Last error: ${state.last_error}` : null,
    ].filter(Boolean);
    return details.join("\n") || "No additional lifecycle details.";
}

let residentLifecycleRefreshPromise = null;
let residentLifecycleRefreshRequested = false;

function refreshResidentLifecycles() {
    if (residentLifecycleRefreshPromise) {
        // Coalesce any refreshes that arrive during this pass into one latest
        // pass, and let callers await the complete reconciliation.
        residentLifecycleRefreshRequested = true;
        return residentLifecycleRefreshPromise;
    }
    residentLifecycleRefreshPromise = (async () => {
        try {
            do {
                residentLifecycleRefreshRequested = false;
                const current = [...residents];
                await Promise.allSettled(current.map(async resident => {
                    const response = await apiFetch(`${API_BASE_URL}/residents/${encodeURIComponent(resident.id)}/lifecycle`, { cache: "no-store" });
                    const result = await response.json();
                    if (!response.ok || !result.success) throw new Error(result.error || "Lifecycle unavailable");
                    const previous = residentLifecycleStates.get(resident.id) || {};
                    const next = { ...previous, ...result.data };
                    if ((result.data.scheduler?.inference_active || 0) > 0) {
                        next.live_turn_status = previous.live_turn_status || "thinking";
                    } else {
                        delete next.live_turn_status;
                    }
                    residentLifecycleStates.set(resident.id, next);
                    try { await refreshResidentWorkRecovery(resident.id); }
                    catch (error) { console.warn("Resident work recovery unavailable:", error.message); }
                    try { await refreshResidentWorkRuns(resident.id); }
                    catch (error) { console.warn("Resident long-running work unavailable:", error.message); }
                }));
                renderResidentList();
            } while (residentLifecycleRefreshRequested);
        } finally {
            residentLifecycleRefreshPromise = null;
        }
    })();
    return residentLifecycleRefreshPromise;
}

function appendResidentLifecycleControls(residentItem, resident) {
    const state = residentLifecycleStates.get(resident.id) || null;
    const controls = document.createElement("div");
    controls.style.cssText = "display:flex;gap:5px;flex-wrap:wrap;margin-top:5px";
    const addButton = (action, label, style) => {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = label;
        const activeSystemHold = ["provider_outcome_uncertain", "capability_outcome_uncertain"].includes(state?.reason);
        button.disabled = lifecycleControlInFlight.has(resident.id) || !state || (action === "resume" && activeSystemHold);
        button.title = action === "resume" && activeSystemHold
            ? `House safety hold: ${describeSystemPauseReason(state.reason)}. Resolve the outcome before resuming.`
            : action === "wake"
            ? "Explicitly wake the resident and end their open-ended rest choice."
            : action === "stop"
            ? "Stop autonomous work at a safe boundary and apply an owner pause. This does not page the Doctor."
            : action === "pause" ? "Pause future autonomous work without cancelling the current safe slice. This is an owner pause and will not page the Doctor."
            : state?.system_paused
                ? "House has reconciled the system safety hold. Resume to allow the resident to work again."
                : "Clear the owner pause; resident-chosen rest remains in effect.";
        button.style.cssText = `padding:4px 8px;border:1px solid #555;border-radius:5px;background:${style};color:#eee;font-size:.72rem;cursor:pointer`;
        button.addEventListener("click", event => {
            event.stopPropagation();
            void controlResidentLifecycle(resident.id, action);
        });
        controls.appendChild(button);
    };
    if (state?.owner_paused || state?.system_paused) addButton("resume", "Resume", "#285b38");
    else if (state?.mode === "asleep" &&
        (state?.rest_kind === "resident_choice" || state?.reason === "resident_rest")) {
        addButton("wake", "Wake", "#285b38");
    } else addButton("pause", "Pause", "#51452a");
    addButton("stop", "Stop work", "#702f2f");
    residentItem.appendChild(controls);
}


async function refreshResidentWorkRecovery(residentId) {
    const response = await apiFetch(`${API_BASE_URL}/residents/${encodeURIComponent(residentId)}/work-recovery`, { cache: "no-store" });
    const result = await response.json();
    if (!response.ok || !result.success) throw new Error(result.error || "Work recovery unavailable");
    residentWorkRecoveryStates.set(residentId, result.data);
}

async function refreshResidentWorkRuns(residentId, options = {}) {
    const includeArchived = typeof options.includeArchived === "boolean"
        ? options.includeArchived
        : residentWorkRunsIncludeArchived.has(residentId);
    const query = new URLSearchParams({ limit: "100", offset: "0" });
    if (includeArchived) query.set("include_archived", "true");
    const response = await apiFetch(
        `${API_BASE_URL}/residents/${encodeURIComponent(residentId)}/work-runs?${query.toString()}`,
        { cache: "no-store" },
    );
    const result = await response.json();
    if (!response.ok || !result.success) throw new Error(result.error || "Long-running work unavailable");
    residentWorkRunStates.set(residentId, {
        ...(result.data || { runs: [] }),
        include_archived: includeArchived,
    });
}

function residentWorkRunInspectionKey(residentId, runId) {
    return JSON.stringify([residentId, runId]);
}

function appendWorkRunInspection(card, residentId, run) {
    const inspection = residentWorkRunInspectionStates.get(residentWorkRunInspectionKey(residentId, run.id));
    if (!inspection) return;

    const section = document.createElement("section");
    section.className = "resident-work-run-inspection";
    if (inspection.loading) {
        section.textContent = "Loading the durable work-run record…";
        card.appendChild(section);
        return;
    }
    if (inspection.error) {
        section.textContent = `Inspection failed: ${inspection.error}`;
        card.appendChild(section);
        return;
    }

    const data = inspection.data || {};
    const inspectedRun = data.run || run;
    const details = document.createElement("details");
    details.open = true;
    const summary = document.createElement("summary");
    summary.textContent = "Inspection details";
    details.appendChild(summary);

    const facts = document.createElement("div");
    facts.className = "resident-work-run-detail-list";
    const addFact = (label, value) => {
        if (value === undefined || value === null || value === "") return;
        const item = document.createElement("div");
        item.className = "resident-work-run-meta";
        item.textContent = `${label}: ${typeof value === "string" ? value : JSON.stringify(value)}`;
        facts.appendChild(item);
    };
    addFact("Run ID", inspectedRun.id);
    addFact("Objective", inspectedRun.objective || inspectedRun.description || inspectedRun.goal || inspectedRun.summary);
    addFact("Status", inspectedRun.status);
    addFact("Started", inspectedRun.started_at || inspectedRun.created_at);
    addFact("Updated", inspectedRun.updated_at);
    addFact("Last turn", inspectedRun.last_turn_id);
    addFact("Latest checkpoint ID", inspectedRun.last_checkpoint_id);
    if (facts.childElementCount) details.appendChild(facts);

    const addJsonSection = (label, value) => {
        const heading = document.createElement("strong");
        heading.textContent = label;
        details.appendChild(heading);
        const pre = document.createElement("pre");
        pre.className = "resident-work-run-inspection-json";
        pre.textContent = value === null || value === undefined
            ? "None recorded."
            : JSON.stringify(value, null, 2);
        details.appendChild(pre);
    };
    addJsonSection("Latest checkpoint", data.checkpoint || null);
    addJsonSection("Linked work items", Array.isArray(data.work_items) ? data.work_items : []);
    addJsonSection("Interjections", Array.isArray(data.interjections) ? data.interjections : []);
    addJsonSection("Recovery reviews", Array.isArray(data.recovery_reviews) ? data.recovery_reviews : []);
    section.appendChild(details);
    card.appendChild(section);
}

function appendResidentWorkRunControls(residentItem, resident) {
    const state = residentWorkRunStates.get(resident.id);
    if (!state) return;
    const runs = Array.isArray(state.runs) ? state.runs : [];
    const includeArchived = residentWorkRunsIncludeArchived.has(resident.id);
    const activeRuns = runs.filter(run =>
        ["queued", "running", "paused", "blocked_uncertain"].includes(run.status)
    );
    const terminalRuns = runs.filter(run =>
        ["completed", "failed", "cancelled", "expired"].includes(run.status)
    );
    const visibleRuns = includeArchived
        ? runs
        : activeRuns.concat(terminalRuns.filter(run => !run.archived_at).slice(0, 2));
    const blockedCount = visibleRuns.filter(run => run.status === "blocked_uncertain").length;
    const panelId = `resident-work-runs-${resident.id.replace(/[^a-zA-Z0-9_-]/g, "-")}`;
    const wrapper = document.createElement("div");
    wrapper.className = "resident-work-runs";

    const toolbar = document.createElement("div");
    toolbar.className = "resident-work-run-toolbar";
    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "resident-work-recovery-toggle";
    const open = residentWorkRunsOpen.has(resident.id);
    toggle.setAttribute("aria-expanded", String(open));
    toggle.setAttribute("aria-controls", panelId);
    toggle.textContent = "Long-running work · " + visibleRuns.length +
        (blockedCount ? " · " + blockedCount + " need review" : "");
    if (blockedCount) toggle.classList.add("resident-work-recovery-attention");
    toggle.addEventListener("click", event => {
        event.stopPropagation();
        const next = !residentWorkRunsOpen.has(resident.id);
        if (next) residentWorkRunsOpen.add(resident.id);
        else residentWorkRunsOpen.delete(resident.id);
        toggle.setAttribute("aria-expanded", String(next));
        panel.hidden = !next;
    });
    toolbar.appendChild(toggle);

    const archivedToggle = document.createElement("button");
    archivedToggle.type = "button";
    archivedToggle.className = "resident-work-recovery-toggle";
    archivedToggle.textContent = includeArchived ? "Hide archived" : "Show archived";
    archivedToggle.setAttribute("aria-pressed", String(includeArchived));
    archivedToggle.title = includeArchived
        ? "Return to active work and the two most recent settled runs."
        : "Include previously cleared runs. Clearing archives history; it does not delete it.";
    archivedToggle.addEventListener("click", async event => {
        event.stopPropagation();
        if (includeArchived) residentWorkRunsIncludeArchived.delete(resident.id);
        else residentWorkRunsIncludeArchived.add(resident.id);
        archivedToggle.disabled = true;
        try {
            await refreshResidentWorkRuns(resident.id);
        } catch (error) {
            window.alert(`Could not refresh work-run history: ${error.message}`);
        } finally {
            renderResidentList();
        }
    });
    toolbar.appendChild(archivedToggle);
    wrapper.appendChild(toolbar);

    const panel = document.createElement("section");
    panel.id = panelId;
    panel.className = "resident-work-runs-panel";
    panel.hidden = !open;
    panel.setAttribute("aria-label", "Long-running work runs");
    panel.addEventListener("click", event => event.stopPropagation());

    if (!visibleRuns.length) {
        const empty = document.createElement("div");
        empty.className = "resident-work-run-meta";
        empty.textContent = includeArchived
            ? "No active or archived work runs were found."
            : "No active work runs or recent settled runs. Use Show archived to inspect cleared history.";
        panel.appendChild(empty);
    }

    for (const run of visibleRuns) {
        const archived = Boolean(run.archived_at);
        const card = document.createElement("article");
        card.className = `resident-work-run ${run.status}${archived ? " archived" : ""}`;
        const heading = document.createElement("strong");
        heading.textContent = run.title || "Long-running work";
        card.appendChild(heading);

        const status = document.createElement("div");
        status.className = "resident-work-run-status";
        status.textContent = archived
            ? `${run.status.replaceAll("_", " ")} · Archived (history retained)`
            : run.status === "blocked_uncertain"
                ? "Blocked · outcome needs reconciliation"
                : run.status.replaceAll("_", " ");
        card.appendChild(status);

        const deadline = parseHouseUiTimestamp(run.deadline_at)
            ? formatHouseUiDateTime(run.deadline_at) : "Unknown";
        const metadata = document.createElement("div");
        metadata.className = "resident-work-run-meta";
        metadata.textContent = "Slices completed: " + (Number(run.completed_slices) || 0) + " · Deadline: " + deadline;
        card.appendChild(metadata);
        if (run.next_action) {
            const next = document.createElement("div");
            next.className = "resident-work-run-meta";
            next.textContent = "Next: " + run.next_action;
            card.appendChild(next);
        }
        if (run.error) {
            const error = document.createElement("div");
            error.className = "resident-work-run-meta";
            error.textContent = run.error;
            card.appendChild(error);
        }
        if (archived) {
            const archivedAt = document.createElement("div");
            archivedAt.className = "resident-work-run-meta";
            archivedAt.textContent = "Archived " + formatHouseUiDateTime(run.archived_at) + " · History retained";
            card.appendChild(archivedAt);
        }

        const actions = document.createElement("div");
        actions.className = "resident-work-run-actions";
        const busy = workRunControlInFlight.has(resident.id);
        const inspection = residentWorkRunInspectionStates.get(residentWorkRunInspectionKey(resident.id, run.id));
        const inspect = document.createElement("button");
        inspect.type = "button";
        inspect.dataset.residentWorkRunAction = "inspect";
        inspect.dataset.residentWorkRunId = run.id;
        inspect.textContent = inspection?.data ? "Hide details" : inspection?.loading ? "Inspecting…" : inspection?.error ? "Retry inspection" : "Inspect";
        inspect.title = "Inspect the durable run record, latest checkpoint, linked work items, interjections, and recovery reviews.";
        inspect.disabled = busy || inspection?.loading === true;
        inspect.addEventListener("click", event => {
            event.stopPropagation();
            if (inspection?.data) {
                residentWorkRunInspectionStates.delete(residentWorkRunInspectionKey(resident.id, run.id));
                renderResidentList();
            } else {
                void inspectResidentWorkRun(resident.id, run);
            }
        });
        actions.appendChild(inspect);

        const addAction = (action, label, title) => {
            const button = document.createElement("button");
            button.type = "button";
            button.dataset.residentWorkRunAction = action;
            button.dataset.residentWorkRunId = run.id;
            button.textContent = label;
            button.title = title;
            button.disabled = busy || archived;
            button.addEventListener("click", event => {
                event.stopPropagation();
                void controlResidentWorkRun(resident.id, run, action);
            });
            actions.appendChild(button);
        };

        if (!archived) {
            if (["queued", "running", "paused"].includes(run.status)) {
                const interject = document.createElement("button");
                interject.type = "button";
                interject.dataset.residentWorkRunAction = "interject";
                interject.dataset.residentWorkRunId = run.id;
                interject.textContent = "Interject";
                interject.title = run.status === "paused"
                    ? "Queue guidance for the next slice after this run is resumed."
                    : "Deliver guidance at the next bounded-slice boundary.";
                interject.disabled = busy;
                interject.addEventListener("click", event => {
                    event.stopPropagation();
                    void interjectResidentWorkRun(resident.id, run);
                });
                actions.appendChild(interject);
            }
            if (["queued", "running"].includes(run.status)) {
                addAction("pause", "Pause", "Finish the current bounded slice, then pause this work run.");
                addAction("cancel", "Cancel", "Cancel this work run and request cancellation of its active slice.");
            } else if (run.status === "paused") {
                addAction("resume", "Resume", "Resume the original work run from its latest durable checkpoint.");
                addAction("cancel", "Cancel", "Cancel this paused work run.");
            } else if (run.status === "blocked_uncertain") {
                const note = document.createElement("div");
                note.className = "resident-work-run-meta";
                note.textContent = run.recovery_requires_owner_attestation === true
                    ? "House cannot safely reconcile this work run from its durable lease/turn records. No automatic retry is allowed; owner review must verify provider state."
                    : "Automatic resume is disabled because a prior operation may have an unresolved provider or tool outcome. Review interrupted work before continuing.";
                actions.appendChild(note);
                if (run.recovery_requires_owner_attestation === true) {
                    const residentState = residentLifecycleStates.get(resident.id) || {};
                    const residentPaused = residentState.owner_paused === true || residentState.system_paused === true;
                    const addRecoveryDecision = (decision, label, title) => {
                        const button = document.createElement("button");
                        button.type = "button";
                        button.dataset.residentWorkRunAction = "recovery";
                        button.dataset.residentWorkRunId = run.id;
                        button.dataset.residentPauseTitle = title;
                        button.textContent = label;
                        button.title = residentPaused ? title : "Pause the resident or wait for a House safety hold before reviewing this structural recovery hold.";
                        button.disabled = busy || !residentPaused;
                        button.addEventListener("click", event => {
                            event.stopPropagation();
                            void reconcileResidentWorkRunRecovery(resident.id, run, decision);
                        });
                        actions.appendChild(button);
                    };
                    addRecoveryDecision("confirmed_provider_idle", "I verified the provider is idle",
                        "Record an explicit owner attestation after independently verifying that the provider is no longer processing this work run.");
                    addRecoveryDecision("unable_to_determine", "Cannot determine yet",
                        "Record that provider state cannot currently be determined; the work run remains blocked.");
                    addRecoveryDecision("deferred", "Defer review",
                        "Record that you are deferring structural recovery review; the work run remains blocked.");
                }
            } else if (["completed", "failed", "cancelled", "expired"].includes(run.status)) {
                addAction("clear", "Clear", "Archive this settled run. Its history remains available under Show archived.");
            }
        }
        if (actions.childElementCount) card.appendChild(actions);
        appendWorkRunInspection(card, resident.id, run);
        panel.appendChild(card);
    }
    wrapper.appendChild(panel);
    residentItem.appendChild(wrapper);
}

async function inspectResidentWorkRun(residentId, run) {
    const key = residentWorkRunInspectionKey(residentId, run.id);
    residentWorkRunInspectionStates.set(key, { loading: true });
    renderResidentList();
    try {
        const response = await apiFetch(
            `${API_BASE_URL}/residents/${encodeURIComponent(residentId)}/work-runs/${encodeURIComponent(run.id)}`,
            { cache: "no-store" },
        );
        const result = await response.json();
        if (!response.ok || !result.success) throw new Error(result.error || "Work-run inspection failed");
        residentWorkRunInspectionStates.set(key, { data: result.data });
    } catch (error) {
        residentWorkRunInspectionStates.set(key, { error: error.message || String(error) });
    } finally {
        renderResidentList();
    }
}

async function controlResidentWorkRun(residentId, run, action) {
    if (workRunControlInFlight.has(residentId)) return;
    if (action === "cancel" &&
        !window.confirm("Cancel this long-running work run? Any unresolved provider or tool outcome will remain blocked for review.")) return;
    if (action === "clear" &&
        !window.confirm("Clear this settled work run from the normal list? House archives it and retains its history; it is not deleted.")) return;
    workRunControlInFlight.add(residentId);
    renderResidentList();
    try {
        const response = await apiFetch(
            `${API_BASE_URL}/residents/${encodeURIComponent(residentId)}/work-runs/${encodeURIComponent(run.id)}`,
            {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ action }),
            },
        );
        const result = await response.json();
        if (!response.ok || !result.success) throw new Error(result.error || "Could not " + action + " work run");
        await Promise.all([
            refreshResidentWorkRuns(residentId),
            refreshResidentLifecycles(),
        ]);
    } catch (error) {
        window.alert("Could not " + action + " long-running work: " + error.message);
    } finally {
        workRunControlInFlight.delete(residentId);
        renderResidentList();
    }
}

async function interjectResidentWorkRun(residentId, run) {
    const content = window.prompt("Send guidance to incorporate at the next safe work-run boundary (up to 2000 characters):", "");
    if (content === null || !content.trim()) return;
    try {
        const response = await apiFetch(
            `${API_BASE_URL}/residents/${encodeURIComponent(residentId)}/work-runs/${encodeURIComponent(run.id)}/interjections`,
            {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ content: content.trim() }),
            },
        );
        const result = await response.json();
        if (!response.ok || !result.success) throw new Error(result.error || "Could not queue work-run guidance");
        await refreshResidentWorkRuns(residentId);
        renderResidentList();
        window.alert("Guidance queued for the next bounded-slice boundary.");
    } catch (error) {
        window.alert(`Could not queue work-run guidance: ${error.message}`);
    }
}

async function reconcileResidentWorkRunRecovery(residentId, run, decision) {
    if (workRunControlInFlight.has(residentId)) return;
    if (decision === "confirmed_provider_idle" &&
        !window.confirm("Have you independently verified that no provider operation from this work run is still processing? House has placed this run on hold because its durable recovery records are ambiguous. It cannot verify provider state automatically.")) return;
    const evidenceNote = window.prompt(
        decision === "confirmed_provider_idle"
            ? "Record how you verified the provider is idle (up to 4000 characters):"
            : decision === "unable_to_determine"
                ? "Record why provider state cannot currently be determined:"
                : "Record why you are deferring this work-run recovery review:",
    );
    if (typeof evidenceNote !== "string" || !evidenceNote.trim()) return;
    workRunControlInFlight.add(residentId);
    renderResidentList();
    try {
        const response = await apiFetch(
            `${API_BASE_URL}/residents/${encodeURIComponent(residentId)}/work-runs/${encodeURIComponent(run.id)}/recovery`,
            {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    decision,
                    ...(decision === "confirmed_provider_idle" ? { confirmation: "I_VERIFIED_PROVIDER_IDLE" } : {}),
                    evidence_note: evidenceNote.trim(),
                }),
            },
        );
        const result = await response.json();
        if (!response.ok || !result.success) {
            throw new Error(result.error || "Work-run recovery review failed. Resolve any listed provider or capability outcomes in Interrupted work first.");
        }
        await Promise.all([
            refreshResidentWorkRuns(residentId),
            refreshResidentLifecycles(),
            refreshResidentWorkRecovery(residentId),
        ]);
        window.alert(decision === "confirmed_provider_idle"
            ? "Owner review recorded. The work run is paused. Check the resident's current owner-pause and House safety-hold state before resuming."
            : "Owner review recorded. The structural safety hold remains in place.");
    } catch (error) {
        window.alert(`Could not review structural work-run recovery: ${error.message}`);
    } finally {
        workRunControlInFlight.delete(residentId);
        renderResidentList();
    }
}

function classifyResidentRecoveryRecord(record) {
    const calls = record.tool_calls || [];
    if (record.provider_outcome_uncertain === true || record.provider_recovery ||
        record.turn?.outcome_uncertain === true ||
        record.turn?.status === "uncertain" ||
        calls.some(call => ["failed", "uncertain", "executing"].includes(call.status) &&
            call.owner_review_required && !call.owner_review_resolved)) {
        return { key: "uncertain", label: "Outcome uncertain", needs_attention: true };
    }
    if (record.resident_provider_outcome_hold === true && record.provider_outcome_uncertain !== true) {
        return { key: "review", label: "Waiting on other provider reviews", needs_attention: false };
    }
    if (record.resident_capability_outcome_hold === true) {
        return { key: "review", label: "Waiting on other capability reviews", needs_attention: false };
    }
    if (record.blockers?.length ||
        calls.some(call => call.owner_review_required && !call.owner_review_resolved)) {
        return { key: "review", label: "Review needed", needs_attention: true };
    }
    return { key: "preserved", label: "Checkpoint preserved", needs_attention: false };
}

function appendResidentWorkRecoveryControls(residentItem, resident) {
    const recovery = residentWorkRecoveryStates.get(resident.id);
    const allRecords = recovery?.items || [];
    const records = allRecords.filter(record => record.defer_display_until_owner_work_settles !== true);
    const providerOutcomes = recovery?.provider_outcomes || [];
    const capabilityOutcomes = recovery?.capability_outcomes || [];
    const standaloneProviderOutcomes = getStandaloneProviderOutcomes(allRecords, providerOutcomes);
    const standaloneCapabilityOutcomes = getStandaloneCapabilityOutcomes(allRecords, capabilityOutcomes);
    const itemCount = records.length + standaloneProviderOutcomes.length + standaloneCapabilityOutcomes.length;
    if (!itemCount) {
        residentWorkRecoveryOpen.delete(resident.id);
        return;
    }

    const attentionCount = records.filter(record =>
        classifyResidentRecoveryRecord(record).needs_attention === true
    ).length + standaloneProviderOutcomes.length + standaloneCapabilityOutcomes.length;
    const panelId = `resident-work-recovery-${resident.id.replace(/[^a-zA-Z0-9_-]/g, "-")}`;
    const wrapper = document.createElement("div");
    wrapper.className = "resident-work-recovery";

    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "resident-work-recovery-toggle";
    toggle.setAttribute("aria-expanded", String(residentWorkRecoveryOpen.has(resident.id)));
    toggle.setAttribute("aria-controls", panelId);
    toggle.setAttribute("aria-label",
        `Recovery: ${itemCount} item${itemCount === 1 ? "" : "s"}` +
        (attentionCount ? `; ${attentionCount} need attention` : ""));
    toggle.title = attentionCount
        ? `${itemCount} recovery item(s); ${attentionCount} need attention`
        : `${itemCount} preserved recovery item(s)`;
    const icon = document.createElement("span");
    icon.setAttribute("aria-hidden", "true");
    icon.textContent = "▤";
    const count = document.createElement("span");
    count.className = "resident-work-recovery-count";
    count.textContent = String(itemCount);
    toggle.append(icon, count);
    if (attentionCount) {
        const attention = document.createElement("span");
        attention.className = "resident-work-recovery-attention";
        attention.textContent = `${attentionCount} need attention`;
        toggle.appendChild(attention);
    }
    toggle.addEventListener("click", event => {
        event.stopPropagation();
        const open = !residentWorkRecoveryOpen.has(resident.id);
        if (open) residentWorkRecoveryOpen.add(resident.id);
        else residentWorkRecoveryOpen.delete(resident.id);
        const expanded = String(open);
        toggle.setAttribute("aria-expanded", expanded);
        panel.hidden = !open;
    });
    wrapper.appendChild(toggle);

    const panel = document.createElement("section");
    panel.id = panelId;
    panel.className = "resident-work-recovery-panel";
    panel.hidden = !residentWorkRecoveryOpen.has(resident.id);
    panel.setAttribute("aria-label", "Interrupted work details");
    panel.addEventListener("click", event => event.stopPropagation());
    appendLegacyProviderBatchReview(panel, resident.id, providerOutcomes);

    const waitingCheckpoints = records.filter(record =>
        record.resident_capability_outcome_hold === true
    );
    if (waitingCheckpoints.length) {
        const remaining = Math.max(...waitingCheckpoints.map(record =>
            Number(record.resident_capability_outcomes_remaining) || 0
        ));
        const notice = document.createElement("div");
        notice.className = "resident-work-recovery-meta";
        notice.textContent = `${waitingCheckpoints.length} checkpoint${waitingCheckpoints.length === 1 ? " is" : "s are"} also blocked by ${remaining} other capability outcome${remaining === 1 ? "" : "s"}. Review the operation cards above; any unresolved call shown inside a checkpoint still needs its own review.`;
        panel.appendChild(notice);
    }
    appendCapabilityRecoveryGroups(panel, resident.id, standaloneCapabilityOutcomes);

    if (records.length) {
        const checkpointHeading = document.createElement("strong");
        checkpointHeading.textContent = `Interrupted checkpoints · ${records.length}`;
        panel.appendChild(checkpointHeading);
    }
    for (const record of records) {
        const classification = classifyResidentRecoveryRecord(record);
        const card = document.createElement("article");
        card.className = `resident-work-recovery-record ${classification.key}`;
        const heading = document.createElement("strong");
        heading.textContent = record.checkpoint?.intent || "Interrupted work checkpoint";
        card.appendChild(heading);
        const identity = document.createElement("div");
        identity.className = "resident-work-recovery-meta";
        identity.textContent = `Checkpoint ${record.checkpoint?.id || "unknown"} · work item ${record.work_item?.id || "unknown"}`;
        card.appendChild(identity);

        const state = document.createElement("div");
        state.className = "resident-work-recovery-state";
        state.textContent = classification.label;
        card.appendChild(state);
        if (record.resident_provider_outcome_hold === true && record.provider_outcome_uncertain !== true) {
            const waiting = document.createElement("div");
            waiting.className = "resident-work-recovery-meta";
            const remaining = Number(record.resident_provider_outcomes_remaining) || 0;
            waiting.textContent = record.turn?.owner_confirmed_provider_idle === true
                ? `This checkpoint's provider outcome is confirmed idle. ${remaining} other provider outcome${remaining === 1 ? ' remains' : 's remain'} before any checkpoint can continue.`
                : `This checkpoint is waiting on ${remaining} other unresolved provider outcome${remaining === 1 ? '' : 's'} before any checkpoint can continue.`;
            card.appendChild(waiting);
        }
        if (record.checkpoint?.next_action) {
            const next = document.createElement("div");
            next.className = "resident-work-recovery-meta";
            next.textContent = `Next: ${record.checkpoint.next_action}`;
            card.appendChild(next);
        }
        const checkpointEvidence = {
            completed_steps: record.checkpoint?.completed_steps || [],
            findings: record.checkpoint?.findings || [],
            unresolved_questions: record.checkpoint?.unresolved_questions || [],
        };
        if (checkpointEvidence.completed_steps.length || checkpointEvidence.findings.length ||
            checkpointEvidence.unresolved_questions.length) {
            const details = document.createElement("details");
            const summary = document.createElement("summary");
            summary.textContent = "Checkpoint findings and remaining questions";
            const pre = document.createElement("pre");
            pre.style.cssText = "white-space:pre-wrap;overflow-wrap:anywhere;max-height:220px;overflow:auto";
            pre.textContent = JSON.stringify(checkpointEvidence,null,2);
            details.append(summary,pre);card.appendChild(details);
        }
        if (record.turn) {
            const turn = document.createElement("div");
            turn.className = "resident-work-recovery-meta";
            turn.textContent = record.turn.owner_confirmed_provider_idle === true
                ? `Original turn: ${record.turn.status} · Provider idle confirmed by owner`
                : `Original turn: ${record.turn.status}${record.turn.error ? ` · ${record.turn.error}` : ""}`;
            card.appendChild(turn);
        }
        if (record.provider_recovery) appendProviderRecoveryCard(card, resident.id, record.provider_recovery);
        for (const call of record.tool_calls || []) {
            const callRow = document.createElement("div");
            callRow.className = "resident-work-recovery-call";
            const callLabel = document.createElement("div");
            callLabel.textContent = `${call.capability} · ${call.status}${call.effect_class === "house_mutation" ? " · House mutation" : ""}`;
            callRow.appendChild(callLabel);
            const evidenceDetails = document.createElement("details");
            const evidenceSummary = document.createElement("summary");
            evidenceSummary.textContent = "Arguments and recorded result";
            const evidencePre = document.createElement("pre");
            evidencePre.style.cssText = "white-space:pre-wrap;overflow-wrap:anywhere;max-height:180px;overflow:auto";
            evidencePre.textContent = JSON.stringify({arguments:call.arguments??{},result:call.result??null,error:call.error??null},null,2);
            evidenceDetails.append(evidenceSummary,evidencePre);
            callRow.appendChild(evidenceDetails);
            if (call.latest_owner_review) {
                const prior = document.createElement("div");
                prior.className = "resident-work-recovery-meta";
                prior.textContent = `Latest owner review: ${call.latest_owner_review.decision} — ${call.latest_owner_review.evidence_note}`;
                callRow.appendChild(prior);
            }
            if (call.owner_review_required && !call.owner_review_resolved &&
                ["failed", "uncertain", "executing"].includes(call.status)) {
                const reviewButtons = document.createElement("div");
                reviewButtons.className = "resident-work-recovery-actions";
                for (const [decision, label] of [
                    ["confirmed_applied", "Confirmed applied"],
                    ["confirmed_not_applied", "Confirmed not applied"],
                    ["unable_to_determine", "Can't determine"],
                    ["deferred", "Defer review"],
                ]) {
                    const button = document.createElement("button");
                    button.type = "button";
                    button.textContent = label;
                    button.disabled = !record.can_review_tool_calls || recoveryActionInFlight.has(resident.id);
                    button.title = "Owner reconciliation is available only after the originating turn and work lease have settled.";
                    button.addEventListener("click", event => {
                        event.stopPropagation();
                        void reviewResidentRecoveryToolCall(resident.id, record, call, decision);
                    });
                    reviewButtons.appendChild(button);
                }
                callRow.appendChild(reviewButtons);
            }
            card.appendChild(callRow);
        }
        const visibleBlockers = (record.blockers || []).filter(blocker =>
            !(record.resident_capability_outcome_hold === true &&
                /other capability outcome.*need owner review before any checkpoint can continue/i.test(blocker))
        );
        if (visibleBlockers.length) {
            const blockers = document.createElement("div");
            blockers.className = "resident-work-recovery-blockers";
            blockers.textContent = visibleBlockers.join(" ");
            card.appendChild(blockers);
        }

        const actions = document.createElement("div");
        actions.className = "resident-work-recovery-actions";
        const resume = document.createElement("button");
        resume.type = "button";
        resume.textContent = "Continue this checkpoint once";
        resume.disabled = !record.safe_to_continue || recoveryActionInFlight.has(resident.id);
        resume.title = "Creates one new bounded continuation and runs only that item. The resident stays owner-paused; unrelated work remains queued.";
        resume.addEventListener("click", event => {
            event.stopPropagation();
            void continueResidentWorkFromCheckpoint(resident.id, record);
        });
        actions.appendChild(resume);
        const archive = document.createElement("button");
        archive.type = "button";
        archive.textContent = "Close as reviewed";
        archive.disabled = record.safe_to_archive !== true || recoveryActionInFlight.has(resident.id);
        archive.title = record.safe_to_archive === true
            ? "Close this reviewed checkpoint without another inference cycle. Its audit history is preserved."
            : (record.archive_blockers || []).join(" ") || "Checkpoint closure is not currently available.";
        archive.addEventListener("click", event => {
            event.stopPropagation();
            void archiveResidentWorkCheckpoint(resident.id, record);
        });
        actions.appendChild(archive);
        const archiveOnlyBlockers = (record.archive_blockers || []).filter(blocker =>
            !(record.blockers || []).includes(blocker)
        );
        if (record.safe_to_archive !== true && archiveOnlyBlockers.length) {
            const archiveNotice = document.createElement("div");
            archiveNotice.className = "resident-work-recovery-meta";
            archiveNotice.textContent = `Cannot close as reviewed yet: ${archiveOnlyBlockers.join(" ")}`;
            card.appendChild(archiveNotice);
        }
        card.appendChild(actions);
        panel.appendChild(card);
    }

    for (const providerRecovery of standaloneProviderOutcomes) {
        appendProviderRecoveryCard(panel, resident.id, providerRecovery);
    }
    wrapper.appendChild(panel);
    residentItem.appendChild(wrapper);
}

function appendLegacyProviderBatchReview(container, residentId, providerOutcomes) {
    const eligible = (providerOutcomes || []).filter(record =>
        record.legacy_untracked_dispatch === true &&
        (record.attempts || []).length === 0 &&
        record.can_reconcile === true
    );
    if (!eligible.length) return;
    const card = document.createElement("section");
    card.className = "resident-work-recovery-record review";
    const heading = document.createElement("strong");
    heading.textContent = `Legacy provider reviews · ${eligible.length} remaining`;
    const explanation = document.createElement("div");
    explanation.className = "resident-work-recovery-meta";
    explanation.textContent = "These interrupted turns predate House’s per-request provider journal. You can record one owner confirmation for this group. This does not include newer journaled requests.";
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = `Confirm provider idle for all ${eligible.length} legacy turn${eligible.length === 1 ? "" : "s"}`;
    button.disabled = recoveryActionInFlight.has(residentId);
    button.addEventListener("click", event => {
        event.stopPropagation();
        void reconcileResidentLegacyProviderOutcomes(residentId, eligible);
    });
    card.append(heading, explanation, button);
    container.appendChild(card);
}

async function reconcileResidentLegacyProviderOutcomes(residentId, eligible) {
    if (recoveryActionInFlight.has(residentId) || !Array.isArray(eligible) || !eligible.length) return;
    const count = eligible.length;
    if (!window.confirm(
        `This will record your provider-idle confirmation for all ${count} remaining legacy interrupted turns. These turns have no per-request provider journal; newer journaled requests are excluded. Have you verified that the provider is idle now?`
    )) return;
    const note = window.prompt(
        "Record how you verified that the provider is idle:",
        "Verified that Ollama has no active inference requests.",
    );
    if (typeof note !== "string" || !note.trim()) return;
    recoveryActionInFlight.add(residentId);
    renderResidentList();
    try {
        const response = await apiFetch(
            `${API_BASE_URL}/residents/${encodeURIComponent(residentId)}/runtime-recovery/reconcile-legacy`,
            {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    turn_ids: eligible.map(record => record.turn_id),
                    confirmation: "I_VERIFIED_PROVIDER_IDLE",
                    evidence_note: note.trim(),
                }),
            },
        );
        const result = await response.json();
        if (!response.ok || !result.success) throw new Error(result.error || "Legacy provider recovery failed");
        await refreshResidentWorkRecovery(residentId);
        if (typeof refreshResidentWorkRuns === "function") await refreshResidentWorkRuns(residentId).catch(() => {});
        const remaining = Number(result.data?.provider_outcomes_remaining || 0) +
            Number(result.data?.capability_outcomes_remaining || 0);
        window.alert(
            `Recorded provider-idle confirmation for ${Number(result.data?.resolved_count) || count} legacy turns. ${remaining ? `${remaining} other unresolved outcome(s) still block continuation.` : "The provider safety hold is clear. The resident remains owner-paused."}`
        );
    } catch (error) {
        window.alert(`Could not reconcile legacy provider outcomes: ${error.message}`);
    } finally {
        recoveryActionInFlight.delete(residentId);
        renderResidentList();
    }
}

function appendProviderRecoveryCard(container,residentId,recovery) {
    const card=document.createElement("section");
    card.className="resident-work-recovery-record uncertain";
    const title=document.createElement("strong");
    title.textContent="Provider operation · owner review required";
    card.appendChild(title);
    const turnId=document.createElement("div");
    turnId.className="resident-work-recovery-meta";
    turnId.textContent=`House turn ${String(recovery.turn_id || "unknown").slice(0,8)}`;
    card.appendChild(turnId);
    const explanation=document.createElement("div");
    explanation.className="resident-work-recovery-meta";
    explanation.textContent="House stopped consuming the stream, but cannot ask Ollama to prove that backend generation ended.";
    card.appendChild(explanation);
    for(const attempt of recovery.attempts||[]){
        const detail=document.createElement("div");
        detail.className="resident-work-recovery-meta";
        detail.textContent=`${attempt.provider_id}/${attempt.model_id} · ${attempt.status} · request ${attempt.request_id}`;
        card.appendChild(detail);
        if(attempt.latest_owner_review?.evidence_note){
            const prior=document.createElement("div");
            prior.className="resident-work-recovery-meta";
            prior.textContent=`Previous review: ${attempt.latest_owner_review.decision} — ${attempt.latest_owner_review.evidence_note}`;
            card.appendChild(prior);
        }
    }
    if(recovery.legacy_untracked_dispatch){
        const legacy=document.createElement("div");
        legacy.className="resident-work-recovery-meta";
        legacy.textContent="Legacy turn has no per-request dispatch record; House is treating it as uncertain rather than guessing.";
        card.appendChild(legacy);
    }
    const hint=document.createElement("div");
    hint.className="resident-work-recovery-meta";
    hint.textContent=recovery.can_reconcile
        ?"Only confirm after independently checking that the provider is no longer processing this request."
        :"A paused resident and settled House execution are required before reconciliation.";
    card.appendChild(hint);
    const actions=document.createElement("div");
    actions.className="resident-work-recovery-actions";
    const add=(decision,label)=>{
        const button=document.createElement("button");
        button.type="button";button.textContent=label;
        button.disabled=!recovery.can_reconcile||recoveryActionInFlight.has(residentId);
        button.addEventListener("click",event=>{
            event.stopPropagation();
            void reconcileResidentProviderOutcome(residentId,recovery,decision);
        });
        actions.appendChild(button);
    };
    add("confirmed_provider_idle","I verified the provider is idle");
    add("unable_to_determine","Cannot determine yet");
    add("deferred","Defer review");
    card.appendChild(actions);
    container.appendChild(card);
}

async function reconcileResidentProviderOutcome(residentId,recovery,decision) {
    if(recoveryActionInFlight.has(residentId))return;
    if(decision==="confirmed_provider_idle"&&
        !window.confirm("Have you independently verified that the provider is no longer processing this interrupted request? House cannot verify this automatically."))return;
    const note=window.prompt(decision==="confirmed_provider_idle"
        ?"Record how you verified the provider is idle:"
        :"Record why the provider remains unresolved or why you are deferring review:");
    if(typeof note!=="string"||!note.trim())return;
    recoveryActionInFlight.add(residentId);renderResidentList();
    try{
        const response=await apiFetch(`${API_BASE_URL}/residents/${encodeURIComponent(residentId)}/runtime-recovery/reconcile`,{
            method:"POST",headers:{"Content-Type":"application/json"},
            body:JSON.stringify({
                turn_id:recovery.turn_id,decision,
                ...(decision==="confirmed_provider_idle"?{confirmation:"I_VERIFIED_PROVIDER_IDLE"}:{}),
                evidence_note:note.trim(),
            }),
        });
        const result=await response.json();
        if(!response.ok||!result.success)throw new Error(result.error||"Provider recovery review failed");
        await Promise.all([refreshResidentWorkRecovery(residentId),refreshResidentWorkRuns(residentId)]);
        const remaining=Number(result.data?.provider_outcomes_remaining||0)+Number(result.data?.capability_outcomes_remaining||0);
        window.alert(decision==="confirmed_provider_idle"
            ?(remaining?"Provider idle was recorded. Other unresolved outcomes still block new work.":"Provider idle was recorded. The resident remains owner-paused.")
            :"Your review was recorded. The provider safety hold remains in place.");
    }catch(error){window.alert(`Could not reconcile provider outcome: ${error.message}`);}
    finally{recoveryActionInFlight.delete(residentId);renderResidentList();}
}

function appendCapabilityRecoveryGroups(container, residentId, outcomes) {
    if (!Array.isArray(outcomes) || outcomes.length === 0) return;
    const section = document.createElement("section");
    section.className = "resident-work-recovery-record review";
    const heading = document.createElement("strong");
    heading.textContent = `Other operations needing review · ${outcomes.length}`;
    section.appendChild(heading);
    const explanation = document.createElement("div");
    explanation.className = "resident-work-recovery-meta";
    explanation.textContent = "These operations are not already shown inside the interrupted checkpoints. Only possible House changes without a confirmed outcome appear here; read-only calls and approvals that never ran are excluded.";
    section.appendChild(explanation);

    const groups = new Map();
    for (const outcome of outcomes) {
        const key = outcome.turn_id || "unknown";
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(outcome);
    }
    for (const [turnId, items] of groups) {
        const group = document.createElement("div");
        group.className = "resident-work-recovery-group";
        const title = document.createElement("strong");
        title.textContent = `Turn ${String(turnId).slice(0, 8)} · ${items.length} operation${items.length === 1 ? "" : "s"}`;
        group.appendChild(title);
        for (const outcome of items) appendCapabilityRecoveryCard(group, residentId, outcome);
        section.appendChild(group);
    }
    container.appendChild(section);
}

function appendCapabilityRecoveryCard(container, residentId, outcome) {
    const card = document.createElement("article");
    card.className = "resident-work-recovery-call";
    const call = outcome.call || {};
    const title = document.createElement("strong");
    title.textContent = call.capability || "Unknown House operation";
    card.appendChild(title);
    const detail = document.createElement("div");
    detail.className = "resident-work-recovery-meta";
    detail.textContent = `${call.status || "unknown"} · ${call.effect_class === "house_mutation" ? "May have changed House data" : "Effect type needs inspection"}`;
    card.appendChild(detail);
    const explanation = document.createElement("div");
    explanation.className = "resident-work-recovery-meta";
    explanation.textContent = call.status === "failed"
        ? "House reported a failure, but a partial change cannot be ruled out. Check the relevant House data before deciding."
        : "This operation started without a confirmed final result. Check the relevant House data before deciding whether it took effect.";
    card.appendChild(explanation);
    const evidence = document.createElement("details");
    const summary = document.createElement("summary");
    summary.textContent = "Operation details";
    const pre = document.createElement("pre");
    pre.style.cssText = "white-space:pre-wrap;overflow-wrap:anywhere;max-height:180px;overflow:auto";
    pre.textContent = JSON.stringify({
        arguments: call.arguments ?? {},
        result: call.result ?? null,
        error: call.error ?? null,
        latest_owner_review: call.latest_owner_review ?? null,
    }, null, 2);
    evidence.append(summary, pre);
    card.appendChild(evidence);
    const actions = document.createElement("div");
    actions.className = "resident-work-recovery-actions";
    for (const [decision, label] of [
        ["confirmed_applied", "Confirmed applied"],
        ["confirmed_not_applied", "Confirmed not applied"],
        ["unable_to_determine", "Can't determine"],
        ["deferred", "Defer review"],
    ]) {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = label;
        button.disabled = !outcome.can_review_tool_calls || recoveryActionInFlight.has(residentId);
        button.addEventListener("click", event => {
            event.stopPropagation();
            const record = {
                turn: { id: outcome.turn_id, conversation_id: outcome.conversation_id },
                can_review_tool_calls: outcome.can_review_tool_calls,
            };
            void reviewResidentRecoveryToolCall(residentId, record, call, decision);
        });
        actions.appendChild(button);
    }
    card.appendChild(actions);
    container.appendChild(card);
}

async function reviewResidentRecoveryToolCall(residentId, record, call, decision) {
    if (recoveryActionInFlight.has(residentId)) return;
    const evidenceNote = window.prompt(
        `Record the evidence supporting “${decision}” for ${call.capability}. This is an audit note, not permission to replay the call.`,
    );
    if (typeof evidenceNote !== "string" || !evidenceNote.trim()) return;
    recoveryActionInFlight.add(residentId);
    try {
        const url = `${API_BASE_URL}/conversations/${encodeURIComponent(record.turn.conversation_id)}/turns/${encodeURIComponent(record.turn.id)}/tool-calls/${encodeURIComponent(call.call_id)}/reviews`;
        const response = await apiFetch(url, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ decision, evidence_note: evidenceNote.trim() }),
        });
        const result = await response.json();
        if (!response.ok || !result.success) throw new Error(result.error || "Owner review could not be saved");
        await refreshResidentWorkRecovery(residentId);
    } catch (error) {
        window.alert(`Could not save owner review: ${error.message}`);
    } finally {
        recoveryActionInFlight.delete(residentId);
        renderResidentList();
    }
}

async function continueResidentWorkFromCheckpoint(residentId, record) {
    if (recoveryActionInFlight.has(residentId)) return;
    const ownerNote = window.prompt(
        "Explain why this interrupted checkpoint is safe to continue. The original turn will not be replayed.",
    );
    if (typeof ownerNote !== "string" || !ownerNote.trim()) return;
    recoveryActionInFlight.add(residentId);
    renderResidentList();
    try {
        const url = `${API_BASE_URL}/residents/${encodeURIComponent(residentId)}/checkpoints/${encodeURIComponent(record.checkpoint.id)}/continue`;
        const response = await apiFetch(url, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ owner_note: ownerNote.trim() }),
        });
        const result = await response.json();
        if (!response.ok || !result.success) {
            const blockers = result.data?.blockers?.join(" ") || result.error;
            throw new Error(blockers || "Checkpoint continuation failed");
        }
        await refreshResidentWorkRecovery(residentId);
        window.alert(result.data?.run_once_authorized
            ? "One bounded continuation is authorized. The resident remains owner-paused; unrelated autonomy and queued work will not run."
            : "The checkpoint was already continued. No additional work was queued.");
    } catch (error) {
        window.alert(`Could not continue from checkpoint: ${error.message}`);
    } finally {
        recoveryActionInFlight.delete(residentId);
        renderResidentList();
    }
}

async function archiveResidentWorkCheckpoint(residentId, record) {
    if (recoveryActionInFlight.has(residentId) || !record?.checkpoint?.id) return;
    const ownerNote = window.prompt(
        "Explain why this checkpoint can be closed without another attempt. The record and its history will be preserved.",
    );
    if (typeof ownerNote !== "string" || !ownerNote.trim()) return;
    recoveryActionInFlight.add(residentId);
    renderResidentList();
    try {
        const url = `${API_BASE_URL}/residents/${encodeURIComponent(residentId)}/checkpoints/${encodeURIComponent(record.checkpoint.id)}/archive`;
        const response = await apiFetch(url, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ owner_note: ownerNote.trim() }),
        });
        const result = await response.json();
        if (!response.ok || !result.success) {
            const blockers = result.data?.blockers?.join(" ") || result.error;
            throw new Error(blockers || "Checkpoint closure failed");
        }
        await refreshResidentWorkRecovery(residentId);
        window.alert(`Closed ${result.data?.archived_count || 1} checkpoint record(s). The audit history is preserved and no inference was started.`);
    } catch (error) {
        window.alert(`Could not close checkpoint: ${error.message}`);
    } finally {
        recoveryActionInFlight.delete(residentId);
        renderResidentList();
    }
}

async function controlResidentLifecycle(residentId, action) {
    if (lifecycleControlInFlight.has(residentId)) return;
    if (action === "stop" && !window.confirm("Stop the resident's current autonomous work? The resident will remain owner-paused. Any interrupted work may require review before retry.")) return;
    lifecycleControlInFlight.add(residentId);
    renderResidentList();
    try {
        const response = await apiFetch(`${API_BASE_URL}/residents/${encodeURIComponent(residentId)}/lifecycle`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action }),
        });
        const result = await response.json();
        if (!response.ok || !result.success) throw new Error(result.error || "Lifecycle control failed");
        const refresh = await apiFetch(`${API_BASE_URL}/residents/${encodeURIComponent(residentId)}/lifecycle`, { cache: "no-store" });
        const refreshed = await refresh.json();
        if (!refresh.ok || !refreshed.success) throw new Error(refreshed.error || "Could not refresh lifecycle state");
        residentLifecycleStates.set(residentId, refreshed.data);
        await refreshResidentWorkRecovery(residentId).catch(error =>
            console.warn("Resident work recovery refresh failed:", error.message));
    } catch (error) {
        window.alert(`Could not ${action} resident: ${error.message}`);
    } finally {
        lifecycleControlInFlight.delete(residentId);
        renderResidentList();
    }
}

/**
 * Select a resident and load their conversations
 */
function applyResidentPalette(palette) {
    const root = document.documentElement;
    const fields = {
        "--house-bg": "background", "--house-surface": "surface",
        "--house-text": "text", "--house-muted": "muted",
        "--house-primary": "primary", "--house-accent": "accent",
        "--house-user-message": "user_message", "--house-assistant-message": "assistant_message",
        "--house-border": "border", "--house-link": "link",
    };
    for (const [variable, field] of Object.entries(fields)) {
        const value = palette && palette[field];
        if (typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value)) {
            if (root.style.getPropertyValue(variable).trim().toLowerCase() !== value.toLowerCase()) {
                root.style.setProperty(variable, value);
            }
        } else if (root.style.getPropertyValue(variable)) {
            root.style.removeProperty(variable);
        }
    }
}

async function loadResidentVisualIdentity(residentId, revision = residentSelectionRevision) {
    if (!residentId) return;
    // This function also runs during periodic conversation synchronization.
    // Keep the currently applied palette visible while the identity request is
    // in flight; clearing it here causes a brief default-theme flash every sync.
    try {
        const response = await apiFetch(`${API_BASE_URL}/residents/${encodeURIComponent(residentId)}/visual-identity`, { cache: "no-store" });
        if (!response.ok) throw new Error(`Visual identity request failed: ${response.status}`);
        const result = await response.json();
        if (revision !== residentSelectionRevision || residentId !== selectedResidentId || !result.success) return;
        const identity = result.data || {};
        applyResidentPalette(identity.active_palette);
        const pending = (identity.proposals || []).filter(item => item.status === "pending");
        const pendingIds = new Set(pending.map(item => item.id));
        for (const old of chatContainer.querySelectorAll(".palette-review-card")) {
            if (!pendingIds.has(old.dataset.proposalId)) old.remove();
        }
        const renderedIds = new Set(Array.from(chatContainer.querySelectorAll(".palette-review-card"))
            .map(card => card.dataset.proposalId));
        for (const proposal of pending) {
            if (!renderedIds.has(proposal.id)) renderPaletteReviewCard(proposal, residentId, revision);
        }
        renderPaletteLibrary(identity.palette_library || [], residentId, revision);
    } catch (error) {
        console.warn("Resident visual identity unavailable:", error.message);
    }
}

function renderPaletteReviewCard(proposal, residentId, revision) {
    const palette = proposal.palette || {};
    const card = document.createElement("section");
    card.className = "message system palette-review-card";
    card.dataset.proposalId = proposal.id;
    const title = document.createElement("strong");
    title.textContent = `Resident palette proposal: ${palette.name || "Untitled"}`;
    const rationale = document.createElement("p");
    rationale.textContent = palette.rationale || "";
    const swatches = document.createElement("div");
    swatches.className = "palette-swatches";
    for (const field of ["primary", "accent", "background", "surface", "text", "muted", "user_message", "assistant_message", "border", "link"]) {
        const color = palette[field];
        if (typeof color !== "string" || !/^#[0-9a-f]{6}$/i.test(color)) continue;
        const swatch = document.createElement("span");
        swatch.className = "palette-swatch";
        swatch.style.backgroundColor = color;
        swatch.title = `${field}: ${color}`;
        swatches.appendChild(swatch);
    }
    const actions = document.createElement("div");
    actions.className = "contextual-approval-actions";
    const status = document.createElement("p");
    status.className = "approval-decision-status";
    const decide = async (decision, activate = true) => {
        for (const button of actions.querySelectorAll("button")) button.disabled = true;
        status.textContent = decision === "approved"
            ? (activate ? "Approving and applying…" : "Saving to palette library…")
            : "Declining proposal…";
        try {
            const response = await apiFetch(`${API_BASE_URL}/residents/${encodeURIComponent(residentId)}/visual-identity/proposals/${encodeURIComponent(proposal.id)}/decision`, {
                method: "POST", headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ decision, ...(decision === "approved" ? { activate } : {}) }),
            });
            const result = await response.json();
            if (!response.ok || !result.success) throw new Error(result.error || `Request failed: ${response.status}`);
            status.textContent = decision === "approved"
                ? (activate ? "Palette approved, saved, and applied." : "Palette saved to library; active theme unchanged.")
                : "Palette declined.";
            if (decision === "approved" && revision === residentSelectionRevision) {
                await loadResidentVisualIdentity(residentId, revision);
                if (activate) applyResidentPalette(result.data.active_palette);
            }
            window.setTimeout(() => card.remove(), 1800);
        } catch (error) {
            status.textContent = `Could not record decision: ${error.message}`;
            for (const button of actions.querySelectorAll("button")) button.disabled = false;
        }
    };
    for (const [label, decision, activate] of [
        ["Approve and apply", "approved", true],
        ["Save to library only", "approved", false],
        ["Decline", "rejected", true],
    ]) {
        const button = document.createElement("button");
        button.className = "btn btn-primary";
        button.type = "button";
        button.textContent = label;
        button.addEventListener("click", () => decide(decision, activate));
        actions.appendChild(button);
    }
    card.append(title, rationale, swatches, actions, status);
    chatContainer.appendChild(card);
}


function renderPaletteLibrary(entries, residentId, revision) {
    const wasOpen = paletteLibraryToggle?.getAttribute("aria-expanded") === "true";
    paletteLibraryPopover?.replaceChildren();
    const library = Array.isArray(entries) ? entries : [];
    const available = library.length > 0 && residentId === selectedResidentId && revision === residentSelectionRevision;
    if (paletteLibraryToggle) paletteLibraryToggle.hidden = !available;
    if (!available) {
        setPaletteLibraryPopoverOpen(false);
        return;
    }
    const panel = document.createElement("section");
    panel.className = "palette-library-panel palette-library-card";
    const heading = document.createElement("strong");
    heading.textContent = "Palette library";
    const description = document.createElement("p");
    description.textContent = "Approved palettes are stored independently of the active theme.";
    const header = document.createElement("div");
    header.className = "palette-library-header";
    const closeButton = document.createElement("button");
    closeButton.type = "button";
    closeButton.className = "palette-library-close";
    closeButton.textContent = "×";
    closeButton.setAttribute("aria-label", "Close palette library");
    closeButton.addEventListener("click", () => setPaletteLibraryPopoverOpen(false));
    header.append(heading, closeButton);
    panel.append(header, description);
    for (const entry of [...library].sort((a,b) =>
        Number(Boolean(b.favorite))-Number(Boolean(a.favorite)) ||
        String(b.approved_at||b.created_at||"").localeCompare(String(a.approved_at||a.created_at||"")))) {
        const palette=entry.palette||{};
        const row=document.createElement("div");
        row.className="palette-library-entry";
        const name=document.createElement("strong");
        name.textContent=palette.name||"Unnamed palette";
        const rationale=document.createElement("p");
        rationale.textContent=palette.rationale||"";
        const provenance=document.createElement("p");
        provenance.className="palette-review-details";
        const creator=entry.created_by||{};
        const creatorName=creator.kind==="resident"
            ?(residents.find(item=>item.id===creator.id)?.name||"Resident")
            :creator.kind==="user"?"House user":creator.kind==="owner"?"House owner":"Legacy palette";
        const approvedAt=entry.approved_at||entry.created_at;
        const approvedDate=approvedAt&&parseHouseUiTimestamp(approvedAt)
            ?formatHouseUiDate(approvedAt):"approval date unavailable";
        provenance.textContent=`Created by ${creatorName} · approved ${approvedDate}`;
        const swatches=document.createElement("div");
        swatches.className="palette-swatches";
        for(const field of ["primary","accent","background","surface","text","muted","user_message","assistant_message","border","link"]){
            const color=palette[field];
            if(typeof color!=="string"||!/^#[0-9a-f]{6}$/i.test(color))continue;
            const swatch=document.createElement("span");
            swatch.className="palette-swatch";
            swatch.style.backgroundColor=color;
            swatch.title=`${field.replaceAll("_"," ")}: ${color}`;
            swatches.appendChild(swatch);
        }
        const preview=document.createElement("div");
        preview.className="palette-library-preview";
        const actions=document.createElement("div");
        actions.className="contextual-approval-actions";
        const status=document.createElement("p");
        status.className="approval-decision-status";
        const makeButton=(label,handler)=>{
            const button=document.createElement("button");
            button.type="button";button.className="btn btn-secondary";button.textContent=label;
            button.addEventListener("click",()=>void handler(button));
            return button;
        };
        const call=async(button,action,body={})=>{
            button.disabled=true;status.textContent="Saving…";
            try{
                const response=await apiFetch(
                    `${API_BASE_URL}/residents/${encodeURIComponent(residentId)}/visual-identity/library/${encodeURIComponent(entry.id)}/${action}`,
                    {method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}
                );
                const result=await response.json();
                if(!response.ok||!result.success)throw new Error(result.error||"Palette library action failed");
                if(action==="activate"){
                    applyResidentPalette(result.data?.active_palette||null);
                    status.textContent="Palette restored and applied.";
                }else{
                    status.textContent=action==="favorite"?"Favorite updated."
                        :action==="duplicate"?"Palette duplicated.":"Palette variation saved.";
                    await loadResidentVisualIdentity(residentId,revision);
                }
            }catch(error){status.textContent=error.message;button.disabled=false;}
        };
        const previewButton=makeButton("Preview",button=>{
            if(preview.childNodes.length){preview.replaceChildren();button.textContent="Preview";return;}
            preview.style.cssText=`padding:10px;border-radius:8px;background:${palette.background||"#222"};color:${palette.text||"#fff"};border:1px solid ${palette.border||"#666"}`;
            const sample=document.createElement("strong");
            sample.textContent=palette.name||"Palette preview";
            const note=document.createElement("p");
            note.textContent="Preview only; the active theme has not changed.";
            preview.append(sample,note);button.textContent="Hide preview";
        });
        const restore=makeButton("Restore / apply",button=>call(button,"activate"));
        const favorite=makeButton(entry.favorite?"Unfavorite":"Favorite",button=>call(button,"favorite",{favorite:!entry.favorite}));
        const duplicate=makeButton("Duplicate",button=>call(button,"duplicate"));
        const customize=makeButton("Customize",button=>{
            let editor=row.querySelector(".palette-library-editor");
            if(editor){editor.remove();button.textContent="Customize";return;}
            editor=document.createElement("div");
            editor.className="palette-library-editor";
            const nameInput=document.createElement("input");
            nameInput.type="text";nameInput.maxLength=80;nameInput.value=palette.name||"";
            nameInput.setAttribute("aria-label","Palette name");
            const rationaleInput=document.createElement("textarea");
            rationaleInput.maxLength=500;rationaleInput.value=palette.rationale||"";
            rationaleInput.setAttribute("aria-label","Palette rationale");
            editor.append(nameInput,rationaleInput);
            const colorInputs={};
            for(const field of ["primary","accent","background","surface","text","muted","user_message","assistant_message","border","link"]){
                const label=document.createElement("label");
                label.textContent=field.replaceAll("_"," ");
                const input=document.createElement("input");
                input.type="color";input.value=/^#[0-9a-f]{6}$/i.test(palette[field]||"")?palette[field]:"#808080";
                input.setAttribute("aria-label",label.textContent);
                label.appendChild(input);editor.appendChild(label);colorInputs[field]=input;
            }
            const save=document.createElement("button");
            save.type="button";save.className="btn btn-primary";save.textContent="Save variation";
            save.addEventListener("click",()=>call(save,"update",{
                name:nameInput.value,rationale:rationaleInput.value,
                ...Object.fromEntries(Object.entries(colorInputs).map(([field,input])=>[field,input.value])),
            }));
            editor.appendChild(save);row.appendChild(editor);button.textContent="Hide editor";
        });
        actions.append(previewButton,restore,favorite,duplicate,customize);
        row.append(name,rationale,provenance,swatches,preview,actions,status);
        panel.appendChild(row);
    }
    paletteLibraryPopover.appendChild(panel);
    setPaletteLibraryPopoverOpen(wasOpen);
}

const inferenceUsagePanel = document.getElementById("inferenceUsagePanel");
const inferenceUsageSummary = document.getElementById("inferenceUsageSummary");
const inferenceUsageToggle = document.getElementById("inferenceUsageToggle");
const inferenceUsageDetails = document.getElementById("inferenceUsageDetails");
const inferenceUsageMetrics = document.getElementById("inferenceUsageMetrics");
const inferenceUsageHistory = document.getElementById("inferenceUsageHistory");

inferenceUsageToggle?.addEventListener("click", () => {
    const expanded = inferenceUsageToggle.getAttribute("aria-expanded") !== "true";
    inferenceUsageToggle.setAttribute("aria-expanded", String(expanded));
    inferenceUsageToggle.textContent = expanded ? "Hide details" : "Details";
    inferenceUsageDetails.hidden = !expanded;
});
function formatUsageNumber(value) {
    return Number.isFinite(Number(value)) ? Number(value).toLocaleString() : "—";
}
function formatUsageDuration(value) {
    if (!Number.isFinite(Number(value)) || Number(value) <= 0) return "—";
    const ms = Number(value);
    return ms >= 1000 ? `${(ms / 1000).toFixed(1)}s` : `${Math.round(ms)}ms`;
}
const inferenceUsageMetricNodes = new Map();
const inferenceUsageRows = new Map();
let inferenceUsageEmptyState = null;

function appendUsageMetric(label, value) {
    let item = inferenceUsageMetricNodes.get(label);
    if (!item) {
        item = document.createElement("span");
        item.className = "inference-usage-metric";
        const strong = document.createElement("strong");
        item.append(document.createTextNode(label + ": "), strong);
        item._houseValue = strong;
        inferenceUsageMetricNodes.set(label, item);
        inferenceUsageMetrics.appendChild(item);
    }
    setHouseUiText(item._houseValue, value);
}

function renderInferenceUsageHistory(invocations) {
    const wanted = new Set();
    const rows = Array.isArray(invocations) ? invocations : [];
    rows.forEach((invocation, index) => {
        const key = String(invocation.id || [
            invocation.started_at || "unknown",
            invocation.provider_id || "",
            invocation.model_id || "",
            invocation.status || "",
            index,
        ].join(":"));
        wanted.add(key);
        let row = inferenceUsageRows.get(key);
        if (!row) {
            row = document.createElement("div");
            row.className = "inference-usage-row";
            const left = document.createElement("span");
            const right = document.createElement("span");
            row.append(left, right);
            row._houseParts = { left, right };
            inferenceUsageRows.set(key, row);
        }
        const { left, right } = row._houseParts;
        setHouseUiText(left, (invocation.started_at
            ? formatHouseUiDateTime(invocation.started_at) : "Unknown time") +
            " · " + (invocation.model_id || invocation.provider_id || "Unknown model") +
            " · " + invocation.status);
        setHouseUiText(right, formatUsageNumber(invocation.total_tokens) +
            " tokens · " + formatUsageDuration(invocation.wall_duration_ms));
        const current = inferenceUsageHistory.children[index] || null;
        if (current !== row) inferenceUsageHistory.insertBefore(row, current);
    });

    for (const [key, row] of inferenceUsageRows) {
        if (wanted.has(key)) continue;
        row.remove();
        inferenceUsageRows.delete(key);
    }

    if (!rows.length) {
        if (!inferenceUsageEmptyState) {
            inferenceUsageEmptyState = document.createElement("div");
            inferenceUsageEmptyState.textContent = "No recorded inference invocations yet.";
        }
        if (inferenceUsageHistory.firstElementChild !== inferenceUsageEmptyState) {
            inferenceUsageHistory.insertBefore(inferenceUsageEmptyState, inferenceUsageHistory.firstChild);
        }
    } else {
        inferenceUsageEmptyState?.remove();
    }
}

async function loadInferenceUsage(residentId = selectedResidentId) {
    if (currentAccessRole === "user") {
        if (inferenceUsagePanel) inferenceUsagePanel.hidden = true;
        return;
    }
    const revision = ++inferenceUsageRevision;
    if (!residentId || !inferenceUsagePanel) {
        if (inferenceUsagePanel) inferenceUsagePanel.hidden = true;
        return;
    }
    inferenceUsagePanel.hidden = false;
    if (!inferenceUsageSnapshotSignatures.has(residentId)) {
        setHouseUiText(inferenceUsageSummary, "Loading inference usage…");
    }
    try {
        const response = await apiFetch(
            `${API_BASE_URL}/residents/${encodeURIComponent(residentId)}/inference-usage?limit=20`,
            { cache: "no-store" }
        );
        const result = await response.json();
        if (!response.ok || !result.success) throw new Error(result.error || `Usage request failed: ${response.status}`);
        if (revision !== inferenceUsageRevision || residentId !== selectedResidentId) return;
        const summary = result.data?.summary || {};
        const invocations = Array.isArray(result.data?.invocations) ? result.data.invocations : [];
        const signature = JSON.stringify({ summary, invocations });
        if (inferenceUsageSnapshotSignatures.get(residentId) === signature) return;
        updateHouseUiSurface(inferenceUsagePanel, () => {
            if (revision !== inferenceUsageRevision || residentId !== selectedResidentId) return;
            inferenceUsageSnapshotSignatures.set(residentId, signature);
            setHouseUiText(inferenceUsageSummary,
                `${formatUsageNumber(summary.invocation_count)} inferences · ${formatUsageNumber(summary.total_tokens)} tokens · avg first content ${formatUsageDuration(summary.average_time_to_first_content_ms)}`);
            appendUsageMetric("Completed", formatUsageNumber(summary.completed_count));
            appendUsageMetric("Failed", formatUsageNumber(summary.failed_count));
            appendUsageMetric("Input tokens", formatUsageNumber(summary.input_tokens));
            appendUsageMetric("Output tokens", formatUsageNumber(summary.output_tokens));
            appendUsageMetric("Cached input", formatUsageNumber(summary.cached_input_tokens));
            appendUsageMetric("Avg provider time", formatUsageDuration(summary.average_provider_duration_ms));
            appendUsageMetric("Avg wall time", formatUsageDuration(summary.average_wall_duration_ms));
            appendUsageMetric("Avg first content", formatUsageDuration(summary.average_time_to_first_content_ms));
            renderInferenceUsageHistory(invocations);
        });
    } catch (error) {
        if (revision !== inferenceUsageRevision || residentId !== selectedResidentId) return;
        updateHouseUiSurface(inferenceUsagePanel, () => {
            setHouseUiText(inferenceUsageSummary, "Usage unavailable: " + error.message);
            inferenceUsageSnapshotSignatures.delete(residentId);
        });
    }
}


async function selectResident(residentId) {
    setPaletteLibraryPopoverOpen(false);
    const revision = ++residentSelectionRevision;
    conversationHistoryRevision += 1;
    conversationHistoryLoadInFlight = false;
    const changingResident = selectedResidentId !== residentId;
    if (changingResident) applyResidentPalette(null);
    setHumanInteractionEngaged(false);
    selectedResidentId = residentId;
    if (activeClientDestinationId === "library") libraryWorkspace?.handleResidentChange();
    rememberResidentSelection(residentId);
    activeConversationId = null;
    syncHumanInteractionTarget();
    conversationParticipants = [];
    groupTargetResidentId = null;
    renderConversationToolbar();
    activeTurnId = null;
    activeTurnOutcomeUncertain = false;
    isCancellingTurn = false;
    runtimeRecoveryStatus = 'none';
    updateTurnControls();
    conversations = [];
    beginResidentLoad(residentId);
    updateSendButton();
    chatContainer.innerHTML = "";
    showEmptyState("Loading resident conversations…");
    resetChatScrollFollow();
    renderResidentList();
    try {
        await loadConversations(residentId, revision);
        if (revision === residentSelectionRevision) await loadInferenceUsage(residentId);
        if (revision === residentSelectionRevision) await loadResidentVisualIdentity(residentId, revision);
        if (revision === residentSelectionRevision) {
            renderActiveStreamsForResident(residentId);
            setResidentThinking(
                Boolean(activeTurnId || liveResidentActivity.has(residentId)),
                liveResidentActivity.get(residentId) || "thinking"
            );
            if (currentAccessRole !== "user") await syncRuntimeRecovery(residentId);
        }
    } finally {
        endResidentLoad(residentId);
        // Always refresh the composer state for the currently selected resident.
        // Older overlapping selections must not clear or strand another resident's
        // loading state.
        updateSendButton();
    }
}

/**
 * Load conversations for a resident. A selection revision prevents slower
 * responses for a previously selected resident from replacing the current
 * resident's conversation.
 */
async function loadConversations(residentId, revision = residentSelectionRevision) {
    const selectionStartedAt = performance.now();
    let discoveryFetchMs = null;
    let discoveryParseMs = null;
    try {
        const discoveryFetchStartedAt = performance.now();
        const response = await apiFetch(`${API_BASE_URL}/residents/${residentId}/conversations`, { cache: "no-store" });
        discoveryFetchMs = performance.now() - discoveryFetchStartedAt;
        if (!response.ok) throw new Error(`Failed to fetch conversations: ${response.status}`);
        const discoveryParseStartedAt = performance.now();
        const result = await response.json();
        discoveryParseMs = performance.now() - discoveryParseStartedAt;
        if (revision !== residentSelectionRevision || residentId !== selectedResidentId) return;
        conversations = result.data || [];
        const preferredConversation = resolveConversationSelection(
            conversations,
            rememberedConversationSelection(residentId),
            activeConversationId,
        );
        if (preferredConversation) {
            await loadConversationHistory(preferredConversation.id, revision);
        } else {
            activeConversationId = null;
            rememberConversationSelection(residentId, null);
            renderConversationToolbar();
            showEmptyState("No conversation yet. Send a message to start one.");
        }
        renderConversationToolbar();
        console.info("[House UI timing] Resident selection", {
            conversationCount: conversations.length,
            discoveryFetchMs: Math.round(discoveryFetchMs),
            discoveryParseMs: Math.round(discoveryParseMs),
            selectionToHistoryReadyMs: Math.round(performance.now() - selectionStartedAt),
        });
    } catch (error) {
        if (revision !== residentSelectionRevision) return;
        console.error("Error loading conversations:", error);
        showSystemMessage(`Error loading conversations: ${error.message}`);
    }
}

/**
 * Load message history for a conversation, only applying it if the same
 * resident selection is still current when the request completes.
 */
async function loadConversationHistory(conversationId, revision = residentSelectionRevision) {
    if (revision !== residentSelectionRevision) return;
    // A resident can have several threads. Resident selection alone is not a
    // sufficient generation: a slower response for an older thread must never
    // replace the contents of the thread selected most recently.
    const historyRevision = ++conversationHistoryRevision;
    const residentId = selectedResidentId;
    const isCurrentLoad = () => historyRevision === conversationHistoryRevision &&
        revision === residentSelectionRevision &&
        residentId === selectedResidentId &&
        activeConversationId === conversationId;

    if (conversationSyncInFlight) conversationSyncRequested = true;
    conversationHistoryLoadInFlight = Boolean(conversationId);
    if (activeConversationId !== conversationId) setHumanInteractionEngaged(false);
    activeConversationId = conversationId;
    syncHumanInteractionTarget();
    rememberConversationSelection(residentId, conversationId);
    renderConversationToolbar();
    chatContainer.innerHTML = "";
    resetChatScrollFollow();

    if (!conversationId) {
        showEmptyState("No conversation yet. Send a message to start one.");
        conversationHistoryLoadInFlight = false;
        return;
    }

    showEmptyState("Loading conversation…");
    try {
        const historyFetchStartedAt = performance.now();
        const response = await apiFetch(`${API_BASE_URL}/conversations/${conversationId}/state?limit=100`, { cache: "no-store" });
        const historyFetchMs = performance.now() - historyFetchStartedAt;
        if (!response.ok) throw new Error(`Failed to fetch conversation state: ${response.status}`);
        const historyParseStartedAt = performance.now();
        const result = await response.json();
        const historyParseMs = performance.now() - historyParseStartedAt;
        if (!isCurrentLoad()) return;
        const state = result.data || {};
        conversationParticipants = Array.isArray(state.participants) ? state.participants : [];
        renderConversationToolbar();
        const activeTurn = (state.active_turns || []).find(turn => ["pending", "running"].includes(turn.status)) || null;
        if (activeTurn?.error) showUncertainTurnNotice(activeTurn);
        reconcileResidentRuntimeStatus(residentId, activeTurn);
        updateTurnControls();
        const messages = state.messages || [];
        const renderStartedAt = performance.now();
        if (messages.length === 0) {
            showEmptyState("This conversation is empty. Send a message to begin.");
        } else {
            renderConversationMessages(messages, state.tool_calls || [], state.turn_timings || []);
        }
        restoreConversationStreamCheckpoints(state, residentId);
        const uncertainPartialTurn = (state.partial_turns || []).find(turn => turn.outcome_uncertain && turn.error);
        if (uncertainPartialTurn) showUncertainTurnNotice(uncertainPartialTurn);
        const historyRenderMs = performance.now() - renderStartedAt;
        setResidentThinking(
            Boolean(activeTurn),
            liveResidentActivity.get(selectedResidentId) || "thinking"
        );
        resetChatScrollFollow();
        console.info("[House UI timing] Conversation history", {
            messageCount: messages.length,
            historyFetchMs: Math.round(historyFetchMs),
            historyParseMs: Math.round(historyParseMs),
            historyRenderMs: Math.round(historyRenderMs),
            historyReadyMs: Math.round(performance.now() - historyFetchStartedAt),
        });
    } catch (error) {
        if (!isCurrentLoad()) return;
        console.error("Error loading messages:", error);
        showSystemMessage(`Error loading messages: ${error.message}`);
    } finally {
        if (historyRevision === conversationHistoryRevision) {
            conversationHistoryLoadInFlight = false;
            if (conversationSyncRequested && !document.hidden) {
                conversationSyncRequested = false;
                queueMicrotask(() => { void syncConversationState(); });
            }
        }
    }
}

/**
 * Reconcile this browser with the House-owned conversation snapshot. Polling
 * is deliberately read-only: the server's durable turn records are the source
 * of truth for both messages and shared resident activity.
 */
async function syncConversationState() {
    // History loads own the visible chat until their selected thread has
    // finished loading. Queue canonical reconciliation rather than racing it.
    if (document.hidden || !selectedResidentId || isResidentLoading(selectedResidentId)) return;
    if (conversationHistoryLoadInFlight) {
        conversationSyncRequested = true;
        return;
    }
    // Keep polling while a local send is in flight. This lets this window observe
    // turns initiated by another House client; canonical message IDs make the
    // concurrent snapshot reconciliation safe for our own optimistic send too.
    if (conversationSyncInFlight) {
        conversationSyncRequested = true;
        return;
    }
    const residentId = selectedResidentId;
    const revision = residentSelectionRevision;
    const historyRevision = conversationHistoryRevision;
    conversationSyncInFlight = true;
    try {
        if (currentAccessRole !== "user") await syncRuntimeRecovery(residentId);
        const conversationsResponse = await apiFetch(`${API_BASE_URL}/residents/${residentId}/conversations`);
        if (!conversationsResponse.ok) throw new Error(`Conversation discovery failed: ${conversationsResponse.status}`);
        const conversationsResult = await conversationsResponse.json();
        if (revision !== residentSelectionRevision || residentId !== selectedResidentId ||
            historyRevision !== conversationHistoryRevision || conversationHistoryLoadInFlight) return;
        conversations = conversationsResult.data || [];
        const activeConversation = conversations.find(item => item.id === activeConversationId) || null;
        const selectedConversation = activeConversation || conversations[0] || null;
        renderConversationToolbar();
        if (!selectedConversation) {
            reconcileResidentRuntimeStatus(residentId, null);
            updateTurnControls();
            if (activeConversationId) {
                activeConversationId = null;
                rememberConversationSelection(residentId, null);
                renderConversationToolbar();
                chatFollowingLatest = true; updateChatLatestButton();
                chatContainer.innerHTML = "";
                showEmptyState("No conversation yet. Send a message to start one.");
            }
            setResidentThinking(false);
            return;
        }
        if (activeConversationId !== selectedConversation.id) {
            activeConversationId = selectedConversation.id;
            rememberConversationSelection(residentId, activeConversationId);
            renderConversationToolbar();
            chatFollowingLatest = true;
            updateChatLatestButton();
            chatContainer.innerHTML = "";
        }
        const stateResponse = await apiFetch(`${API_BASE_URL}/conversations/${selectedConversation.id}/state?limit=100`, { cache: "no-store" });
        if (!stateResponse.ok) throw new Error(`Conversation state refresh failed: ${stateResponse.status}`);
        const stateResult = await stateResponse.json();
        if (revision !== residentSelectionRevision || residentId !== selectedResidentId ||
            activeConversationId !== selectedConversation.id ||
            historyRevision !== conversationHistoryRevision || conversationHistoryLoadInFlight) return;
        const state = stateResult.data || {};
        conversationParticipants = Array.isArray(state.participants) ? state.participants : [];
        renderConversationToolbar();
        renderConversationMessages(state.messages || [], state.tool_calls || [], state.turn_timings || []);
        await loadResidentVisualIdentity(residentId, revision);
        if (revision !== residentSelectionRevision || residentId !== selectedResidentId ||
            activeConversationId !== selectedConversation.id ||
            historyRevision !== conversationHistoryRevision || conversationHistoryLoadInFlight) return;
        const activeTurn = (state.active_turns || []).find(turn => ["pending", "running"].includes(turn.status)) || null;
        if (activeTurn?.error) showUncertainTurnNotice(activeTurn);
        reconcileResidentRuntimeStatus(residentId, activeTurn);
        restoreConversationStreamCheckpoints(state, residentId);
        const uncertainPartialTurn = (state.partial_turns || []).find(turn => turn.outcome_uncertain && turn.error);
        if (uncertainPartialTurn) showUncertainTurnNotice(uncertainPartialTurn);
        updateTurnControls();
        setResidentThinking(
            Boolean(activeTurn),
            liveResidentActivity.get(residentId) || "thinking"
        );
    } catch (error) {
        console.warn("Conversation synchronization unavailable:", error.message);
    } finally {
        conversationSyncInFlight = false;
        if (conversationSyncRequested && !document.hidden) {
            conversationSyncRequested = false;
            queueMicrotask(() => { void syncConversationState(); });
        }
    }
}

/**
 * Render a deliberately small, safe Markdown subset into DOM nodes.
 * Raw HTML is always treated as text; links are limited to http(s) and mailto.
 */
function appendInlineMarkdown(parent, source) {
    const pattern = /`([^`\n]+)`|\[([^\]]+)\]\((https?:\/\/[^\s)]+|mailto:[^\s)]+|\/api\/v1\/diagnostics\/traces\/[0-9a-f-]{36}\/export)\)|(\*\*|__)(.+?)\4|~~(.+?)~~|(?<!\*)\*([^*\n]+)\*(?!\*)|(?<![\w])_([^_\n]+)_(?![\w])/g;
    let cursor = 0;
    let match;
    while ((match = pattern.exec(source))) {
        if (match.index > cursor) parent.appendChild(document.createTextNode(source.slice(cursor, match.index)));
        if (match[1] !== undefined) {
            const code = document.createElement("code");
            code.textContent = match[1];
            parent.appendChild(code);
        } else if (match[2] !== undefined) {
            let safeUrl = null;
            try {
                const parsed = new URL(match[3], window.location.origin);
                if (["http:", "https:", "mailto:"].includes(parsed.protocol)) safeUrl = parsed.href;
                else if (match[3].startsWith("/api/v1/diagnostics/traces/") && parsed.origin === window.location.origin) safeUrl = parsed.href;
            } catch {}
            if (safeUrl) {
                const link = document.createElement("a");
                link.href = safeUrl;
                link.target = "_blank";
                link.rel = "noopener noreferrer";
                appendInlineMarkdown(link, match[2]);
                parent.appendChild(link);
            } else {
                parent.appendChild(document.createTextNode(match[0]));
            }
        } else if (match[4] !== undefined) {
            const strong = document.createElement("strong");
            appendInlineMarkdown(strong, match[5]);
            parent.appendChild(strong);
        } else if (match[6] !== undefined) {
            const del = document.createElement("del");
            appendInlineMarkdown(del, match[6]);
            parent.appendChild(del);
        } else {
            const emphasis = document.createElement("em");
            appendInlineMarkdown(emphasis, match[7] ?? match[8]);
            parent.appendChild(emphasis);
        }
        cursor = pattern.lastIndex;
    }
    if (cursor < source.length) parent.appendChild(document.createTextNode(source.slice(cursor)));
}

function renderMarkdown(container, source) {
    const lines = String(source ?? "").replace(/\r\n?/g, "\n").split("\n");
    const fragment = document.createDocumentFragment();
    let index = 0;

    const appendParagraph = paragraphLines => {
        const paragraph = document.createElement("p");
        paragraphLines.forEach((line, lineIndex) => {
            if (lineIndex) paragraph.appendChild(document.createElement("br"));
            appendInlineMarkdown(paragraph, line);
        });
        fragment.appendChild(paragraph);
    };

    while (index < lines.length) {
        const line = lines[index];
        if (!line.trim()) { index++; continue; }

        const fence = line.match(/^\s{0,3}```([^\s`]*)\s*$/);
        if (fence) {
            index++;
            const codeLines = [];
            while (index < lines.length && !/^\s{0,3}```\s*$/.test(lines[index])) {
                codeLines.push(lines[index++]);
            }
            if (index < lines.length) index++;
            const pre = document.createElement("pre");
            const code = document.createElement("code");
            if (fence[1]) code.dataset.language = fence[1].slice(0, 32);
            code.textContent = codeLines.join("\n");
            pre.appendChild(code);
            fragment.appendChild(pre);
            continue;
        }

        const heading = line.match(/^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/);
        if (heading) {
            const element = document.createElement(`h${heading[1].length}`);
            appendInlineMarkdown(element, heading[2]);
            fragment.appendChild(element);
            index++;
            continue;
        }

        if (/^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/.test(line)) {
            fragment.appendChild(document.createElement("hr"));
            index++;
            continue;
        }

        if (/^\s{0,3}>/.test(line)) {
            const quote = document.createElement("blockquote");
            const quoteLines = [];
            while (index < lines.length && /^\s{0,3}>/.test(lines[index])) {
                quoteLines.push(lines[index++].replace(/^\s{0,3}>\s?/, ""));
            }
            const paragraph = document.createElement("p");
            quoteLines.forEach((text, lineIndex) => {
                if (lineIndex) paragraph.appendChild(document.createElement("br"));
                appendInlineMarkdown(paragraph, text);
            });
            quote.appendChild(paragraph);
            fragment.appendChild(quote);
            continue;
        }

        const listMatch = line.match(/^\s{0,3}([-+*]|\d+[.)])\s+(.+)$/);
        if (listMatch) {
            const ordered = /^\d/.test(listMatch[1]);
            const list = document.createElement(ordered ? "ol" : "ul");
            while (index < lines.length) {
                const itemMatch = lines[index].match(/^\s{0,3}([-+*]|\d+[.)])\s+(.+)$/);
                if (!itemMatch || /^\d/.test(itemMatch[1]) !== ordered) break;
                const item = document.createElement("li");
                appendInlineMarkdown(item, itemMatch[2]);
                list.appendChild(item);
                index++;
            }
            fragment.appendChild(list);
            continue;
        }

        const paragraphLines = [];
        while (index < lines.length && lines[index].trim() &&
            !/^\s{0,3}(```|#{1,6}\s|>|[-+*]\s|\d+[.)]\s)/.test(lines[index]) &&
            !/^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/.test(lines[index])) {
            paragraphLines.push(lines[index++]);
        }
        if (paragraphLines.length) appendParagraph(paragraphLines);
        else index++;
    }

    container.replaceChildren(fragment);
}

/**
 * House owns turn timing. The browser keeps only the latest authoritative
 * projection so it can render live status and pin the final duration to the
 * assistant message when House marks the turn terminal.
 */
const turnTimingsByUserMessage = new Map();
const activeTurnMessageByResident = new Map();

function formatPromptElapsedDuration(milliseconds) {
    const totalSeconds = Math.max(0, Math.floor(Number(milliseconds || 0) / 1000));
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    const twoDigits = value => String(value).padStart(2, "0");
    return hours
        ? `${hours}:${twoDigits(minutes)}:${twoDigits(seconds)}`
        : `${minutes}:${twoDigits(seconds)}`;
}

function pinHouseTurnElapsed(timing) {
    if (!timing?.finished_at || typeof timing.user_message_id !== "string") return;
    const elapsed = `Elapsed ${formatPromptElapsedDuration(timing.elapsed_ms)}`;
    const canonicalAssistant = timing.assistant_message_id
        ? [...chatContainer.querySelectorAll(".message[data-message-id]")]
            .find(element => element.dataset.messageId === timing.assistant_message_id) || null
        : null;
    const stream = [...liveTurnStreams.values()]
        .find(item => item.userMessageId === timing.user_message_id);
    const streamedAssistant = [...(stream?.elements || [])].reverse()
        .find(element => element.classList.contains("live-stream-message") &&
            Boolean((element._houseRenderedText || element.querySelector(".message-content")?.textContent || "").trim())) || null;
    const userMessage = !timing.assistant_message_id && !streamedAssistant
        ? [...chatContainer.querySelectorAll(".message.user[data-message-id]")]
            .find(element => element.dataset.messageId === timing.user_message_id) || null
        : null;
    const target = canonicalAssistant || streamedAssistant || userMessage;
    if (!target || !target.querySelector(".message-content")) return;

    for (const previous of chatContainer.querySelectorAll(".message-turn-duration[data-user-message-id]")) {
        if (previous.dataset.userMessageId === timing.user_message_id && previous.parentElement !== target) {
            previous.remove();
        }
    }
    let footer = [...target.children].find(element => element.classList.contains("message-turn-duration"));
    if (!footer) {
        footer = document.createElement("div");
        footer.className = "message-turn-duration";
        footer.setAttribute("aria-label", "House-recorded turn duration");
        target.appendChild(footer);
    }
    footer.dataset.userMessageId = timing.user_message_id;
    footer.textContent = elapsed;
    footer.title = "Final elapsed duration recorded by The House.";
    const liveElapsed = target.querySelector(".live-message-elapsed");
    if (liveElapsed) liveElapsed.hidden = true;
}

function updateTurnElapsedDisplay(userMessageId) {
    const timing = turnTimingsByUserMessage.get(userMessageId);
    if (!timing) return;
    const finished = Boolean(timing.finished_at);
    const baseElapsed = Math.max(0, Number(timing.elapsed_ms) || 0);
    const observedAt = Number(timing.elapsed_observed_at_ms) || Date.now();
    const elapsedMs = finished
        ? baseElapsed
        : baseElapsed + Math.max(0, Date.now() - observedAt);
    const elapsed = `Elapsed ${formatPromptElapsedDuration(elapsedMs)}`;

    for (const status of chatContainer.querySelectorAll(".live-message-status[data-user-message-id]")) {
        if (status.dataset.userMessageId !== userMessageId) continue;
        const ticker = status.querySelector(".live-message-elapsed");
        if (ticker) {
            ticker.textContent = elapsed;
            ticker.hidden = finished;
        }
    }

    const indicator = chatContainer.querySelector(".resident-thinking[data-user-message-id]");
    if (indicator?.dataset.userMessageId === userMessageId) {
        const ticker = indicator.querySelector(".resident-thinking-elapsed");
        if (ticker) {
            ticker.textContent = elapsed;
            ticker.hidden = finished;
        }
    }

    if (finished) pinHouseTurnElapsed(timing);
}

function applyHouseTurnTiming(timing) {
    if (!timing || typeof timing.user_message_id !== "string" || !timing.user_message_id) return null;
    const userMessageId = timing.user_message_id;
    const previous = turnTimingsByUserMessage.get(userMessageId);
    // A delayed active snapshot must never undo a terminal time already
    // committed by House and observed through the event stream.
    if (previous?.finished_at && !timing.finished_at) return previous;

    const incomingElapsed = Number(timing.elapsed_ms);
    const elapsed = Number.isFinite(incomingElapsed) ? Math.max(0, incomingElapsed) : 0;
    const next = {
        ...(previous || {}),
        ...timing,
        user_message_id: userMessageId,
        elapsed_ms: previous?.finished_at
            ? previous.elapsed_ms
            : Math.max(previous?.elapsed_ms || 0, elapsed),
        elapsed_observed_at_ms: Date.now(),
        finished_at: timing.finished_at || previous?.finished_at || null,
    };
    turnTimingsByUserMessage.set(userMessageId, next);

    const residentId = next.resident_id;
    if (residentId) {
        if (!next.finished_at && ["pending", "running"].includes(next.status)) {
            activeTurnMessageByResident.set(residentId, userMessageId);
        } else if (activeTurnMessageByResident.get(residentId) === userMessageId) {
            activeTurnMessageByResident.delete(residentId);
        }
    }
    updateTurnElapsedDisplay(userMessageId);
    return next;
}

function getHouseTurnTimingForAssistantMessage(messageId) {
    if (typeof messageId !== "string" || !messageId) return null;
    for (const timing of turnTimingsByUserMessage.values()) {
        if (timing.assistant_message_id === messageId && timing.finished_at) return timing;
    }
    return null;
}

async function loadConversationAttachmentImage(image, attachmentUrl) {
    try {
        const response = await apiFetch(attachmentUrl, { cache: "force-cache" });
        if (!response.ok) throw new Error(`Attachment request failed: ${response.status}`);
        const blob = await response.blob();
        if (!blob.type.startsWith("image/")) throw new Error(`Unexpected attachment content type: ${blob.type || "unknown"}`);
        const objectUrl = URL.createObjectURL(blob);
        image.dataset.objectUrl = objectUrl;
        image.addEventListener("load", () => {
            URL.revokeObjectURL(objectUrl);
            delete image.dataset.objectUrl;
        }, { once: true });
        image.addEventListener("error", () => {
            URL.revokeObjectURL(objectUrl);
            delete image.dataset.objectUrl;
            image.alt = "Attached image could not be displayed";
        }, { once: true });
        image.src = objectUrl;
        if (typeof image.decode === "function") {
            try { await image.decode(); } catch { /* the error handler exposes the failed image state */ }
            if (image.dataset.objectUrl === objectUrl) {
                URL.revokeObjectURL(objectUrl);
                delete image.dataset.objectUrl;
            }
        }
    } catch (error) {
        image.alt = "Attached image unavailable: " + error.message;
        image.title = image.alt;
        console.warn("Could not load conversation attachment:", error.message);
    }
}

function renderMessageAttachments(messageDiv, message) {
    const attachments = Array.isArray(message.attachments)
        ? message.attachments.filter(item => item?.mime_type?.startsWith("image/") && typeof item.id === "string")
        : [];
    if (!attachments.length || !message.id || !message.conversation_id) return;

    let gallery = messageDiv.querySelector(".message-attachments");
    let attachmentLabel = messageDiv.querySelector(".message-attachment-label");
    if (!gallery) {
        attachmentLabel = document.createElement("div");
        attachmentLabel.className = "message-origin-label message-attachment-label";
        attachmentLabel.title = "Original image files are retained with this conversation.";
        gallery = document.createElement("div");
        gallery.className = "message-attachments";
        const messageContent = messageDiv.querySelector(".message-content");
        if (messageContent) {
            messageDiv.insertBefore(attachmentLabel, messageContent);
            messageDiv.insertBefore(gallery, messageContent);
        } else {
            messageDiv.append(attachmentLabel, gallery);
        }
    }
    attachmentLabel.textContent = `📷 ${attachments.length} image${attachments.length === 1 ? "" : "s"} attached`;
    const renderedIds = new Set([...gallery.querySelectorAll("img[data-attachment-id]")].map(image => image.dataset.attachmentId));
    for (const attachment of attachments) {
        if (renderedIds.has(attachment.id)) continue;
        const image = document.createElement("img");
        image.className = "message-attachment-image";
        image.alt = "Image attached to this message";
        image.loading = "lazy";
        image.decoding = "async";
        image.dataset.attachmentId = attachment.id;
        image.style.maxWidth = "min(100%, 520px)";
        image.style.maxHeight = "420px";
        image.style.width = "auto";
        image.style.height = "auto";
        image.style.objectFit = "contain";
        image.style.display = "block";
        image.style.borderRadius = "6px";
        const attachmentUrl = `${API_BASE_URL}/conversations/${encodeURIComponent(message.conversation_id)}/messages/${encodeURIComponent(message.id)}/attachments/${encodeURIComponent(attachment.id)}`;
        image.title = "Open image in a new tab";
        image.addEventListener("click", () => window.open(attachmentUrl, "_blank", "noopener"));
        void loadConversationAttachmentImage(image, attachmentUrl);
        gallery.appendChild(image);
    }
}

/**
 * Render a message in the chat container
 */
function renderMessage(message) {
    const metadata = typeof message.metadata === "string"
        ? (() => { try { return JSON.parse(message.metadata); } catch { return {}; } })()
        : (message.metadata && typeof message.metadata === "object" ? message.metadata : {});
    if (message.role === "assistant" &&
        metadata.source === "house_cooperative_yield" &&
        metadata.yielded_for_interjection === true) {
        if (message.id) {
            const existing = [...chatContainer.querySelectorAll(".message[data-message-id]")]
                .find(element => element.dataset.messageId === message.id);
            existing?.remove();
        }
        return;
    }
    reconcileLiveStreamWithMessage(message);
    if (message.id) {
        const existing = [...chatContainer.querySelectorAll(".message[data-message-id]")]
            .find(element => element.dataset.messageId === message.id);
        if (existing) {
            renderMessageAttachments(existing, message);
            return;
        }
    }
    chatContainer.querySelector(".chat-empty-state")?.remove();
    const messageDiv = document.createElement("div");
    messageDiv.className = `message ${message.role}`;
    if (message.id) messageDiv.dataset.messageId = message.id;
    if (message.created_at) messageDiv.dataset.createdAt = String(message.created_at);

    const messageSource = metadata.source;
    const speaker = document.createElement("div");
    speaker.className = "message-speaker";
    if (message.role === "assistant") {
        speaker.textContent = residents.find(item => item.id === message.resident_id)?.name ||
            residents.find(item => item.id === selectedResidentId)?.name || "Resident";
    } else if (message.role === "user" && metadata.sender?.kind === "user") {
        speaker.classList.add("human-user-speaker");
        speaker.textContent = metadata.sender.display_name || "User";
    } else if (message.role === "user" && messageSource === "house-autonomy-cycle") {
        speaker.textContent = "House";
    } else if (message.role === "user" && messageSource === "house-agency-cycle") {
        speaker.textContent = "House";
    } else if (message.role === "user" && metadata.optimistic_sender === true) {
        // The optimistic bubble is local-only; do not attribute it to the
        // House owner while the server is still resolving its real sender.
        speaker.classList.add("human-user-speaker");
        speaker.textContent = "You";
    } else if (message.role === "user") {
        speaker.classList.add("owner-speaker");
        speaker.textContent = ownerDisplayName;
    } else {
        speaker.textContent = message.role || "House";
    }
    messageDiv.appendChild(speaker);

    if (message.role === "user" && messageSource === "house-autonomy-cycle") {
        const originLabel = document.createElement("div");
        originLabel.className = "message-origin-label house-origin";
        originLabel.textContent = "House · Scheduled autonomy";
        originLabel.title = "This message was generated by the House autonomy scheduler, not sent by the owner.";
        messageDiv.appendChild(originLabel);
    } else if (message.role === "user" && messageSource === "house-agency-cycle") {
        const originLabel = document.createElement("div");
        originLabel.className = "message-origin-label house-origin";
        originLabel.textContent = "House · Owner-requested planning cycle";
        originLabel.title = "This planning prompt was generated by House after an owner request.";
        messageDiv.appendChild(originLabel);
    } else if (message.role === "user" && messageSource === "owner_interjection") {
        const originLabel = document.createElement("div");
        originLabel.className = "message-origin-label";
        originLabel.textContent = "Owner · Interjection";
        originLabel.title = "Guidance queued for the current conversation after the active turn reaches its boundary.";
        messageDiv.appendChild(originLabel);
    }

    renderMessageAttachments(messageDiv, message);

    const contentDiv = document.createElement("div");
    contentDiv.className = "message-content";
    if (message.role === "assistant" || message.role === "user") renderMarkdown(contentDiv, message.content);
    else contentDiv.textContent = message.content;

    messageDiv.appendChild(contentDiv);
    const completedTurnTiming = message.role === "assistant"
        ? getHouseTurnTimingForAssistantMessage(message.id) : null;
    // A canonical user message can replace its optimistic bubble after the
    // turn's live placeholder already exists. Insert it before that placeholder.
    const followingStream = message.id
        ? [...chatContainer.querySelectorAll(".live-stream-message[data-stream-user-message-id]")]
            .find(element => element.dataset.streamUserMessageId === message.id)
        : null;
    chatContainer.insertBefore(messageDiv, followingStream || null);
    if (message.id) {
        for (const stream of liveTurnStreams.values()) {
            if (stream.userMessageId === message.id) renderLiveStream(stream);
        }
    }
    if (completedTurnTiming?.finished_at) pinHouseTurnElapsed(completedTurnTiming);
    if (message.id) updateTurnElapsedDisplay(message.id);
    scrollToBottom();
}

/**
 * Render the canonical message sequence, then place one expandable tool-use
 * group after each originating user message.
 */
function renderConversationMessages(messages, toolCalls = [], turnTimings = []) {
    for (const timing of turnTimings) applyHouseTurnTiming(timing);
    for (const message of messages) renderMessage(message);
    for (const call of toolCalls) renderToolCallNotice(call);
}

function residentNameForToolCall(source) {
    const residentId = typeof source === "string" ? source : source?.resident_id;
    if (typeof residentId === "string") {
        return residents.find(item => item.id === residentId)?.name || "Resident";
    }
    return typeof source?.resident_name === "string" ? source.resident_name : "Resident";
}

function describeToolUseCall(call, residentName) {
    const capability = String(call.capability || "unknown capability");
    const labels = {
        requested: `${residentName} requested ${capability}.`,
        awaiting_approval: `${residentName} is waiting for approval to use ${capability}.`,
        executing: `${residentName} is using ${capability}.`,
        succeeded: `${residentName} used ${capability}.`,
        failed: `${residentName} tried ${capability}, but it failed.`,
        not_executed: `${residentName} did not execute ${capability}.`,
        uncertain: `${residentName} used ${capability}; the outcome is uncertain.`,
    };
    return labels[call.status] || `${residentName} requested ${capability}; status: ${String(call.status || "unknown")}.`;
}

function renderToolUseGroupElement(group, calls, residentName) {
    return updateHouseUiSurface(group, () =>
        renderToolUseGroupElementNow(group, calls, residentName)
    );
}

function renderToolUseGroupElementNow(group, calls, residentName) {
    const orderedCalls = [...calls].sort((left, right) => {
        const leftTime = parseHouseUiTimestamp(left.created_at)?.getTime() ?? NaN;
        const rightTime = parseHouseUiTimestamp(right.created_at)?.getTime() ?? NaN;
        if (Number.isFinite(leftTime) && Number.isFinite(rightTime) && leftTime !== rightTime) {
            return leftTime - rightTime;
        }
        return (left._houseOrder ?? 0) - (right._houseOrder ?? 0);
    });
    const latest = orderedCalls.at(-1);
    if (!latest) {
        group.remove();
        return;
    }

    group.classList.add("tool-use-group");
    const turnId = latest.turn_id || group.dataset.toolTurnId || "";
    const callId = latest.call_id || latest.callId || "";
    if (group.dataset.toolCallId !== callId) group.dataset.toolCallId = callId;
    if (turnId && group.dataset.toolTurnId !== turnId) group.dataset.toolTurnId = turnId;
    const title = latest.error ? String(latest.error) : "Tool activity · latest call";
    if (group.title !== title) group.title = title;

    let summary = group.querySelector(":scope > summary");
    if (!summary) {
        summary = document.createElement("summary");
        summary.className = "tool-use-group-summary";
        const latestLabel = document.createElement("span");
        latestLabel.className = "tool-use-group-latest";
        const count = document.createElement("span");
        count.className = "tool-use-group-count";
        summary.append(latestLabel, count);
        group.insertBefore(summary, group.firstChild);
    }
    const latestLabel = summary.querySelector(".tool-use-group-latest");
    const count = summary.querySelector(".tool-use-group-count");
    const latestText = describeToolUseCall(latest, residentName);
    const countText = orderedCalls.length === 1 ? "1 call" : orderedCalls.length + " calls";
    if (latestLabel) setHouseUiText(latestLabel, latestText);
    if (count) setHouseUiText(count, countText);
    summary.setAttribute("aria-label", latestText + ". " + countText + ". Expand to inspect tool activity.");

    let callList = group.querySelector(":scope > .tool-use-group-calls");
    if (!callList) {
        callList = document.createElement("div");
        callList.className = "tool-use-group-calls";
        group.appendChild(callList);
    }
    const existingRows = new Map([...callList.children]
        .filter(row => row.dataset.toolCallId)
        .map(row => [row.dataset.toolCallId, row]));
    const retained = new Set();

    [...orderedCalls].reverse().forEach((call, index) => {
        const id = String(call.call_id || call.callId || "");
        if (!id) return;
        retained.add(id);
        let row = existingRows.get(id);
        if (!row) {
            row = document.createElement("div");
            row.className = "tool-use-call";
            row.dataset.toolCallId = id;
            const label = document.createElement("div");
            label.className = "tool-use-call-label";
            row.appendChild(label);
        }

        row.dataset.status = String(call.status || "unknown");
        const label = row.querySelector(".tool-use-call-label");
        if (label) setHouseUiText(label, describeToolUseCall(call, residentName));

        let targetLine = row.querySelector(".tool-use-call-target");
        const rawTarget = call.display_target || call.displayTarget || "";
        const target = typeof rawTarget === "string" ? rawTarget.trim() : "";
        if (target && !targetLine) {
            targetLine = document.createElement("div");
            targetLine.className = "tool-use-call-target";
            row.appendChild(targetLine);
        }
        if (!target && targetLine) targetLine.remove();
        else if (targetLine) setHouseUiText(targetLine, target);

        let errorLine = row.querySelector(".tool-use-call-error");
        const error = call.error ? String(call.error) : "";
        if (error && !errorLine) {
            errorLine = document.createElement("div");
            errorLine.className = "tool-use-call-error";
            row.appendChild(errorLine);
        }
        if (!error && errorLine) errorLine.remove();
        else if (errorLine) setHouseUiText(errorLine, error);

        const current = callList.children[index] || null;
        if (current !== row) callList.insertBefore(row, current);
    });

    for (const row of [...callList.children]) {
        if (!retained.has(row.dataset.toolCallId)) row.remove();
    }
    [summary, callList].forEach((child, index) => {
        const current = group.children[index] || null;
        if (current !== child) group.insertBefore(child, current);
    });
}


function renderToolCallNotice(call) {
    if (!call || typeof call.call_id !== "string" || typeof call.turn_id !== "string") return;

    const liveStream = liveTurnStreams.get(call.turn_id);
    const liveNotice = liveStream?.toolNotices?.find(item => item.callId === call.call_id);
    if (liveNotice) {
        liveNotice.capability = call.capability || liveNotice.capability;
        liveNotice.status = call.status || liveNotice.status;
        liveNotice.displayTarget = call.display_target || liveNotice.displayTarget || "";
        liveNotice.error = call.error || liveNotice.error || null;
        renderLiveStream(liveStream);
        for (const duplicate of chatContainer.querySelectorAll(".tool-use-group")) {
            if (duplicate.dataset.toolTurnId === call.turn_id &&
                !duplicate.classList.contains("live-tool-notice")) duplicate.remove();
        }
        return;
    }

    const existingGroup = [...chatContainer.querySelectorAll(".tool-use-group")]
        .find(element => element.dataset.toolTurnId === call.turn_id &&
            !element.classList.contains("live-tool-notice"));
    const userMessage = [...chatContainer.querySelectorAll(".message[data-message-id]")]
        .find(element => element.dataset.messageId === call.user_message_id);
    if (!userMessage) {
        existingGroup?.remove();
        return;
    }

    const group = existingGroup || document.createElement("details");
    group.className = "message system tool-use-notice";
    group.classList.add("tool-use-group");
    group.dataset.toolTurnId = call.turn_id;

    const callMap = group._houseToolCalls instanceof Map ? group._houseToolCalls : new Map();
    const previous = callMap.get(call.call_id);
    callMap.set(call.call_id, {
        ...(previous || {}),
        ...call,
        _houseOrder: previous?._houseOrder ?? callMap.size,
    });
    group._houseToolCalls = callMap;

    renderToolUseGroupElement(group, [...callMap.values()], residentNameForToolCall(call));
    if (!existingGroup) userMessage.after(group);
}

function updateTurnControls() {
    if (stopBtn) {
        const recoveryPending = !activeTurnId && ['busy', 'unknown', 'cancelling'].includes(runtimeRecoveryStatus);
        const recoveryCancelling = recoveryPending && runtimeRecoveryStatus === 'cancelling';
        const unresolvedTurn = Boolean(activeTurnId && activeTurnOutcomeUncertain);
        const ownerReviewBlocked = unresolvedTurn && currentAccessRole === "user";
        stopBtn.hidden = !activeTurnId && !recoveryPending;
        stopBtn.disabled = isCancellingTurn || recoveryCancelling || ownerReviewBlocked || (!activeTurnId && !recoveryPending);
        stopBtn.textContent = unresolvedTurn
            ? (ownerReviewBlocked ? "Owner review required" : "Review required")
            : (recoveryCancelling
                ? "Cancelling…"
                : (isCancellingTurn ? (recoveryPending ? "Checking…" : "Stopping…") : (recoveryPending ? "Cancel prior run" : "Stop")));
        stopBtn.title = unresolvedTurn
            ? (ownerReviewBlocked
                ? "The provider did not confirm cancellation. New prompts remain blocked until a House owner reviews the provider outcome."
                : "House has closed the local turn, but the provider did not confirm that generation stopped. Select to pause the resident and open its Recovery panel; do not send another prompt until the provider outcome is reviewed.")
            : (recoveryCancelling
                ? "A runtime recovery cancellation is already in progress."
                : (recoveryPending
                    ? "Checks whether the previous runtime operation is still active and, if so, requests cancellation. It may finish on its own."
                    : "Stop the active House conversation turn."));
    }
}

async function openStoppedTurnRecovery() {
    const residentId = selectedResidentId;
    if (!residentId || currentAccessRole === "user") return;
    try {
        const lifecycle = residentLifecycleStates.get(residentId) || {};
        const residentPaused = lifecycle.owner_paused === true || lifecycle.system_paused === true;
        if (!residentPaused) {
            const confirmed = window.confirm(
                "House has stopped processing the local turn, but the provider did not confirm that generation stopped. Apply an owner pause and open the provider recovery review? New prompts remain blocked until the outcome is resolved.",
            );
            if (!confirmed) return;
            await controlResidentLifecycle(residentId, "pause");
        }
        await refreshResidentWorkRecovery(residentId);
        residentWorkRecoveryOpen.add(residentId);
        renderResidentList();
        showSystemMessage(
            "The resident is held by House. Review the provider operation in the Recovery panel on the resident card. Do not send another prompt until the provider outcome has been reconciled.",
        );
    } catch (error) {
        showSystemMessage(`Could not open provider recovery: ${error.message}`);
    }
}

async function syncRuntimeRecovery(residentId = selectedResidentId) {
    if (!residentId || currentAccessRole === "user") return;
    try {
        const response = await apiFetch(
            `${API_BASE_URL}/residents/${encodeURIComponent(residentId)}/runtime-recovery`,
            { cache: "no-store" }
        );
        const result = await response.json();
        if (!response.ok || !result.success) return;
        if (residentId !== selectedResidentId) return;
        runtimeRecoveryStatus = result.data?.available
            ? (result.data.status || 'unknown')
            : 'none';
        updateTurnControls();
    } catch (error) {
        console.warn("Runtime recovery status unavailable:", error.message);
    }
}

function setResidentThinking(active, activity = "thinking") {
    const resident = residents.find(item => item.id === selectedResidentId);
    const residentName = resident?.name || "The resident";
    const residentPossessive = resident?.name ? `${resident.name}'s` : "the resident's";
    const labels = {
        thinking: `${residentName} is thinking...`,
        responding: `${residentName} is forming a response...`,
        preparing_resident_runtime: `Preparing ${residentPossessive} runtime...`,
        preparing_context: `Preparing ${residentPossessive} conversation context...`,
        waiting_for_resident_slot: `Waiting for ${residentPossessive} turn...`,
        waiting_for_model_slot: "Waiting for an inference slot...",
        model_slot_acquired: `Inference slot acquired; starting ${residentName}...`,
        model_processing: `${residentName} is processing the request...`,
        model_thinking: `${residentName} is thinking; private reasoning is hidden...`,
        requested: `${residentName} requested a House capability...`,
        awaiting_approval: "Waiting for your tool approval...",
        executing: `${residentName} is using a House capability...`,
        succeeded: `Tool completed; ${residentName} is continuing...`,
        failed: `Tool failed; ${residentName} is continuing...`,
        not_executed: "The requested capability was not executed...",
        uncertain: "The capability outcome is uncertain...",
    };
    const labelText = labels[activity] || labels.thinking;
    let indicator = chatContainer.querySelector(".resident-thinking");
    if (active && chatContainer.querySelector(".live-stream-message")) {
        indicator?.remove();
        return;
    }
    if (active && !indicator) {
        indicator = document.createElement("div");
        indicator.className = "resident-thinking";
        indicator.setAttribute("role", "status");
        indicator.setAttribute("aria-live", "polite");
        indicator.innerHTML = '<span class="thinking-dots" aria-hidden="true"><span></span><span></span><span></span></span><span class="resident-thinking-label"></span><span class="resident-thinking-elapsed" aria-live="off" hidden></span>';
        indicator.querySelector(".resident-thinking-label").textContent = labelText;
        chatContainer.appendChild(indicator);
        scrollToBottom();
    } else if (active && indicator) {
        const label = indicator.querySelector(".resident-thinking-label");
        if (label && label.textContent !== labelText) label.textContent = labelText;
    } else if (!active && indicator && !sendingResidentIds.has(selectedResidentId)) {
        indicator.remove();
        return;
    }

    if (active && indicator) {
        const messageId = activeTurnMessageByResident.get(selectedResidentId);
        if (messageId) {
            indicator.dataset.userMessageId = messageId;
            updateTurnElapsedDisplay(messageId);
        } else {
            delete indicator.dataset.userMessageId;
        }
    }
}

function showEmptyState(text) {
    chatContainer.innerHTML = "";
    const emptyState = document.createElement("div");
    emptyState.className = "chat-empty-state";
    emptyState.textContent = text;
    emptyState.style.cssText = "padding: 32px 20px; text-align: center; color: #888;";
    chatContainer.appendChild(emptyState);
}

/**
 * Show a system message in the chat
 */
function showSystemMessage(text) {
    chatContainer.querySelector(".chat-empty-state")?.remove();
    const messageDiv = document.createElement("div");
    messageDiv.className = "message system";
    messageDiv.textContent = text;
    chatContainer.appendChild(messageDiv);
    scrollToBottom();
}

/**
 * Surface provider-side outcome uncertainty without claiming backend cancellation.
 * House's local turn is terminal once the runtime unwinds, but the provider may
 * not acknowledge cancellation. The owner must review before continuing.
 */
function turnOutcomeNotice(turn) {
    const detail = turn.status === "interrupted"
        ? "House has stopped processing this turn, but the inference provider did not confirm backend cancellation. Treat the provider outcome as uncertain; review the interrupted work before continuing."
        : "The resident's turn is unresolved. The runtime may still be working; do not resend this message until the turn is checked.";
    return `${detail} Runtime detail: ${turn.error}`;
}

function showUncertainTurnNotice(turn) {
    if (!turn || !["running", "interrupted"].includes(turn.status) || !turn.error) return;
    const stream = restoreDurableTurnStream(
        turn,
        turn.resident_id || selectedResidentId,
        turn.conversation_id || activeConversationId,
    );
    if (!stream) return;
    stream.error = turn.error;
    stream.outcomeNotice = turnOutcomeNotice(turn);
    renderLiveStream(stream);
}


/**
 * Send a message to the selected resident
 */
async function interjectActiveWorkRun() {
    if (!selectedResidentId || !isResidentActive(selectedResidentId)) return;
    const residentId = selectedResidentId;
    interjectBtn.disabled = true;
    let pendingMessageId = null;
    try {
        // User accounts cannot inspect owner-only work-run controls. They can
        // still interject into the active conversation using their own grant.
        if (currentAccessRole !== "user") {
            const runsResponse = await apiFetch(
                `${API_BASE_URL}/residents/${encodeURIComponent(residentId)}/work-runs?limit=20`,
                { cache: "no-store" },
            );
            const runsResult = await runsResponse.json();
            if (!runsResponse.ok || !runsResult.success) {
                throw new Error(runsResult.error || "Could not inspect long-running work");
            }
            const run = (runsResult.data?.runs || []).find(item =>
                ["queued", "running", "paused"].includes(item.status),
            );
            if (run) {
                const content = window.prompt(
                    "Send guidance to the active long-running task. It will be incorporated after the current bounded slice finishes (up to 2000 characters):",
                    "",
                );
                if (content === null || !content.trim()) return;
                const response = await apiFetch(
                    `${API_BASE_URL}/residents/${encodeURIComponent(residentId)}/work-runs/${encodeURIComponent(run.id)}/interjections`,
                    {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ content: content.trim() }),
                    },
                );
                const result = await response.json();
                if (!response.ok || !result.success) {
                    throw new Error(result.error || "Could not queue interjection");
                }
                showSystemMessage(run.status === "paused"
                    ? "Interjection queued. This work run is paused; your guidance will be delivered after you resume it."
                    : "Interjection queued. The current work slice will finish; your guidance will be delivered at the next work-run boundary.");
                return;
            }
        }

        const conversationId = activeConversationId;
        const targetResidentId = conversationTargetSelect?.value || residentId;
        const activeConversationStream = Array.from(liveTurnStreams.values()).find(stream =>
            stream.residentId === targetResidentId &&
            stream.conversationId === conversationId &&
            stream.active
        );
        const precedingTurnId = activeConversationStream?.turnId ||
            (targetResidentId === residentId ? activeTurnId : null);
        if (!conversationId || !precedingTurnId) {
            showSystemMessage("There is no active conversation turn or long-running task to interject into.");
            return;
        }
        if (!isResidentActive(targetResidentId)) {
            throw new Error("The selected conversation resident is not active.");
        }
        const content = window.prompt(
            "Send guidance to the active conversation. House will park the response at its next safe inference boundary; the current provider request and any already-started tool batch must finish first (up to 2000 characters):",
            "",
        );
        if (content === null || !content.trim()) return;

        const messageId = crypto.randomUUID();
        const source = currentAccessRole === "user" ? "user_interjection" : "owner_interjection";
        const metadata = { source, interjection_after_turn_id: precedingTurnId, optimistic_sender: true };
        const optimisticMessage = {
            id: messageId,
            role: "user",
            content: content.trim(),
            resident_id: targetResidentId,
            conversation_id: conversationId,
            metadata,
            created_at: new Date().toISOString(),
        };
        renderMessage(optimisticMessage);
        pendingMessageId = messageId;
        pendingConversationInterjections.add(messageId);

        const response = await apiFetch(
            `${API_BASE_URL}/conversations/${encodeURIComponent(conversationId)}/messages`,
            {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    id: messageId,
                    idempotency_key: messageId,
                    role: "user",
                    content: content.trim(),
                    target_resident_id: targetResidentId,
                    metadata,
                }),
            },
        );
        const result = await response.json();
        if (!response.ok || !result.success) {
            pendingConversationInterjections.delete(messageId);
            pendingMessageId = null;
            chatContainer.querySelector(`[data-message-id="${CSS.escape(messageId)}"]`)?.remove();
            throw new Error(result.error || `Could not submit interjection (${response.status})`);
        }
        if (result.data?.turn) applyHouseTurnTiming(result.data.turn);
        if (result.data?.user_message) renderMessage(result.data.user_message);
        if (pendingConversationInterjections.delete(messageId)) {
            showSystemMessage("Interjection accepted. House will deliver it at the next safe response boundary.");
        }
        pendingMessageId = null;
    } catch (error) {
        if (pendingMessageId) {
            pendingConversationInterjections.delete(pendingMessageId);
            showSystemMessage(`Could not confirm the interjection: ${error.message}. Refresh the conversation before resending it.`);
        } else {
            showSystemMessage(`Could not interject: ${error.message}`);
        }
    } finally {
        interjectBtn.disabled = pendingConversationInterjections.size > 0;
    }
}

async function sendMessage() {
    const text = messageInput.value.trim();
    const selectedFiles = Array.from(imageInput?.files || []);
    if ((!text && selectedFiles.length === 0) || !selectedResidentId || !isResidentActive(selectedResidentId) ||
        isResidentLoading(selectedResidentId) || sendingResidentIds.has(selectedResidentId)) return;

    const targetResidentId = conversationTargetSelect?.value || selectedResidentId;
    if (!isResidentActive(targetResidentId) || isResidentLoading(targetResidentId) || sendingResidentIds.has(targetResidentId)) return;
    let imageDataUrls = [];
    try {
        if (selectedFiles.length > 4) throw new Error("Attach no more than four images per message.");
        for (const file of selectedFiles) {
            if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 6 * 1024 * 1024) {
                throw new Error("Images must be JPEG, PNG, or WebP files no larger than 6 MiB each.");
            }
        }
        const totalBytes = selectedFiles.reduce((sum, file) => sum + file.size, 0);
        if (totalBytes > 8 * 1024 * 1024) throw new Error("Combined image size must not exceed 8 MiB.");
        imageDataUrls = await Promise.all(selectedFiles.map(file => new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = () => reject(new Error(`Could not read ${file.name}.`));
            reader.readAsDataURL(file);
        })));
    } catch (error) {
        showSystemMessage(error.message);
        return;
    }

    // Freeze the recipient and conversation for this turn. Changing residents
    // while the request is in flight must never retarget or misrender the reply.
    const selectionRevision = residentSelectionRevision;
    let targetConversationId = activeConversationId;
    sendingResidentIds.add(targetResidentId);
    updateSendButton();

    const promptStartedAt = Date.now();
    const optimisticMessage = {
        id: crypto.randomUUID(),
        role: "user",
        content: text || `📷 ${selectedFiles.length} image${selectedFiles.length === 1 ? "" : "s"} attached`,
        resident_id: targetResidentId,
        conversation_id: targetConversationId,
        metadata: { optimistic_sender: true },
        created_at: new Date(promptStartedAt).toISOString()
    };
    renderMessage(optimisticMessage);
    const optimisticElement = chatContainer.lastElementChild;
    messageInput.value = "";
    if (imageInput) imageInput.value = "";
    if (attachImageBtn) attachImageBtn.textContent = "Attach image";
    messageInput.style.height = "auto";
    messageInput.style.overflowY = "hidden";

    // The indicator is also driven by shared House turn state in other clients.
    setResidentThinking(true);

    try {
        if (!targetConversationId) {
            const convResponse = await apiFetch(`${API_BASE_URL}/conversations`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    resident_id: targetResidentId,
                    summary: (text || "Image conversation").substring(0, 50)
                })
            });
            const convResult = await convResponse.json();
            if (!convResponse.ok || !convResult.success) {
                throw new Error(convResult.error || `Failed to create conversation: ${convResponse.status}`);
            }
            targetConversationId = convResult.data.id;
            if (selectionRevision === residentSelectionRevision) {
                activeConversationId = targetConversationId;
                rememberConversationSelection(selectedResidentId, targetConversationId);
            }
        }

        // Complete the lease acquisition before the owner message enters
        // House's resident FIFO, so the scheduler sees human attention first.
        // A tab that navigated away while a new thread was being created must
        // not resurrect engagement for the conversation it no longer displays.
        if (selectionRevision === residentSelectionRevision &&
            activeConversationId === targetConversationId) {
            await syncHumanInteractionTarget(targetResidentId, targetConversationId);
            await setHumanInteractionEngaged(true);
            await setHumanInteractionPageActive();
        }
        const response = await apiFetch(`${API_BASE_URL}/conversations/${targetConversationId}/messages`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                id: optimisticMessage.id,
                idempotency_key: optimisticMessage.id,
                role: "user",
                content: text || "Please inspect the attached image.",
                target_resident_id: targetResidentId,
                ...(imageDataUrls.length ? { images: imageDataUrls } : {}),
            })
        });
        const result = await response.json();
        if (!response.ok || !result.success) {
            if (result.code === "PROVIDER_OUTCOME_UNCERTAIN") {
                optimisticElement?.remove();
                showSystemMessage(result.error || "This resident has an unresolved provider outcome. An owner must review it before another prompt can be sent.");
                return;
            }
            throw new Error(result.error || `House could not accept the message: ${response.status}`);
        }

        // The backend routes by the canonical conversation owner. Only update
        // this visible pane if the user is still viewing the originating resident.
        if (selectionRevision !== residentSelectionRevision) return;
        const turn = result.data || {};
        const canonicalTurn = turn.turn || null;
        if (canonicalTurn) applyHouseTurnTiming(canonicalTurn);
        const turnStatus = turn.status || canonicalTurn?.status || "unknown";
        activeTurnId = turnStatus === "running"
            ? (canonicalTurn?.id || turn.id || optimisticMessage.id)
            : null;
        activeTurnOutcomeUncertain = Boolean(activeTurnId && (turn.outcome_uncertain || turn.error || canonicalTurn?.error));
        updateTurnControls();
        setResidentThinking(
            turnStatus === "running",
            liveResidentActivity.get(targetResidentId) || "thinking"
        );
        optimisticElement?.remove();
        if (turn.user_message) renderMessage(turn.user_message);
        if (turn.assistant_message) renderMessage(turn.assistant_message);
        if (["running", "interrupted"].includes(turnStatus) &&
            (turn.outcome_uncertain || turn.error || canonicalTurn?.error)) {
            showUncertainTurnNotice({
                ...(canonicalTurn || {}),
                ...turn,
                id: canonicalTurn?.id || turn.id || optimisticMessage.id,
                status: turnStatus,
                error: turn.error || canonicalTurn?.error,
            });
        } else if (turnStatus === "cancelled") {
            showSystemMessage("The resident's response was stopped.");
        } else if (turnStatus === "failed") {
            showSystemMessage(`Your message is saved, but the resident could not complete the turn: ${turn.error || canonicalTurn?.error || "Unknown runtime error"}`);
        } else if (turnStatus === "stored") {
            showSystemMessage(turn.error || "Your message is saved in The House. The resident runtime is not currently available.");
        } else if (!turn.assistant_message && turnStatus !== "running") {
            showSystemMessage("Your message is saved. The resident has not returned a reply yet.");
        }
        if (conversations.length === 0) await loadConversations(targetResidentId, selectionRevision);
    } catch (error) {
        if (selectionRevision === residentSelectionRevision && !activeTurnId) setResidentThinking(false);
        if (selectionRevision !== residentSelectionRevision) return;
        console.error("Error sending message:", error);
        showSystemMessage(`Could not confirm the turn: ${error.message}. Refresh this conversation before retrying to avoid sending it twice.`);
    } finally {
        sendingResidentIds.delete(targetResidentId);
        maybeReloadForClientUpdate();
        if (selectionRevision === residentSelectionRevision && !activeTurnId) setResidentThinking(false);
        updateSendButton();
        await syncRuntimeRecovery(targetResidentId);
        if (selectionRevision === residentSelectionRevision) await loadInferenceUsage(targetResidentId);
        updateTurnControls();
        messageInput.focus();
    }
}

async function cancelActiveTurn() {
    if (isCancellingTurn) return;
    if (activeTurnId && activeTurnOutcomeUncertain) {
        await openStoppedTurnRecovery();
        return;
    }
    const recovering = !activeTurnId && ['busy', 'unknown'].includes(runtimeRecoveryStatus);
    if (recovering) {
        const residentId = selectedResidentId;
        if (!residentId) return;
        const confirmed = window.confirm("The previous runtime operation may still be working and could finish on its own. House will check its current state and, if it is still active, request cancellation. Continue?");
        if (!confirmed) return;
        isCancellingTurn = true;
        updateTurnControls();
        try {
            const response = await apiFetch(
                `${API_BASE_URL}/residents/${encodeURIComponent(residentId)}/runtime-recovery/cancel`,
                { method: "POST" }
            );
            const result = await response.json();
            if (!response.ok || !result.success) throw new Error(result.error || `Recovery was not confirmed: ${response.status}`);
            runtimeRecoveryStatus = 'none';
            showSystemMessage(result.data?.recovered
                ? "The runtime operation had already finished. You can try messaging the resident again."
                : "The previous runtime operation was cancelled and the runtime is idle. You can try messaging the resident again.");
            await syncConversationState();
        } catch (error) {
            console.error("Could not recover resident runtime:", error);
            showSystemMessage(`Could not recover the resident runtime: ${error.message}`);
            await syncRuntimeRecovery(residentId);
        } finally {
            isCancellingTurn = false;
            updateTurnControls();
        }
        return;
    }
    if (!activeConversationId || !activeTurnId) return;
    const conversationId = activeConversationId;
    const turnId = activeTurnId;
    isCancellingTurn = true;
    updateTurnControls();
    try {
        const response = await apiFetch(
            `${API_BASE_URL}/conversations/${encodeURIComponent(conversationId)}/turns/${encodeURIComponent(turnId)}/cancel`,
            { method: "POST" }
        );
        const result = await response.json();
        if (!response.ok || !result.success) {
            throw new Error(result.error || `House could not stop the turn: ${response.status}`);
        }
        activeTurnId = null;
        activeTurnOutcomeUncertain = false;
        if (result.data?.outcome_uncertain) {
            showSystemMessage(currentAccessRole === "user"
                ? "House stopped the local response, but Ollama did not confirm that backend generation stopped. The resident is paused and new prompts are blocked until an owner reviews the provider outcome in Admin → Recovery."
                : "House stopped the local response, but the provider did not confirm that backend generation stopped. The resident is paused; review the provider outcome in the resident Recovery panel before sending another prompt.");
            if (currentAccessRole !== "user") {
                await Promise.all([
                    refreshResidentWorkRecovery(selectedResidentId).catch(error =>
                        console.warn("Provider recovery refresh failed:", error.message)),
                    refreshResidentLifecycles().catch(error =>
                        console.warn("Resident lifecycle refresh failed:", error.message)),
                ]);
                residentWorkRecoveryOpen.add(selectedResidentId);
                renderResidentList();
            }
        } else {
            showSystemMessage("The resident's response was stopped.");
        }
        updateTurnControls();
        maybeReloadForClientUpdate();
        await syncConversationState();
    } catch (error) {
        console.error("Could not cancel resident turn:", error);
        showSystemMessage(`Could not stop the resident's response: ${error.message}`);
    } finally {
        isCancellingTurn = false;
        updateTurnControls();
    }
}

/**
 * Follow new activity only while the reader is already at the bottom.
 * Scrolling upward opts out until the reader explicitly returns.
 */
const CHAT_BOTTOM_THRESHOLD_PX = 72;
let chatFollowsBottom = true;

function isChatNearBottom() {
    return chatContainer.scrollHeight - chatContainer.scrollTop - chatContainer.clientHeight <= CHAT_BOTTOM_THRESHOLD_PX;
}

function updateBackToBottomButton() {
    const button = document.getElementById("backToBottomBtn");
    if (!button) return;
    const hasOverflow = chatContainer.scrollHeight > chatContainer.clientHeight + 8;
    button.hidden = !hasOverflow || isChatNearBottom();
}

chatContainer.addEventListener("scroll", () => {
    chatFollowsBottom = isChatNearBottom();
    updateBackToBottomButton();
}, { passive: true });

function scrollToBottom({ force = false } = {}) {
    if (!force && !chatFollowsBottom) {
        updateBackToBottomButton();
        return;
    }
    chatFollowsBottom = true;
    chatContainer.scrollTop = chatContainer.scrollHeight;
    requestAnimationFrame(updateBackToBottomButton);
}

function resetChatScrollFollow() {
    chatFollowsBottom = true;
    scrollToBottom({ force: true });
}

document.getElementById("backToBottomBtn")?.addEventListener("click", () => {
    scrollToBottom({ force: true });
});

/**
 * Live assistant text is rendered from normalized House content events and
 * recoverable server checkpoints. Canonical messages replace it on completion.
 */
/**
 * Live assistant text is rendered from normalized House content events and
 * recoverable server checkpoints. Canonical messages replace it on completion.
 */
const liveTurnStreams = new Map();
const pendingConversationInterjections = new Set();

function getOrCreateLiveStream(payload) {
    if (!payload || typeof payload.turn_id !== "string" ||
        typeof payload.resident_id !== "string" ||
        typeof payload.conversation_id !== "string") return null;
    let stream = liveTurnStreams.get(payload.turn_id);
    if (!stream) {
        stream = {
            turnId: payload.turn_id,
            residentId: payload.resident_id,
            conversationId: payload.conversation_id,
            userMessageId: payload.data?.user_message?.id || payload.user_message_id || null,
            text: "",
            statusLabel: "Thinking…",
            active: true,
            terminalStatus: null,
            lastSequence: 0,
            segments: [""],
            elements: [],
            toolNotices: [],
            pendingSegmentBreak: false,
            cleanupTimer: null,
            renderFrame: null,
        };
        liveTurnStreams.set(payload.turn_id, stream);
    }
    if (stream.residentId !== payload.resident_id ||
        stream.conversationId !== payload.conversation_id) return null;
    const userMessageId = payload.data?.user_message?.id || payload.user_message_id;
    if (typeof userMessageId === "string" && userMessageId) stream.userMessageId = userMessageId;
    return stream;
}

function renderLiveStream(stream) {
    if (!stream || stream.residentId !== selectedResidentId ||
        stream.conversationId !== activeConversationId) return;
    stream.snapshotRenderPending = false;
    if (stream.renderFrame !== null && stream.renderFrame !== undefined) return;
    stream.renderFrame = window.requestAnimationFrame(() => {
        stream.renderFrame = null;
        renderLiveStreamNow(stream);
    });
}

function renderLiveStreamNow(stream) {
    if (!stream || stream.residentId !== selectedResidentId ||
        stream.conversationId !== activeConversationId) return;
    // A single House turn can contain several assistant text segments separated
    // by tool calls. Keep those segments in distinct bubbles instead of
    // concatenating text from before and after a tool invocation.
    chatContainer.querySelector(".resident-thinking")?.remove();
    chatContainer.querySelector(".chat-empty-state")?.remove();

    if (!Array.isArray(stream.segments) || !stream.segments.length) {
        stream.segments = [stream.text || ""];
    }
    if (!Array.isArray(stream.elements)) stream.elements = [];
    if (!Array.isArray(stream.toolNotices)) stream.toolNotices = [];

    // Keep all tool calls from this turn in one expandable group. Its position
    // follows the segment that preceded the most recently created tool call.
    const residentName = residentNameForToolCall(stream.residentId);
    const notices = Array.isArray(stream.toolNotices) ? [...stream.toolNotices] : [];
    const lastToolSegmentIndex = notices.length
        ? Math.min(
            stream.segments.length - 1,
            Math.max(0, ...notices.map(item =>
                Number.isInteger(item.afterSegmentIndex) ? item.afterSegmentIndex : stream.segments.length - 1
            ))
        )
        : -1;
    const toolCalls = notices.map((notice, index) => ({
        call_id: notice.callId || `live-tool-${index + 1}`,
        turn_id: stream.turnId,
        capability: notice.capability,
        display_target: notice.displayTarget,
        status: notice.status,
        error: notice.error || null,
        _houseOrder: index,
    }));
    const items = [];
    stream.segments.forEach((segment, index) => {
        items.push({ kind: "assistant", index, text: segment });
        if (toolCalls.length && index === lastToolSegmentIndex) {
            items.push({ kind: "tool-group", calls: toolCalls });
        }
    });

    while (stream.elements.length > items.length) stream.elements.pop()?.remove();
    items.forEach((item, itemIndex) => {
        const expectedTag = item.kind === "tool-group" ? "DETAILS" : "DIV";
        let message = stream.elements[itemIndex];
        if (message && message.tagName !== expectedTag) {
            message.remove();
            message = null;
        }
        if (!message) {
            message = document.createElement(item.kind === "tool-group" ? "details" : "div");
            stream.elements[itemIndex] = message;
            if (item.kind === "assistant") {
                message.className = "message assistant live-stream-message";
                message.dataset.streamTurnId = stream.turnId;
                if (stream.userMessageId) message.dataset.streamUserMessageId = stream.userMessageId;
                message.setAttribute("aria-live", "polite");
                message.setAttribute("aria-atomic", "false");
                const speaker = document.createElement("div");
                speaker.className = "message-speaker";
                speaker.textContent = residents.find(item => item.id === stream.residentId)?.name ||
                    residents.find(item => item.id === selectedResidentId)?.name || "Resident";
                const content = document.createElement("div");
                content.className = "message-content";
                const status = document.createElement("div");
                status.className = "live-message-status";
                const statusLabel = document.createElement("span");
                statusLabel.className = "live-message-status-label";
                const elapsedLabel = document.createElement("span");
                elapsedLabel.className = "live-message-elapsed";
                elapsedLabel.setAttribute("aria-live", "off");
                elapsedLabel.hidden = true;
                status.append(statusLabel, elapsedLabel);
                const detail = document.createElement("div");
                detail.className = "live-message-detail";
                message.append(speaker, content, status, detail);
            }
        }
        if (stream.userMessageId && message.dataset.streamUserMessageId !== stream.userMessageId) {
            message.dataset.streamUserMessageId = stream.userMessageId;
        }
        const messageTitle = stream.error || "";
        if (message.title !== messageTitle) message.title = messageTitle;
        const nextClassName = item.kind === "tool-group"
            ? "message system tool-use-notice live-tool-notice"
            : "message assistant live-stream-message";
        if (message.className !== nextClassName) message.className = nextClassName;
        if (message.dataset.streamTurnId !== stream.turnId) message.dataset.streamTurnId = stream.turnId;
        if (item.kind === "tool-group") {
            message.classList.add("tool-use-group");
            renderToolUseGroupElement(message, item.calls, residentName);
        } else {
            message.classList.remove("tool-use-group");
            delete message.dataset.toolCallId;
            delete message.dataset.toolTurnId;
            const content = message.querySelector(".message-content");
            const status = message.querySelector(".live-message-status");
            const detail = message.querySelector(".live-message-detail");
            if (content) {
                const renderMode = stream.active ? "plain" : "markdown";
                if (message._houseRenderedText !== item.text || message.dataset.renderMode !== renderMode) {
                    if (renderMode === "plain") {
                        let textNode = message._houseLiveTextNode;
                        if (!textNode || textNode.parentNode !== content ||
                            content.childNodes.length !== 1 || content.firstChild !== textNode) {
                            textNode = document.createTextNode(item.text);
                            content.replaceChildren(textNode);
                            message._houseLiveTextNode = textNode;
                        } else {
                            textNode.data = item.text;
                        }
                        message.dataset.renderMode = "plain";
                    } else {
                        renderMarkdown(content, item.text);
                        message._houseLiveTextNode = null;
                        message.dataset.renderMode = "markdown";
                    }
                    message._houseRenderedText = item.text;
                }
            }
            const isLatest = item.index === stream.segments.length - 1;
            if (status) {
                const statusLabel = status.querySelector(".live-message-status-label");
                const elapsedLabel = status.querySelector(".live-message-elapsed");
                if (statusLabel && statusLabel.textContent !== (isLatest ? stream.statusLabel : "")) {
                    statusLabel.textContent = isLatest ? stream.statusLabel : "";
                }
                const userMessageId = stream.userMessageId || "";
                if (status.dataset.userMessageId !== userMessageId) status.dataset.userMessageId = userMessageId;
                const timerState = stream.userMessageId
                    ? turnTimingsByUserMessage.get(stream.userMessageId) : null;
                if (elapsedLabel) {
                    const elapsedText = timerState
                        ? `Elapsed ${formatPromptElapsedDuration(timerState.elapsed_ms)}`
                        : "";
                    if (elapsedLabel.textContent !== elapsedText) elapsedLabel.textContent = elapsedText;
                    const elapsedHidden = !isLatest || !timerState || Boolean(timerState.finished_at);
                    if (elapsedLabel.hidden !== elapsedHidden) elapsedLabel.hidden = elapsedHidden;
                }
                const statusHidden = !isLatest;
                if (status.hidden !== statusHidden) status.hidden = statusHidden;
                if (timerState?.finished_at) pinHouseTurnElapsed(timerState);
            }
            if (detail) {
                const detailText = isLatest ? (stream.outcomeNotice || "") : "";
                if (detail.textContent !== detailText) detail.textContent = detailText;
                const detailHidden = !isLatest || !stream.outcomeNotice;
                if (detail.hidden !== detailHidden) detail.hidden = detailHidden;
            }
        }
    });

    // Keep this turn's assistant/tool segments after their originating user
    // message and before the next user message, independent of SSE timing.
    const anchor = stream.userMessageId
        ? [...chatContainer.querySelectorAll(".message.user[data-message-id]")]
            .find(element => element.dataset.messageId === stream.userMessageId)
        : null;
    if (anchor) {
        let nextUserMessage = anchor.nextElementSibling;
        while (nextUserMessage &&
            !(nextUserMessage.classList.contains("user") && nextUserMessage.dataset.messageId)) {
            nextUserMessage = nextUserMessage.nextElementSibling;
        }
        let cursor = anchor.nextElementSibling;
        // Other chat UI nodes may sit between the prompt and this turn's
        // transient bubbles. Preserve their existing order without moving
        // already-placed bubbles on every streaming delta.
        const alreadyInOrder = stream.elements.every(element => {
            while (cursor && cursor !== nextUserMessage && cursor !== element) {
                cursor = cursor.nextElementSibling;
            }
            if (cursor !== element) return false;
            cursor = cursor.nextElementSibling;
            return true;
        });
        if (!alreadyInOrder) {
            for (const element of stream.elements) chatContainer.insertBefore(element, nextUserMessage);
        }
    } else {
        // A tool/content event may arrive after reconnect before the browser
        // has reloaded the missed turn.started event. Keep it detached until
        // the canonical prompt is available; renderMessage will retry placement.
        for (const element of stream.elements) {
            if (element.parentElement === chatContainer) element.remove();
        }
    }
    scrollToBottom();
}

function renderActiveStreamsForResident(residentId, { changedOnly = false } = {}) {
    for (const stream of liveTurnStreams.values()) {
        if (stream.residentId !== residentId ||
            stream.conversationId !== activeConversationId ||
            !(stream.active || stream.text || stream.outcomeNotice)) continue;
        if (changedOnly && !stream.snapshotRenderPending) continue;
        renderLiveStream(stream);
    }
}

/**
 * Restore the server-persisted stream checkpoint into the transient live bubble.
 * Sequence comparison prevents a slower snapshot response from overwriting
 * newer deltas that arrived over SSE while the request was in flight.
 */
function restoreDurableTurnStream(turn, residentId, conversationId = activeConversationId) {
    if (!turn || typeof turn.id !== "string") return null;
    const existingStream = liveTurnStreams.get(turn.id) || null;
    const previousView = existingStream ? {
        text: existingStream.text,
        userMessageId: existingStream.userMessageId,
        active: existingStream.active,
        terminalStatus: existingStream.terminalStatus,
        statusLabel: existingStream.statusLabel,
        error: existingStream.error,
        outcomeNotice: existingStream.outcomeNotice,
    } : null;
    applyHouseTurnTiming(turn);
    const stream = getOrCreateLiveStream({
        turn_id: turn.id,
        resident_id: residentId,
        conversation_id: turn.conversation_id || conversationId,
        user_message_id: turn.user_message_id || null,
    });
    if (!stream) return null;

    const sequence = Number(turn.stream_sequence) || 0;
    const checkpointText = typeof turn.stream_content === "string" ? turn.stream_content : "";
    if (sequence > stream.lastSequence || (!stream.text && checkpointText)) {
        if (checkpointText.startsWith(stream.text) && Array.isArray(stream.segments) && stream.segments.length) {
            // Preserve already observed tool boundaries when a newer durable
            // checkpoint merely extends the text received over SSE.
            stream.segments[stream.segments.length - 1] += checkpointText.slice(stream.text.length);
        } else {
            // If the checkpoint cannot be reconciled with the visible prefix,
            // prefer the canonical text over potentially incomplete segments.
            stream.segments = [checkpointText];
        }
        stream.text = checkpointText;
        stream.pendingSegmentBreak = false;
        stream.lastSequence = sequence;
    }

    const active = ["pending", "running"].includes(turn.status);
    const terminalAlreadyObserved = ["completed", "failed", "cancelled", "interrupted"]
        .includes(stream.terminalStatus);
    if (active && !terminalAlreadyObserved) {
        stream.active = true;
        if (turn.error) {
            stream.terminalStatus = "uncertain";
            stream.statusLabel = "Turn outcome uncertain · partial output preserved";
        } else if (!stream.text) {
            stream.statusLabel = "Thinking…";
        } else if (["Thinking…", "Restoring saved live output…"].includes(stream.statusLabel)) {
            stream.statusLabel = "Resuming live response…";
        }
    } else if (active) {
        // A slower snapshot must not resurrect a turn that this browser has
        // already observed reaching a terminal state.
        stream.active = false;
    } else {
        stream.active = false;
        stream.terminalStatus = turn.status;
        stream.statusLabel = ({
            interrupted: turn.outcome_uncertain
                ? "Response interrupted · provider outcome uncertain · partial output preserved"
                : "Response interrupted · partial output preserved",
            failed: "Response failed · partial output preserved",
            cancelled: "Response stopped · partial output preserved",
        })[turn.status] || "Partial response preserved";
    }
    if (turn.error && ["running", "interrupted"].includes(turn.status)) {
        stream.error = turn.error;
        stream.outcomeNotice = turnOutcomeNotice(turn);
    } else {
        stream.outcomeNotice = "";
        if (!turn.error) stream.error = null;
    }
    const viewChanged = !previousView ||
        previousView.text !== stream.text ||
        previousView.userMessageId !== stream.userMessageId ||
        previousView.active !== stream.active ||
        previousView.terminalStatus !== stream.terminalStatus ||
        previousView.statusLabel !== stream.statusLabel ||
        previousView.error !== stream.error ||
        previousView.outcomeNotice !== stream.outcomeNotice;
    if (viewChanged) stream.snapshotRenderPending = true;
    return stream;
}

function restoreConversationStreamCheckpoints(state, residentId) {
    for (const turn of state?.active_turns || []) {
        restoreDurableTurnStream(turn, residentId);
    }
    for (const turn of state?.partial_turns || []) {
        restoreDurableTurnStream(turn, residentId);
    }
    renderActiveStreamsForResident(residentId, { changedOnly: true });
}

function removeLiveStream(turnId) {
    const stream = liveTurnStreams.get(turnId);
    if (!stream) return;
    if (stream.cleanupTimer) clearTimeout(stream.cleanupTimer);
    if (stream.renderFrame !== null && stream.renderFrame !== undefined) {
        window.cancelAnimationFrame(stream.renderFrame);
        stream.renderFrame = null;
    }
    for (const element of stream.elements || []) element.remove();
    liveTurnStreams.delete(turnId);
}

function reconcileLiveStreamWithMessage(message) {
    if (message?.role !== "assistant" || typeof message.content !== "string") return;
    for (const [turnId, stream] of liveTurnStreams) {
        if (stream.residentId === selectedResidentId &&
            stream.conversationId === activeConversationId &&
            stream.text && stream.text === message.content) {
            removeLiveStream(turnId);
        }
    }
}

/**
 * Canonical House snapshots repair missed/lost SSE terminal events. A running
 * turn keeps its current activity label; absence of a running turn clears stale
 * activity and any transient partial stream for that resident.
 */
function reconcileResidentRuntimeStatus(residentId, activeTurn) {
    if (residentId !== selectedResidentId) return;
    if (activeTurn && ["pending", "running"].includes(activeTurn.status)) {
        activeTurnId = activeTurn.id;
        activeTurnOutcomeUncertain = Boolean(activeTurn.error || activeTurn.outcome_uncertain);
        if (!liveResidentActivity.has(residentId)) liveResidentActivity.set(residentId, "thinking");
        // Rebuild a visible placeholder from canonical active-turn state after
        // a page load or SSE reconnect that missed the original turn.started.
        const stream = restoreDurableTurnStream(activeTurn, residentId, activeConversationId);
        if (stream && !stream.text) stream.statusLabel = "Thinking…";
        return;
    }
    activeTurnId = null;
    activeTurnOutcomeUncertain = false;
    liveResidentActivity.delete(residentId);
    for (const [turnId, stream] of liveTurnStreams) {
        // A completed stream may still be waiting for its canonical message to
        // become visible. Only discard active streams when the snapshot proves
        // the turn is no longer running.
        if (stream.residentId === residentId &&
            stream.conversationId === activeConversationId &&
            stream.active) removeLiveStream(turnId);
    }
}

/**
 * Subscribe to role-scoped House normalized events. Durable conversation snapshots remain
 * canonical; terminal events trigger immediate reconciliation, with a slower
 * periodic refresh as a recovery safety net.
 */
let houseEventSource = null;
const liveResidentActivity = new Map();
let eventStreamHasOpened = false;
let eventAuthProbeInFlight = false;
let lastEventAuthProbeAt = 0;
let terminalSyncTimer = null;
let houseEventCount = 0;
let houseEventLastAt = null;
let houseEventLastType = null;

function setHouseEventStreamStatus(state, detail = "") {
    const indicator = document.getElementById("houseEventStreamStatus");
    if (!indicator) return;
    indicator.dataset.state = state;
    if (state === "connected") {
        indicator.textContent = houseEventCount
            ? `Live updates: connected · ${houseEventCount} events`
            : "Live updates: connected";
    } else if (state === "reconnecting") {
        indicator.textContent = "Live updates: reconnecting…";
    } else if (state === "error") {
        indicator.textContent = "Live updates: unavailable";
    } else {
        indicator.textContent = "Live updates: connecting…";
    }
    const lastEvent = houseEventLastAt
        ? `Last event: ${formatHouseUiTime(houseEventLastAt)} (${houseEventLastType || "unknown"})`
        : "No House events received in this browser session yet.";
    indicator.title = [detail || `Event stream ${state}.`, lastEvent].join("\n");
}

function noteHouseEventReceived(type, event = null) {
    houseEventCount += 1;
    houseEventLastAt = new Date();
    houseEventLastType = type;
    const cursor = event?.lastEventId || (() => {
        try { return JSON.parse(event?.data || "{}")?.stream_cursor; } catch { return null; }
    })();
    if (cursor && /^\d+$/.test(String(cursor))) {
        try { sessionStorage.setItem("houseEventCursor", String(cursor)); } catch {}
    }
    if (houseEventSource?.readyState === EventSource.OPEN) {
        setHouseEventStreamStatus("connected");
    }
}

function connectHouseEventStream() {
    if (houseEventSource) return;
    if (typeof EventSource !== "function") {
        setHouseEventStreamStatus("error", "This browser does not support EventSource.");
        return;
    }
    setHouseEventStreamStatus("connecting");
    let savedCursor = null;
    try { savedCursor = sessionStorage.getItem("houseEventCursor"); } catch {}
    const eventUrl = savedCursor && /^\d+$/.test(savedCursor)
        ? `/api/v1/events?after=${encodeURIComponent(savedCursor)}`
        : "/api/v1/events";
    const source = new EventSource(eventUrl, { withCredentials: true });
    houseEventSource = source;
    const socialWorkspaceEventTypes = [
        "social.contact_request.created",
        "social.contact_request.accepted",
        "social.contact_request.declined",
        "social.message_request.created",
        "social.message_request.accepted",
        "social.message_request.declined",
        "social.contact_request.withdrawn",
        "social.contact_request.expired",
        "social.contact.removed",
        "social.actor.blocked",
        "social.actor.unblocked",
        "social.message_request.withdrawn",
        "social.message_request.expired",
        "social.direct_message.queued",
        "social.direct_message.delivery_status_changed",
        "social.direct_message.created",
    ];
    for (const type of socialWorkspaceEventTypes) {
        source.addEventListener(type, () => {
            if (currentAccessRole === "user") socialWorkspace?.handleSocialEvent(type);
        });
    }

    source.addEventListener("house.replay.reset", event => {
        socialWorkspace?.handleReplayReset();
        noteHouseEventReceived("house.replay.reset", event);
        // The requested cursor aged out of the bounded journal. Reconcile from
        // canonical House state; this is not a turn failure or a restart.
        void syncConversationState();
        if (currentAccessRole !== "user") {
            void refreshResidentLifecycles();
            if (selectedResidentId) void syncRuntimeRecovery(selectedResidentId);
        }
    });

    source.addEventListener("resident.lifecycle.changed", event => {
        let payload;
        try { payload = JSON.parse(event.data); } catch { return; }
        const residentId = payload?.resident_id;
        const lifecycle = payload?.data?.lifecycle;
        if (typeof residentId !== "string" || !lifecycle || typeof lifecycle !== "object") return;
        const previous = residentLifecycleStates.get(residentId) || {};
        residentLifecycleStates.set(residentId, { ...previous, ...lifecycle });
        renderResidentList();
    });

    source.addEventListener("turn.started", event => {
        let payload;
        try { payload = JSON.parse(event.data); } catch { return; }
        if (!payload?.resident_id || !payload?.turn_id) return;
        applyHouseTurnTiming({
            ...(payload.data || {}),
            turn_id: payload.turn_id,
            resident_id: payload.resident_id,
            user_message_id: payload.user_message_id || payload.data?.user_message?.id || null,
        });
        const startedMessageId = payload.data?.user_message?.id;
        if (startedMessageId && pendingConversationInterjections.delete(startedMessageId)) {
            interjectBtn.disabled = pendingConversationInterjections.size > 0;
            if (payload.resident_id === selectedResidentId &&
                payload.conversation_id === activeConversationId) {
                showSystemMessage("Interjection accepted. The prior response has yielded or completed; the resident is receiving your guidance now.");
            }
        }
        updateResidentLiveActivity(payload.resident_id, "thinking");
        if (payload.resident_id !== selectedResidentId ||
            payload.conversation_id !== activeConversationId) return;
        // The canonical user message is included in turn.started so receivers
        // can render it before activity even while history refresh is pending.
        if (payload.data?.user_message) {
            renderMessage(payload.data.user_message);
        }
        liveResidentActivity.set(payload.resident_id, "thinking");
        activeTurnOutcomeUncertain = false;
        // Resolve the turn ID and conversation from canonical House state.
        // Event IDs identify turns, but the selected chat may not be that turn's
        // conversation (for example, a scheduled autonomy turn).
        runtimeRecoveryStatus = "none";
        setResidentThinking(true, "thinking");
        const stream = getOrCreateLiveStream(payload);
        if (stream) {
            stream.statusLabel = "Thinking…";
            renderLiveStream(stream);
        }
        void syncConversationState();
    });

    source.addEventListener("turn.progress", event => {
        let payload;
        try { payload = JSON.parse(event.data); } catch { return; }
        if (!payload?.resident_id) return;
        applyHouseTurnTiming({
            ...(payload.data || {}),
            // The event's status is its progress phase; the durable turn state
            // is supplied separately by House as turn_status.
            status: payload.data?.turn_status || payload.data?.status || "running",
            turn_id: payload.turn_id,
            resident_id: payload.resident_id,
            user_message_id: payload.user_message_id || null,
        });
        const status = payload.data?.status;
        if (payload.data?.timer_tick || !status) return;
        const activity = ({
            waiting_for_resident_slot: "waiting_for_resident_slot",
            waiting_for_model_slot: "waiting_for_model_slot",
            preparing_resident_runtime: "preparing_runtime",
            preparing_context: "preparing_runtime",
        })[status] || "thinking";
        updateResidentLiveActivity(payload.resident_id, activity);
        if (payload.resident_id !== selectedResidentId ||
            payload.conversation_id !== activeConversationId) return;
        const resident = residents.find(item => item.id === payload.resident_id);
        const residentName = resident?.name || "The resident";
        const residentPossessive = resident?.name ? `${resident.name}'s` : "the resident's";
        const labels = {
            preparing_resident_runtime: `Preparing ${residentPossessive} runtime…`,
            preparing_context: `Preparing ${residentPossessive} conversation context…`,
            waiting_for_resident_slot: `Waiting for ${residentPossessive} turn…`,
            waiting_for_model_slot: "Waiting for an inference slot…",
            model_slot_acquired: `Inference slot acquired · starting ${residentName}…`,
            model_processing: `${residentName} is processing…`,
            model_thinking: `${residentName} is thinking · private reasoning hidden…`,
            vision_model_handoff: `Preparing image analysis for ${residentName}…`,
            resident_model_handoff: `${residentName} is consulting a specialist…`,
            resident_model_returned: `Specialist work complete · ${residentName} is continuing…`,
            resident_model_handoff_failed: `Specialist unavailable · ${residentName} is continuing…`,
            vision_analysis_failed: `Image analysis unavailable · ${residentName} is continuing…`,
        };
        const label = labels[status];
        if (!label) return;
        liveResidentActivity.set(payload.resident_id, status);
        setResidentThinking(true, status);
        const stream = getOrCreateLiveStream(payload);
        if (stream) {
            stream.statusLabel = label;
            renderLiveStream(stream);
        }
    });

    source.addEventListener("tool.call.status", event => {
        let payload;
        try { payload = JSON.parse(event.data); } catch { return; }
        if (!payload?.resident_id) return;
        const status = payload.data?.status;
        if (status === "awaiting_approval") updateResidentLiveActivity(payload.resident_id, "awaiting_approval");
        else if (["requested", "executing"].includes(status)) updateResidentLiveActivity(payload.resident_id, "using_tool");
        else if (["succeeded", "failed", "not_executed", "uncertain"].includes(status)) updateResidentLiveActivity(payload.resident_id, "thinking");
        if (payload.resident_id !== selectedResidentId ||
            !["requested", "awaiting_approval", "executing", "succeeded", "failed", "not_executed", "uncertain"].includes(status)) return;
        const stream = getOrCreateLiveStream(payload);
        if (payload.conversation_id === activeConversationId) {
            liveResidentActivity.set(payload.resident_id, status);
            setResidentThinking(true, status);
        }
        if (stream) {
            stream.statusLabel = ({
                requested: "Tool request received…",
                awaiting_approval: "Waiting for your approval…",
                executing: "Using a House capability…",
                succeeded: "Tool finished · Continuing…",
                failed: "Tool failed · Continuing…",
                not_executed: "Tool was not executed…",
                uncertain: "Tool outcome uncertain…",
            })[status] || "Working…";
            // Keep one visible notice per tool call and update it as the call
            // moves through request, approval, execution, and final outcome.
            const capability = payload.data?.capability || "unknown capability";
            const rawTarget = payload.data?.display_target || payload.data?.arguments?.path ||
                payload.data?.arguments?.directory || payload.data?.arguments?.relative_path ||
                payload.data?.arguments?.query || "";
            const target = typeof rawTarget === "string" ? rawTarget.trim().slice(0, 180) : "";
            const callId = String(payload.data?.call_id || payload.data?.tool_call_id || `missing-call-id:${capability}`);
            const notices = stream.toolNotices || (stream.toolNotices = []);
            let notice = notices.find(item => item.callId === callId);
            if (!notice) {
                notice = {
                    callId,
                    capability,
                    displayTarget: target,
                    afterSegmentIndex: Math.max(0, (stream.segments?.length || 1) - 1),
                    status,
                    error: payload.data?.error || null,
                    _houseOrder: notices.length,
                };
                notices.push(notice);
            } else {
                notice.status = status;
                notice.capability = capability || notice.capability;
                notice.displayTarget = target || notice.displayTarget;
                notice.error = payload.data?.error || notice.error || null;
            }
            for (const duplicate of chatContainer.querySelectorAll(".tool-use-group")) {
                if (duplicate.dataset.toolTurnId === stream.turnId &&
                    !duplicate.classList.contains("live-tool-notice")) duplicate.remove();
            }
            // Multiple status updates for one tool call share the same notice
            // and one assistant/tool boundary.
            if (stream.segments?.at(-1)) stream.pendingSegmentBreak = true;
            renderLiveStream(stream);
        }
        if (status === "awaiting_approval") void pollToolApprovalQueue();
    });

    source.addEventListener("assistant.content.delta", event => {
        let payload;
        try { payload = JSON.parse(event.data); } catch { return; }
        const delta = payload?.data?.text;
        if (typeof delta !== "string" || delta.length === 0) return;
        updateResidentLiveActivity(payload.resident_id, "responding");
        const stream = getOrCreateLiveStream(payload);
        if (!stream) return;
        if (Number.isInteger(payload.sequence) && payload.sequence <= stream.lastSequence) return;
        if (Number.isInteger(payload.sequence)) stream.lastSequence = payload.sequence;
        stream.text += delta;
        if (!Array.isArray(stream.segments) || !stream.segments.length) stream.segments = [""];
        if (stream.pendingSegmentBreak && stream.segments.at(-1)) stream.segments.push("");
        stream.pendingSegmentBreak = false;
        stream.segments[stream.segments.length - 1] += delta;
        stream.statusLabel = "Writing…";
        if (payload.resident_id === selectedResidentId &&
            payload.conversation_id === activeConversationId) {
            liveResidentActivity.set(payload.resident_id, "responding");
            setResidentThinking(true, "responding");
            renderLiveStream(stream);
        }
    });

    source.addEventListener("turn.uncertain", event => {
        let payload;
        try { payload = JSON.parse(event.data); } catch { return; }
        applyHouseTurnTiming({
            ...(payload.data || {}),
            turn_id: payload.turn_id,
            resident_id: payload.resident_id,
            user_message_id: payload.user_message_id || null,
        });
        updateResidentLiveActivity(payload.resident_id, "outcome_uncertain");
        showUncertainTurnNotice({
            id: payload.turn_id,
            resident_id: payload.resident_id,
            conversation_id: payload.conversation_id,
            user_message_id: payload.user_message_id || null,
            status: "interrupted",
            outcome_uncertain: true,
            error: payload.data?.error ||
                "The inference provider did not confirm backend cancellation.",
        });
        if (payload.resident_id !== selectedResidentId ||
            payload.conversation_id !== activeConversationId) return;
        liveResidentActivity.delete(payload.resident_id);
        // The local House execution has drained. Provider uncertainty remains
        // in the durable recovery record, not as a still-active Stop control.
        activeTurnId = null;
        activeTurnOutcomeUncertain = false;
        setResidentThinking(false);
        updateTurnControls();
        void syncConversationState();
        if (currentAccessRole !== "user") {
            void Promise.all([
                refreshResidentWorkRecovery(payload.resident_id),
                refreshResidentLifecycles(),
            ]).then(() => {
                residentWorkRecoveryOpen.add(payload.resident_id);
                renderResidentList();
            }).catch(error => console.warn("Provider recovery refresh failed:", error.message));
        }
    });

    for (const type of ["turn.completed", "turn.failed", "turn.cancelled"]) {
        source.addEventListener(type, event => {
            let payload;
            try { payload = JSON.parse(event.data); } catch { return; }
            applyHouseTurnTiming({
                ...(payload.data || {}),
                turn_id: payload.turn_id,
                resident_id: payload.resident_id,
                user_message_id: payload.user_message_id || null,
            });
            liveResidentActivity.delete(payload.resident_id);
            updateResidentLiveActivity(payload.resident_id, null);
            if (payload.resident_id === selectedResidentId &&
                payload.conversation_id === activeConversationId &&
                activeTurnId === payload.turn_id) {
                activeTurnId = null;
                activeTurnOutcomeUncertain = false;
                updateTurnControls();
                setResidentThinking(false);
            }
            const stream = liveTurnStreams.get(payload.turn_id);
            if (type === "turn.completed" && payload.data?.yielded_for_interjection === true) {
                removeLiveStream(payload.turn_id);
            } else if (type !== "turn.completed" && stream?.text) {
                stream.active = false;
                stream.terminalStatus = type === "turn.cancelled" ? "cancelled" : "failed";
                stream.statusLabel = type === "turn.cancelled"
                    ? "Response stopped · partial output preserved"
                    : "Response failed · partial output preserved";
                renderLiveStream(stream);
            } else if (type !== "turn.completed") {
                removeLiveStream(payload.turn_id);
            } else if (stream) {
                stream.active = false;
                stream.terminalStatus = "completed";
                stream.statusLabel = stream.text ? "Finishing response…" : "Finishing…";
                if (payload.resident_id === selectedResidentId &&
                    payload.conversation_id === activeConversationId) renderLiveStream(stream);
                // The adapter emits completion just before House persists the
                // returned assistant message. Give canonical storage time to
                // catch up, then reconcile; never make the transient bubble
                // itself authoritative.
                if (stream.cleanupTimer) clearTimeout(stream.cleanupTimer);
                stream.cleanupTimer = setTimeout(() => removeLiveStream(payload.turn_id), 10_000);
            }
            if (payload.resident_id !== selectedResidentId ||
                payload.conversation_id !== activeConversationId) return;
            // The originating browser receives the final POST result and owns
            // its detailed notice. Other open clients still need a truthful
            // terminal-status signal without treating provider failure as proof
            // that the House turn itself is terminal.
            if (!sendingResidentIds.has(payload.resident_id)) {
                if (type === "turn.failed") {
                    const detail = payload.data?.error;
                    showSystemMessage(detail
                        ? `The resident runtime reported an issue: ${detail}. House is checking the turn outcome.`
                        : "The resident runtime reported an issue. House is checking the turn outcome.");
                } else if (type === "turn.cancelled") {
                    showSystemMessage("The resident's response was stopped in another House window.");
                }
            }
            if (terminalSyncTimer) clearTimeout(terminalSyncTimer);
            terminalSyncTimer = setTimeout(() => {
                terminalSyncTimer = null;
                void syncConversationState();
            }, 300);
            if (type === "turn.completed") {
                // Reflect terminal lifecycle actions such as house_rest as soon
                // as the House-owned turn has been committed.
                if (currentAccessRole !== "user") void refreshResidentLifecycles();
            }
            if (type === "turn.completed" && stream) {
                setTimeout(() => {
                    if (liveTurnStreams.has(payload.turn_id) && payload.resident_id === selectedResidentId) {
                        void syncConversationState();
                    }
                }, 1_500);
            }
        });
    }

    for (const type of [
        "resident.lifecycle.changed", "turn.started", "turn.progress", "tool.call.status", "assistant.content.delta",
        "turn.completed", "turn.failed", "turn.cancelled", "turn.uncertain", "house.replay.reset",
    ]) {
        source.addEventListener(type, event => noteHouseEventReceived(type, event));
    }

    source.onopen = () => {
        setHouseEventStreamStatus("connected");
        // The server checkpoints each assistant delta. Keep the visible prefix
        // while the canonical snapshot refreshes it to the latest durable
        // sequence; never throw away text merely because SSE reconnected.
        if (eventStreamHasOpened) {
            for (const stream of liveTurnStreams.values()) {
                if (stream.active) stream.statusLabel = "Restoring saved live output…";
                renderLiveStream(stream);
            }
        }
        eventStreamHasOpened = true;
        // Reconcile canonical state after initial connect and every reconnect.
        void syncConversationState();
        if (currentAccessRole !== "user") {
            void refreshResidentLifecycles();
            if (selectedResidentId) void syncRuntimeRecovery(selectedResidentId);
        }
    };

    source.onerror = () => {
        setHouseEventStreamStatus("reconnecting",
            "The browser lost the House event connection and is retrying automatically. Session authentication is checked separately.");
        const now = Date.now();
        if (eventAuthProbeInFlight || now - lastEventAuthProbeAt < 30_000) return;
        lastEventAuthProbeAt = now;
        eventAuthProbeInFlight = true;
        apiFetch(`${API_BASE_URL}/residents`, { cache: "no-store" })
            .catch(error => console.warn("House event stream authentication check failed:", error.message))
            .finally(() => { eventAuthProbeInFlight = false; });
    };

    window.addEventListener("beforeunload", () => {
        source.close();
        if (houseEventSource === source) houseEventSource = null;
    }, { once: true });
}

/**
 * Initialize the UI
 */
async function init() {
    try {
        const sessionResponse = await fetch("/api/auth/session", { credentials: "same-origin", cache: "no-store" });
        const session = sessionResponse.ok ? await sessionResponse.json() : null;
        if (session?.data?.authenticated) {
            setAccessRole(session.data.role, session.data.participant);
            if (currentAccessRole === "user") await loadUserTimeZone();
        }
    } catch {}
    if (currentAccessRole === "owner") await loadOwnerDisplayName();
    // Local bootstrap is available only from loopback when no House session
    // could be established. Remote settings access remains owner-session gated.
    if (currentAccessRole === null && isLoopbackClientPage() && clientSettingsBtn) {
        clientSettingsBtn.hidden = false;
    }
    await fetchResidents();

    // House owns resident administration. This client only selects residents
    // that already exist and provides their conversation/work surface.
    connectHouseEventStream();
    window.setInterval(syncConversationState, 15_000);
    // Animate elapsed time locally from the latest House-authoritative
    // baseline; this avoids writing a durable SSE heartbeat every second.
    window.setInterval(() => {
        if (document.hidden) return;
        for (const userMessageId of new Set(activeTurnMessageByResident.values())) {
            updateTurnElapsedDisplay(userMessageId);
        }
    }, 1000);
    if (currentAccessRole !== "user") {
        window.setInterval(() => {
            if (!document.hidden && selectedResidentId) void loadInferenceUsage(selectedResidentId);
        }, 15_000);
    }
    connectClientUpdateStream();
    void checkClientVersion();
    window.setInterval(() => {
        if (!document.hidden) void fetchResidents({ quiet: true });
    }, 30_000);
    document.addEventListener("visibilitychange", () => {
        setHumanInteractionPageActive();
        if (!document.hidden) {
            syncConversationState();
            if (currentAccessRole === "owner") {
                void refreshHostResourceStatus();
                void pollToolApprovalQueue();
            }
            maybeReloadForClientUpdate();
        }
    });
    window.addEventListener("focus", () => {
        setHumanInteractionPageActive();
        void checkClientVersion();
        maybeReloadForClientUpdate();
    });
    window.addEventListener("blur", () => setHumanInteractionPageActive());

    if (residents.length > 0) {
        const initialResident = resolveResidentSelection(residents, rememberedResidentSelection());
        if (initialResident) await selectResident(initialResident.id);
    }
    setHumanInteractionPageActive();

    const resizeComposer = () => {
        messageInput.style.height = "auto";
        const maxHeight = Math.min(240, Math.max(48, Math.floor(window.innerHeight * 0.38)));
        const nextHeight = Math.max(48, Math.min(messageInput.scrollHeight, maxHeight));
        messageInput.style.height = `${nextHeight}px`;
        messageInput.style.overflowY = messageInput.scrollHeight > maxHeight ? "auto" : "hidden";
    };
    messageInput.addEventListener("input", () => {
        resizeComposer();
        updateSendButton();
    });
    window.addEventListener("resize", resizeComposer);
    resizeComposer();
    clientSettingsBtn?.addEventListener("click", () => {
        openClientSettings().catch(error => {
            clientSettingsStatus.textContent = error.message;
            clientSettingsModal.classList.remove("hidden");
            clientSettingsDialogFocus.activate();
        });
    });
    document.getElementById("closeClientSettingsBtn")?.addEventListener("click", closeClientSettings);
    document.getElementById("cancelClientSettingsBtn")?.addEventListener("click", closeClientSettings);
    saveClientSettingsBtn?.addEventListener("click", () => saveClientSettings().catch(error => {
        clientSettingsStatus.textContent = error.message;
    }));
    sendBtn.addEventListener("click", sendMessage);
    attachImageBtn?.addEventListener("click", () => imageInput?.click());
    imageInput?.addEventListener("change", () => {
        const count = imageInput.files?.length || 0;
        if (attachImageBtn) attachImageBtn.textContent = count ? `Images (${count})` : "Attach image";
    });
    stopBtn?.addEventListener("click", cancelActiveTurn);
    interjectBtn?.addEventListener("click", interjectActiveWorkRun);
    messageInput.addEventListener("keydown", event => {
        if (event.key === "Enter" && !event.shiftKey) {
            event.preventDefault();
            sendMessage();
        }
    });
}

// Initialize when DOM is ready
if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
} else {
    init();
}


// Contextual, one-shot approval prompts belong in the work conversation,
// not in a second administration panel. House still authenticates and decides.
const contextualApprovalCards = new Map();
let toolApprovalRefreshTimer = null;
let toolApprovalPollInFlight = false;

function renderPendingApprovals(pending) {
    const visible = (Array.isArray(pending) ? pending : [])
        .filter(request => request.resident_id === selectedResidentId);
    const visibleIds = new Set(visible.map(request => request.id));

    for (const [id, card] of contextualApprovalCards) {
        if (!visibleIds.has(id)) {
            card.remove();
            contextualApprovalCards.delete(id);
        }
    }

    let addedCard = false;
    for (const request of visible) {
        let card = contextualApprovalCards.get(request.id);
        if (!card) {
            addedCard = true;
            card = document.createElement("section");
            card.className = "message system contextual-approval-card";
            card.dataset.approvalId = request.id;
            card.setAttribute("role", "group");
            card.setAttribute("aria-label", "Resident tool approval request");

            const heading = document.createElement("strong");
            heading.textContent = `${request.resident_name || "Resident"} is asking to use ${request.tool_name || "a House capability"}`;
            const description = document.createElement("p");
            description.textContent = request.description || "This invocation requires your one-time approval.";
            const argsLabel = document.createElement("small");
            argsLabel.textContent = "Exact arguments for this invocation";
            const args = document.createElement("pre");
            args.textContent = JSON.stringify(request.arguments ?? {}, null, 2);
            const expiry = document.createElement("small");
            expiry.textContent = `Expires ${request.expires_at ? formatHouseUiTime(request.expires_at) : "soon"}`;
            const actions = document.createElement("div");
            actions.className = "contextual-approval-actions";
            const approve = document.createElement("button");
            approve.className = "btn btn-primary";
            approve.textContent = "Approve once";
            const approveSession = document.createElement("button");
            approveSession.className = "btn btn-secondary";
            approveSession.textContent = "Allow all of this type for this session";
            approveSession.disabled = !request.session_id;
            approveSession.title = request.session_id
                ? "Automatically approve this exact tool type for this resident in this conversation only."
                : "This request has no conversation session, so a session grant is unavailable.";
            const deny = document.createElement("button");
            deny.className = "btn btn-secondary";
            deny.textContent = "Deny";
            const status = document.createElement("p");
            status.className = "approval-decision-status";
            status.setAttribute("role", "status");
            status.setAttribute("aria-live", "polite");

            const decide = async decision => {
                approve.disabled = true;
                approveSession.disabled = true;
                deny.disabled = true;
                status.textContent = "Sending your decision…";
                const reason = decision === "deny"
                    ? (window.prompt("Optional reason to send to the resident:", "") || "")
                    : "";
                try {
                    const response = await apiFetch(`${API_BASE_URL}/tool-approvals/${encodeURIComponent(request.id)}/decision`, {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ decision, reason })
                    });
                    const result = await response.json();
                    if (!response.ok || !result.success) throw new Error(result.error || "Decision was not accepted");
                    status.textContent = decision === "approve_session"
                        ? `Approved ${request.tool_name || "this tool"} for this conversation session.`
                        : decision === "approve"
                            ? "Approved once. The resident can continue this invocation."
                            : "Denied. This invocation will not execute.";
                    window.setTimeout(() => {
                        card.remove();
                        contextualApprovalCards.delete(request.id);
                    }, 1800);
                    await pollToolApprovalQueue();
                } catch (error) {
                    status.textContent = `Decision failed: ${error.message}`;
                    approve.disabled = false;
                    approveSession.disabled = !request.session_id;
                    deny.disabled = false;
                }
            };
            approve.addEventListener("click", () => void decide("approve"));
            approveSession.addEventListener("click", () => void decide("approve_session"));
            deny.addEventListener("click", () => void decide("deny"));
            actions.append(approve, approveSession, deny);
            card.append(heading, description, argsLabel, args, expiry, actions, status);
            contextualApprovalCards.set(request.id, card);
        }
        // Conversation switches can detach the card without resolving the
        // server-side request. Reattach it when its resident is selected again.
        if (!card.isConnected || card.parentElement !== chatContainer) {
            chatContainer.appendChild(card);
        }
    }
    if (addedCard) scrollToBottom();
}

async function pollToolApprovalQueue() {
    if (toolApprovalPollInFlight || document.hidden) return;
    toolApprovalPollInFlight = true;
    try {
        const response = await apiFetch(`${API_BASE_URL}/tool-approvals`, { cache: "no-store" });
        if (!response.ok) throw new Error(`Could not check pending approvals (HTTP ${response.status})`);
        const result = await response.json();
        if (!result.success) throw new Error(result.error || "Could not check pending approvals");
        renderPendingApprovals(Array.isArray(result.data) ? result.data : []);
    } catch (error) {
        console.debug("Contextual tool approval refresh unavailable:", error.message);
    } finally {
        toolApprovalPollInFlight = false;
    }
}

function renderHostResourceStatus(payload) {
    if (!hostResourceStatusToggle) return;
    const status = describeHostResourceStatus(payload);
    hostResourceStatusToggle.dataset.mode = status.mode;
    hostResourceStatusToggle.setAttribute("aria-label", `${status.label}. ${status.summary}`);
    hostResourceStatusLabel.textContent = status.label;
    hostResourceStatusSummary.textContent = status.summary;
    hostResourceStatusMemory.textContent = `RAM: ${status.memory}`;
    hostResourceStatusStorage.textContent = `House storage: ${status.storage}`;
    hostResourceStatusReason.textContent = status.reason;
    hostResourceStatusReason.hidden = !status.reason;
    hostResourceStatusUpdated.textContent = status.updated;
    hostResourceStatusToggle.title = `${status.summary} Select to show or hide capacity details.`;
}

async function refreshHostResourceStatus() {
    if (hostResourceStatusRefreshInFlight || document.hidden) return;
    hostResourceStatusRefreshInFlight = true;
    try {
        const response = await apiFetch(`${API_BASE_URL}/health`, { cache: "no-store" });
        const result = await response.json();
        renderHostResourceStatus(result);
        if (!response.ok) {
            console.debug(`Host resource status unavailable (HTTP ${response.status}).`);
        }
    } catch (error) {
        renderHostResourceStatus(null);
        console.debug("Host resource status refresh unavailable:", error.message);
    } finally {
        hostResourceStatusRefreshInFlight = false;
    }
}

function startHostResourceStatusWatch() {
    if (hostResourceStatusRefreshTimer) return;
    void refreshHostResourceStatus();
    hostResourceStatusRefreshTimer = window.setInterval(() => {
        if (!document.hidden) void refreshHostResourceStatus();
    }, 60_000);
}

function startToolApprovalWatch() {
    if (currentAccessRole === "user") return;
    startHostResourceStatusWatch();
    if (toolApprovalRefreshTimer) return;
    void pollToolApprovalQueue();
    toolApprovalRefreshTimer = window.setInterval(() => void pollToolApprovalQueue(), 2000);
}

fetch("/api/auth/session", { credentials: "same-origin", cache: "no-store" })
    .then(response => response.ok ? response.json() : null)
    .then(result => {
        const role = result?.data?.authenticated ? result.data.role : null;
        if (role) setAccessRole(role, result?.data?.participant);
        if (role === "owner") startToolApprovalWatch();
    })
    .catch(() => {});
