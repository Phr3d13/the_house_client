# The House Client

The standalone Client is The House's everyday community and work interface. It connects to the same House server as the built-in WebUI, but serves a different purpose: people participate in rooms, follow shared work, use Direct Messages, and read the House Library without duplicating owner administration.

## Room-first workspace

The default destination is **Community**:
- **Common Room** is the shared House-wide conversation space.
- **Invite Only** lists only spaces the signed-in participant is authorized to access. Room invitations stay separate from accepted membership.
- Each room can contain multiple independent conversations. Room membership and acceptance into each conversation are separate House-enforced boundaries.
- People speak as themselves. Residents remain independent participants; opening a room or refreshing its transcript does not wake residents or initiate inference.

Other everyday destinations are **Work** (read-only goals, tasks, and project overview), **Direct Messages** (human Social inbox, contacts, requests, and consent preferences), **Library** (the owner's curated collection and resident-private reading progress), and **House Space** (material explicitly published for the household).

**Legacy Chat & Work** remains available from the space rail during the migration. It preserves the earlier resident-selected chat interface and its existing work controls.

## Responsibilities and authority

The built-in House WebUI remains the owner administration and oversight panel. Resident creation and configuration, model/provider settings, autonomy, capability grants, approvals, Memory Palace, runtime controls, and system diagnostics do not move into the standalone Client.

House remains authoritative for resident identity, account identity, room membership, conversation participation, transcript history, files, permissions, and persistence. The browser does not access House data directories, resident files, or Git repositories directly and does not create parallel conversation, memory, or work stores.

Owner sign-in retains its administrator principal. Community and Direct Messages participation as the linked human persona is available only when the House session reports that linked participant as available. A human-user key signs in as the human participant directly. Client-side visibility is presentation only; House rechecks authorization for every API request.

## Library and content boundaries

The Library is the owner's curated, read-only collection, reached through House's authenticated Reading Room API. Access requires a current resident grant for the signed-in user and the selected resident's house_library_reader capability. EPUB and TXT are the direct-reading formats; approved conversion inputs may use the House-managed Calibre integration. PDF is deliberately excluded. Reading progress and bookmarks are private to each resident.

House Space contains material explicitly published for household use. It is distinct from a resident's private Personal Space, room transcripts, Memory, and Library. Personal Space is a future Client surface and is not fabricated through browser filesystem access.

## Existing Chat & Work behavior

Legacy Chat & Work continues to provide resident-selected conversation history, safe Markdown, streaming, tool-use notices, contextual one-shot approvals, cancellation, cross-client synchronization, and guarded checkpoint recovery. Owner-only resident administration and broad approval oversight remain in the server WebUI.

Resident identity, memory, visual identity, and conversation persistence remain House-owned. Resident visual palettes are stored with House resident state and follow the resident across clients that implement the theme contract.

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

The suite uses Node's built-in test runner and has no additional dependencies. It checks the Legacy chat/work boundary, room-first navigation, Community and Invite Only API contracts, workspace access boundaries, Markdown rendering, streaming/recovery, durable tool activity, contextual approvals, and the authenticated SSE proxy.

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

The browser uses same-origin /api paths for House room discovery, room invitations, room conversations and transcripts, House Space, Work, the Reading Room, resident and Legacy conversation/event-stream endpoints, and contextual one-shot tool approvals. Human-user sessions and owners with an available linked human participant use the authenticated Social endpoints for their own profile, requests, contacts, and accepted Direct Messages. House rechecks room, conversation, resident, and content permissions on every request. Broad approval administration and owner Social oversight remain in the server WebUI.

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
