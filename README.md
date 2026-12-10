# The House Client

A focused local chat and work interface for The House AI residents. House administration remains in the server's built-in WebUI; this standalone client is for communicating and collaborating with residents.

## Chat and work features

- Owner-key sign-in through an HttpOnly House session cookie; the key is never persisted in browser storage.
- Read-only resident list and resident selection.
- Canonical conversation history and conversation discovery.
- Authenticated Server-Sent Events for incremental assistant output, turn lifecycle, and tool activity.
- Safe Markdown rendering for user and assistant messages, including live output.
- Separate assistant message segments around tool calls, with human-readable tool-use notices.
- Durable tool-use notices reconstructed from the House conversation journal.
- Contextual, one-shot tool approval prompts in the relevant resident conversation.
- Resident-authored visual identity palettes, with House contrast checks and owner approval before application.
- Cross-client conversation synchronization and durable checkpoint recovery after refresh/reconnect.
- Active-turn cancellation and guarded recovery for unresolved runtime operations.

Resident creation and configuration, model/provider settings, autonomy controls, capability permissions, tool-proposal administration, Memory Palace browsing, and system diagnostics remain in the server WebUI.

The client does not own resident identity, memory, visual identity, or conversation persistence. The House server remains authoritative. Resident palettes are stored with House resident state and follow the resident across clients that implement the theme contract.

Dedicated Personal Space, House Space, document, scratchpad, and task panels are the next work-interface phase. They are not included yet: the House server needs narrowly scoped APIs for those resident-space records before the client can browse or edit them safely. The client will not access resident data directories or Git repositories directly.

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

Example for a House server on another local port:

```bash
HOUSE_API_URL=http://127.0.0.1:8010 npm start
```

The browser asks for the owner key when no valid session exists. The key is submitted only to `/api/auth/login`, cleared from the input after successful login, and is not saved in localStorage or sessionStorage. The House server issues an eight-hour HttpOnly session cookie. Use **Sign out** to revoke the session.

If sign-in reports that owner authentication is not configured, configure `HOUSE_OWNER_API_KEY` on the House server and restart it. The client does not create or manage the server's owner key.

## API behavior

The browser uses same-origin `/api/*` paths to House v1 resident, conversation, event-stream, and one-shot tool-approval endpoints, plus resident visual-identity review endpoints. Approval cards are scoped to the selected resident's conversation; broader approval administration remains in the server WebUI.

The client does not connect to Letta directly. House remains authoritative for resident identity, authorization, runtime activity, memory, and conversation history.

## Network boundary

By default, the client listens only on `127.0.0.1`. Do not expose this development proxy to an untrusted network. If remote access is needed, put it behind a properly configured HTTPS reverse proxy and review the deployment's origin, cookie, and network-access settings.
