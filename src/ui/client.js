/**
 * The House Client
 * Simple web UI for managing and chatting with AI residents
 */

const API_BASE_URL = `${window.location.origin}/api/v1`;

let ownerLoginInProgress = null;
let resolveOwnerLogin = null;

const ownerLoginModal = document.getElementById("ownerLoginModal");
const ownerLoginForm = document.getElementById("ownerLoginForm");
const ownerApiKeyInput = document.getElementById("ownerApiKey");
const ownerLoginError = document.getElementById("ownerLoginError");
const ownerLoginSubmit = document.getElementById("ownerLoginSubmit");

function requestOwnerLogin() {
    if (!ownerLoginInProgress) {
        ownerLoginInProgress = new Promise(resolve => { resolveOwnerLogin = resolve; });
        ownerLoginError.textContent = "";
        ownerLoginModal.classList.remove("hidden");
        requestAnimationFrame(() => ownerApiKeyInput.focus());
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
        const login = await fetch("/api/auth/login", {
            method: "POST",
            credentials: "same-origin",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ api_key: apiKey })
        });
        const result = await login.json().catch(() => ({}));
        if (!login.ok || result.success !== true) {
            throw new Error(result.error || "House owner authentication failed");
        }

        // The raw key exists only in this form and this one login request.
        // The server replaces it with an HttpOnly session cookie.
        ownerApiKeyInput.value = "";
        ownerLoginError.textContent = "";
        ownerLoginModal.classList.add("hidden");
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
    // contextual one-shot approval prompts now that this browser has an owner session.
    startToolApprovalWatch();
    return fetch(input, options);
}

// State
let residents = [];
let selectedResidentId = null;
let conversations = [];
let activeConversationId = null;
let residentSelectionRevision = 0;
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
const reportedUncertainTurnErrors = new Set();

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

async function checkClientVersion() {
    if (!HOUSE_CLIENT_VERSION) return;
    try {
        const response = await fetch("/client-version", {
            cache: "no-store",
            credentials: "same-origin",
            headers: { "Cache-Control": "no-cache" },
        });
        if (!response.ok) return;
        const result = await response.json();
        if (typeof result.version !== "string" || result.version === HOUSE_CLIENT_VERSION) return;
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
const chatContainer = document.getElementById("chatContainer");
const messageInput = document.getElementById("messageInput");
const sendBtn = document.getElementById("sendBtn");
const stopBtn = document.getElementById("stopBtn");
/**
 * Scroll the conversation viewport to its latest activity.
 */
function scrollToBottom() {
    chatContainer.scrollTop = chatContainer.scrollHeight;
}

/**
 * Live assistant text is rendered from normalized House content events and
 * recoverable server checkpoints. Canonical messages replace it on completion.
 */
const liveTurnStreams = new Map();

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
        };
        liveTurnStreams.set(payload.turn_id, stream);
    }
    if (stream.residentId !== payload.resident_id ||
        stream.conversationId !== payload.conversation_id) return null;
    return stream;
}

function renderLiveStream(stream) {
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

    // Rebuild this turn's transient items in their conversational order:
    // assistant text, completed tool notices, then the next assistant text.
    const items = [];
    stream.segments.forEach((segment, index) => {
        items.push({ kind: "assistant", index, text: segment });
        for (const notice of stream.toolNotices) {
            if (notice.afterSegmentIndex === index) items.push({ kind: "tool", notice });
        }
    });

    while (stream.elements.length > items.length) stream.elements.pop()?.remove();
    while (stream.elements.length < items.length) {
        const message = document.createElement("div");
        message.className = "message assistant live-stream-message";
        message.dataset.streamTurnId = stream.turnId;
        message.setAttribute("aria-live", "polite");
        message.setAttribute("aria-atomic", "false");
        const content = document.createElement("div");
        content.className = "message-content";
        const status = document.createElement("div");
        status.className = "live-message-status";
        message.append(content, status);
        stream.elements.push(message);
    }

    items.forEach((item, itemIndex) => {
        const message = stream.elements[itemIndex];
        if (!message.isConnected || message.parentElement !== chatContainer) chatContainer.appendChild(message);
        message.title = stream.error || "";
        message.className = item.kind === "tool"
            ? "message system live-tool-notice"
            : "message assistant live-stream-message";
        message.dataset.streamTurnId = stream.turnId;
        const content = message.querySelector(".message-content");
        const status = message.querySelector(".live-message-status");
        if (item.kind === "tool") {
            const capability = String(item.notice.capability || "unknown capability");
            const label = item.notice.status === "succeeded"
                ? `Jarvis used ${capability}.`
                : item.notice.status === "failed"
                    ? `Jarvis tried ${capability}, but it failed.`
                    : item.notice.status === "uncertain"
                        ? `Jarvis used ${capability}; the outcome is uncertain.`
                        : `Jarvis did not execute ${capability}.`;
            if (content) content.textContent = label;
            if (status) status.hidden = true;
        } else {
            if (content) renderMarkdown(content, item.text);
            if (status) {
                const isLatest = item.index === stream.segments.length - 1;
                status.textContent = isLatest ? stream.statusLabel : "";
                status.hidden = !isLatest;
            }
        }
    });
    scrollToBottom();
}

function renderActiveStreamsForResident(residentId) {
    for (const stream of liveTurnStreams.values()) {
        if (stream.residentId === residentId &&
            stream.conversationId === activeConversationId &&
            (stream.active || stream.text)) renderLiveStream(stream);
    }
}

/**
 * Restore the server-persisted stream checkpoint into the transient live bubble.
 * Sequence comparison prevents a slower snapshot response from overwriting
 * newer deltas that arrived over SSE while the request was in flight.
 */
function restoreDurableTurnStream(turn, residentId, conversationId = activeConversationId) {
    if (!turn || typeof turn.id !== "string") return null;
    const stream = getOrCreateLiveStream({
        turn_id: turn.id,
        resident_id: residentId,
        conversation_id: turn.conversation_id || conversationId,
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
            interrupted: "Response interrupted · partial output preserved",
            failed: "Response failed · partial output preserved",
            cancelled: "Response stopped · partial output preserved",
        })[turn.status] || "Partial response preserved";
    }
    if (turn.error) stream.error = turn.error;
    return stream;
}

function restoreConversationStreamCheckpoints(state, residentId) {
    for (const turn of state?.active_turns || []) {
        restoreDurableTurnStream(turn, residentId);
    }
    for (const turn of state?.partial_turns || []) {
        restoreDurableTurnStream(turn, residentId);
    }
    renderActiveStreamsForResident(residentId);
}

function removeLiveStream(turnId) {
    const stream = liveTurnStreams.get(turnId);
    if (!stream) return;
    if (stream.cleanupTimer) clearTimeout(stream.cleanupTimer);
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
 * Subscribe to House normalized events. Durable conversation snapshots remain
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
        ? `Last event: ${houseEventLastAt.toLocaleTimeString()} (${houseEventLastType || "unknown"})`
        : "No House events received in this browser session yet.";
    indicator.title = [detail || `Event stream ${state}.`, lastEvent].join("\n");
}

function noteHouseEventReceived(type) {
    houseEventCount += 1;
    houseEventLastAt = new Date();
    houseEventLastType = type;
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
    const source = new EventSource("/api/v1/events", { withCredentials: true });
    houseEventSource = source;

    source.addEventListener("turn.started", event => {
        let payload;
        try { payload = JSON.parse(event.data); } catch { return; }
        if (!payload?.resident_id || !payload?.turn_id) return;
        if (payload.resident_id !== selectedResidentId ||
            payload.conversation_id !== activeConversationId) return;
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
        if (!payload?.resident_id || payload.resident_id !== selectedResidentId ||
            payload.conversation_id !== activeConversationId) return;
        const status = payload.data?.status;
        const labels = {
            preparing_resident_runtime: "Preparing resident runtime…",
            preparing_context: "Preparing conversation context…",
            waiting_for_resident_slot: "Waiting for this resident's turn…",
            waiting_for_model_slot: "Waiting for the model slot…",
            model_slot_acquired: "Model slot acquired · starting inference…",
            model_processing: "Model is processing…",
            model_thinking: "Model is thinking · private reasoning hidden…",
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
        if (!payload?.resident_id || payload.resident_id !== selectedResidentId) return;
        const status = payload.data?.status;
        if (!["requested", "awaiting_approval", "executing", "succeeded", "failed", "not_executed", "uncertain"].includes(status)) return;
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
            // Show one compact notice per actual tool call, once its outcome is
            // known. Later status events update the same notice by call ID.
            if (["succeeded", "failed", "not_executed", "uncertain"].includes(status)) {
                const callId = String(payload.data?.call_id || payload.data?.tool_call_id || payload.data?.capability || "unknown");
                const notices = stream.toolNotices || (stream.toolNotices = []);
                let notice = notices.find(item => item.callId === callId);
                if (!notice) {
                    notice = {
                        callId,
                        capability: payload.data?.capability || "unknown capability",
                        afterSegmentIndex: Math.max(0, (stream.segments?.length || 1) - 1),
                        status,
                    };
                    notices.push(notice);
                } else {
                    notice.status = status;
                    notice.capability = payload.data?.capability || notice.capability;
                }
            }
            // Defer the split until assistant text resumes. Multiple tool status
            // events for one or more calls therefore create only one boundary.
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
        const stream = liveTurnStreams.get(payload.turn_id);
        if (stream?.text) {
            stream.active = false;
            stream.terminalStatus = "uncertain";
            stream.statusLabel = "Turn outcome uncertain · partial output preserved";
            stream.error = payload.data?.error || null;
            renderLiveStream(stream);
        } else {
            removeLiveStream(payload.turn_id);
        }
        if (payload.resident_id !== selectedResidentId ||
            payload.conversation_id !== activeConversationId) return;
        liveResidentActivity.delete(payload.resident_id);
        activeTurnOutcomeUncertain = true;
        setResidentThinking(false);
        showSystemMessage(payload.data?.error ||
            "House stopped processing this turn, but the inference provider did not confirm backend cancellation. The turn remains marked uncertain.");
        updateTurnControls();
        void syncConversationState();
    });

    for (const type of ["turn.completed", "turn.failed", "turn.cancelled"]) {
        source.addEventListener(type, event => {
            let payload;
            try { payload = JSON.parse(event.data); } catch { return; }
            liveResidentActivity.delete(payload.resident_id);
            if (payload.resident_id === selectedResidentId &&
                payload.conversation_id === activeConversationId &&
                activeTurnId === payload.turn_id) {
                activeTurnId = null;
                activeTurnOutcomeUncertain = false;
                updateTurnControls();
                setResidentThinking(false);
            }
            const stream = liveTurnStreams.get(payload.turn_id);
            if (type !== "turn.completed" && stream?.text) {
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
        "turn.started", "turn.progress", "tool.call.status", "assistant.content.delta",
        "turn.completed", "turn.failed", "turn.cancelled", "turn.uncertain",
    ]) {
        source.addEventListener(type, () => noteHouseEventReceived(type));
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
        if (selectedResidentId) void syncRuntimeRecovery(selectedResidentId);
    };

    source.onerror = () => {
        setHouseEventStreamStatus("reconnecting",
            "The browser lost the House event connection and is retrying automatically. Owner-session authentication is checked separately.");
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
    await fetchResidents();

    // House owns resident administration. This client only selects residents
    // that already exist and provides their conversation/work surface.
    connectHouseEventStream();
    window.setInterval(syncConversationState, 15_000);
    void checkClientVersion();
    window.setInterval(() => { void checkClientVersion(); maybeReloadForClientUpdate(); }, 30_000);
    window.setInterval(() => {
        if (!document.hidden) void fetchResidents({ quiet: true });
    }, 30_000);
    document.addEventListener("visibilitychange", () => {
        if (!document.hidden) {
            syncConversationState();
            void checkClientVersion();
            maybeReloadForClientUpdate();
            void pollToolApprovalQueue();
        }
    });

    if (residents.length > 0) await selectResident(residents[0].id);

    messageInput.addEventListener("input", function() {
        this.style.height = "auto";
        this.style.height = Math.min(this.scrollHeight, 200) + "px";
        updateSendButton();
    });
    sendBtn.addEventListener("click", sendMessage);
    stopBtn?.addEventListener("click", cancelActiveTurn);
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
            expiry.textContent = `Expires ${request.expires_at ? new Date(request.expires_at).toLocaleTimeString() : "soon"}`;
            const actions = document.createElement("div");
            actions.className = "contextual-approval-actions";
            const approve = document.createElement("button");
            approve.className = "btn btn-primary";
            approve.textContent = "Approve once";
            const deny = document.createElement("button");
            deny.className = "btn btn-secondary";
            deny.textContent = "Deny";
            const status = document.createElement("p");
            status.className = "approval-decision-status";
            status.setAttribute("role", "status");
            status.setAttribute("aria-live", "polite");

            const decide = async decision => {
                approve.disabled = true;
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
                    status.textContent = decision === "approve"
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
                    deny.disabled = false;
                }
            };
            approve.addEventListener("click", () => void decide("approve"));
            deny.addEventListener("click", () => void decide("deny"));
            actions.append(approve, deny);
            card.append(heading, description, argsLabel, args, expiry, actions, status);
            contextualApprovalCards.set(request.id, card);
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
        // Fail closed on the server. A transient client error never approves a call.
        console.debug("Contextual tool approval refresh unavailable:", error.message);
    } finally {
        toolApprovalPollInFlight = false;
    }
}

function startToolApprovalWatch() {
    if (toolApprovalRefreshTimer) return;
    void pollToolApprovalQueue();
    toolApprovalRefreshTimer = window.setInterval(() => void pollToolApprovalQueue(), 2000);
}

fetch("/api/auth/session", { credentials: "same-origin", cache: "no-store" })
    .then(response => response.ok ? response.json() : null)
    .then(result => { if (result?.data?.authenticated) startToolApprovalWatch(); })
    .catch(() => {});
