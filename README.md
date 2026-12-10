# The House Client

A local web client for The House AI residents.

## Features

- Authenticates with the House owner key and receives an HttpOnly session cookie.
- Lists and selects House residents.
- Creates residents.
- Sends resident messages through the House conversation API.
- Loads canonical House conversation history and durable active-turn checkpoints.
- Streams resident output and tool progress live through authenticated House Server-Sent Events.
- Restores partial assistant output after browser refreshes and SSE reconnects.
- Synchronizes messages and active resident turns across connected clients.
- Displays active turn state and provides a Stop control, including guarded recovery for a prior unresolved runtime operation.
- Keeps resident identity, conversation history, and persistence on the House server.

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

The suite uses Node's built-in test runner and has no additional dependencies. It checks the browser client's synchronization contract and guards against regressions in polling, visibility recovery, overlap prevention, canonical message deduplication, shared activity indicators, conversation discovery, stale-response handling, House API boundaries, and idempotent message submission.

These are source-contract regression tests, not a full browser automation suite. They do not launch a real browser, House server, Letta runtime, or Ollama model, and they do not replace manual end-to-end testing.

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `CLIENT_HOST` | `127.0.0.1` | Interface on which the client listens. |
| `CLIENT_PORT` | `9008` | Client web port. |
| `HOUSE_API_URL` | `http://127.0.0.1:8000` | House API origin to proxy to. |

Example for a House server on another local port:

```bash
HOUSE_API_URL=http://127.0.0.1:8010 npm start
```

The browser asks for the owner key when no valid session exists. The key is submitted only to `/api/auth/login`, cleared from the input after successful login, and is not stored in localStorage or sessionStorage. The House server issues an eight-hour HttpOnly session cookie. Use **Sign out** to revoke the session.

If sign-in reports that owner authentication is not configured, configure `HOUSE_OWNER_API_KEY` on the House server and restart it. The client does not create or manage the server's owner key.

## API behavior

The browser uses same-origin paths:

- `/api/auth/session`, `/api/auth/login`, `/api/auth/logout`
- `/api/v1/residents`
- `/api/v1/residents/:id/message`
- `/api/v1/residents/:id/conversations`
- `/api/v1/conversations/:id/messages`
- `/api/v1/conversations/:id/state` (canonical messages plus active/partial turn checkpoints; polled for recovery and cross-client reconciliation)
- `/api/v1/events` (authenticated Server-Sent Events stream for immediate turn, text-delta, and tool-progress updates)

The client does not connect to Letta directly. House remains authoritative for resident identity and conversation history.

## Network boundary

By default, the client listens only on `127.0.0.1`. Do not expose this development proxy to an untrusted network. If remote access is needed, put it behind a properly configured HTTPS reverse proxy and review the deployment's origin, cookie, and network-access settings.
