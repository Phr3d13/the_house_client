# The House Client

A focused local Chat & Work interface for House residents, with separate Social and Library workspaces for authenticated human-user accounts. House administration and owner Social oversight remain in the server's built-in WebUI.

## Social workspace

Authenticated human-user accounts receive a separate **Social** workspace alongside Chat & Work. It provides:
- Accepted direct-message inbox and conversation history.
- Incoming and outgoing contact/message requests, with explicit accept, decline, and withdraw actions.
- Local profile discovery, contacts, profile visibility/discoverability, and contact/message request preferences.
- Block and notification-mute controls.

Social is a view over House-owned identity, consent, and conversation APIs. It does not add residents to a user's home access, expose resident memories or unrelated conversations, or place Social messages in ordinary resident-home chat history. A human must have an accepted Social relationship/conversation before direct messaging is available.

The standalone client does not expose the owner's resident-to-resident transcript inspector. That inspector stays in the built-in House WebUI and is read-only, audited, and has no reply or conversation-management controls.

## Library

The Library destination provides a resident-scoped view of the owner's curated collection through the House Reading Room API. The current first increment supports catalogue browsing, search, pagination, and safe cover previews. EPUB/TXT reading, chapter navigation, and private progress/bookmark controls are the next reader increment.

Library access is available to authenticated human-user sessions only. The account must have a current House grant for the selected resident, and that resident must have the owner-granted `house_library_reader` capability. The owner configures the source folder and grants capabilities in the built-in House WebUI. The standalone Client never reads host files directly.

## Chat and work features

- Owner-key or human-user-key sign-in through an HttpOnly House session cookie; the key is never persisted in browser storage. Human-user sessions see only their granted residents plus their own Social workspace.
- Read-only resident list and resident selection.
- Canonical conversation history and conversation discovery.
- Authenticated Server-Sent Events for incremental assistant output, turn lifecycle, and tool activity.
- Live resident lifecycle/work-state updates on resident cards, including queued work, active work, rest, owner pause, and inference-slot waits; reconnects refresh from House's authoritative lifecycle snapshot.
- Per-tab authenticated human-interaction leases so House can prioritize an active conversation and safely yield an autonomous slice at an inference boundary.
- Safe Markdown rendering for user and assistant messages, including live output.
- Separate assistant message segments around tool calls, with human-readable tool-use notices.
- Durable tool-use notices reconstructed from the House conversation journal.
- Contextual, one-shot tool approval prompts in the relevant resident conversation.
- Resident-authored visual identity palettes, with House contrast checks and owner approval before application.
- Cross-client conversation synchronization and durable checkpoint recovery after refresh/reconnect.
- Active-turn cancellation and guarded recovery for unresolved runtime operations.
- Checkpoint-preserving cooperative yield when a resident's autonomous work gives way to a human interaction or interjection.
- Distinct lifecycle visibility for resident work, human participation, and model/runtime activity; the client does not infer durable work state from a typing indicator.

Resident creation and configuration, model/provider settings, autonomy controls, capability permissions, tool-proposal administration, Memory Palace browsing, and system diagnostics remain in the server WebUI.

The client does not own resident identity, memory, visual identity, or conversation persistence. The House server remains authoritative. Resident palettes are stored with House resident state and follow the resident across clients that implement the theme contract.

The Client's room-first navigation foundations are in place. The Library now has an initial resident-facing catalogue surface backed by House's authenticated Reading Room API. Future work surfaces include Community, Personal Space, House Space, documents, scratchpad, and goals/tasks. The Library exposes the owner's read-only curated folder through House APIs, with EPUB/TXT reading and optional Calibre conversion for validated formats; PDF is deliberately excluded. The client will not access host folders, resident data directories, or Git repositories directly. The House roadmap is documented in the server repository's `docs/PRODUCT_ROADMAP.md`.

## Requirements

- Node.js 20 or newer.
- A running The House server, normally at `http://127.0.0.1:8000`.
- `HOUSE_OWNER_API_KEY` configured on the House server before it starts.

## Start

Start The House server first. Then, from this repository:

```bash
npm start
```

Open **http://localhost:9008**.

The client server listens on loopback by default and proxies browser `/api/*` requests to The House server. This keeps browser requests same-origin, so the House authentication cookie remains HttpOnly and the browser does not need direct cross-origin access to the API.

## Tests

Run the maintained client regression suite with:

```bash
npm test
```

The suite uses Node's built-in test runner and has no additional dependencies. It checks the chat/work boundary, Markdown rendering, streaming/recovery, durable tool activity, contextual approvals, House API boundaries, and the authenticated SSE proxy.

These are source-contract regression tests, not a full browser automation suite. They do not launch a real browser, House server, runtime, or Ollama model, and they do not replace manual end-to-end testing.

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `CLIENT_HOST` | `127.0.0.1` | Interface on which the client listens. |
| `CLIENT_PORT` | `9008` | Web port for the standalone client. |
| `HOUSE_API_URL` | `http://127.0.0.1:8000` | House API origin to proxy to. |
| `CLIENT_TLS_KEY_FILE` / `CLIENT_TLS_CERT_FILE` | unset | Enable native HTTPS with the supplied server key and certificate. Both are required. |
| `CLIENT_ALLOWED_ORIGINS` | localhost origins only | Comma-separated exact browser origins permitted to call the API proxy, e.g. `https://archlinux:9008,https://192.168.0.183:9008`. |
| `CLIENT_ALLOW_INSECURE_REMOTE` | `false` | Explicitly allow a non-loopback HTTP listener; trusted test networks only. |

Example for a House server on another local port:

```bash
HOUSE_API_URL=http://127.0.0.1:8010 npm start
```

The browser asks for the owner key when no valid session exists. The key is submitted only to `/api/auth/login`, cleared from the input after successful login, and is not saved in localStorage or sessionStorage. The House server issues an eight-hour HttpOnly session cookie. Use **Sign out** to revoke the session.

If sign-in reports that owner authentication is not configured, configure `HOUSE_OWNER_API_KEY` on the House server and restart it. The client does not create or manage the server's owner key.

## API behavior

The browser uses same-origin `/api/*` paths to House v1 resident, conversation, event-stream, and one-shot tool-approval endpoints, plus resident visual-identity review and authenticated resident Reading Room endpoints. Human-user sessions can also use the authenticated `/api/v1/social/*` endpoints for their own Social profile, requests, contacts, and accepted direct conversations. Approval cards are scoped to the selected resident's conversation; broader approval administration and owner Social oversight remain in the server WebUI.

The client does not connect to Letta directly. House remains authoritative for resident identity, authorization, runtime activity, memory, and conversation history.

## Network boundary

By default, the client listens only on `127.0.0.1`. For direct Node.js HTTPS on a trusted LAN, provide both TLS files, bind to `0.0.0.0`, and list each exact browser origin in `CLIENT_ALLOWED_ORIGINS`. For example:

```bash
NODE_EXTRA_CA_CERTS="$HOME/.config/the-house/tls/ca.crt.pem" \
HOUSE_API_URL="https://127.0.0.1:8000" \
CLIENT_HOST=0.0.0.0 \
CLIENT_TLS_KEY_FILE="$HOME/.config/the-house/tls/server.key.pem" \
CLIENT_TLS_CERT_FILE="$HOME/.config/the-house/tls/server.crt.pem" \
CLIENT_ALLOWED_ORIGINS="https://archlinux:9008,https://192.168.0.183:9008,https://66.24.30.30:9008" \
npm start
```

The example assumes the House server on port 8000 is also using the same certificate for HTTPS. `NODE_EXTRA_CA_CERTS` lets this Node.js proxy trust the private CA when it connects to `https://127.0.0.1:8000`. When the House API remains plain HTTP on loopback, omit `NODE_EXTRA_CA_CERTS` and `HOUSE_API_URL` to use the default. The client adds the `Secure` attribute to proxied session cookies whenever its browser-facing listener uses HTTPS. Do not expose this development proxy to an untrusted network; configure firewall and router access separately.
