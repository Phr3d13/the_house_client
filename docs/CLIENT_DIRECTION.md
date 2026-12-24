# Client Responsibilities and Work Interface Direction

## Product split

The House has two first-party browser interfaces backed by the same House server and canonical data.

### Server WebUI: administration

The server's built-in WebUI is the administration and oversight panel. It owns the user-facing controls for:

- Creating, editing, activating, and deactivating residents.
- Configuring resident models and provider settings.
- Managing resident capability grants and revocations.
- Configuring autonomy and dreaming.
- Reviewing tool proposals and the broader owner approval queue.
- Browsing the Memory Palace and inspecting resident state.
- House-wide configuration, runtime, and system diagnostics.

These controls should not be duplicated in the standalone client.

### Standalone client: chat and work

The standalone client is the everyday interaction surface:

- Resident selection is read-only; resident lifecycle and configuration remain in the server WebUI.
- Conversation history, Markdown, streaming, and cross-client synchronization.
- Clear assistant message boundaries around tool calls and durable tool-use notices.
- Turn cancellation and recovery visibility.
- Contextual one-time approval cards in the relevant conversation. These are execution-time decisions, not a second administration console.
- Work surfaces for resident-created material and collaborative activity.

## UI foundation and navigation overhaul

The next interface phase should establish the application shell before adding large new destinations:

- Define a clear navigation hierarchy and destination model for both first-party clients.
- Preserve the division of responsibility: built-in WebUI for owner administration and oversight; standalone client for everyday chat, work, and resident-facing destinations.
- Establish responsive desktop/mobile layouts, reusable interaction patterns, accessible keyboard/focus behavior, and consistent use of resident visual identity.
- Plan navigation for rooms, role offices, Social, Personal Space, House Space, and the Library/Reading Room.
- Keep all canonical state and access decisions in House APIs; client-side hiding or selection never grants permission.

The two clients should share a coherent design language without being forced into identical applications.

## Work interface roadmap

The next UI capabilities should make resident work visible and usable without transferring ownership of data into the browser:

1. **Library** — browse the owner's read-only, curated book collection through House APIs; read EPUB and TXT directly, with approved formats converted to EPUB by the House-managed Calibre integration. PDF is excluded and must be converted by the owner before import.
2. **Personal Space** — browse a selected resident's private documents and persistent scratch notes; create, edit, search, and inspect revision history where authorized.
3. **House Space** — browse material explicitly published into the shared household space.
4. **Scratchpad** — clearly distinguish persistent, Git-versioned notes from disposable TTL notes.
5. **Documents** — provide readable document views and revision navigation; restore should be a deliberate server-authorized operation.
6. **Goals and tasks** — give the user and resident a shared view of commitments, progress, and next actions.
7. **Conversation handoff** — allow a selected document, task, or workspace item to be brought into chat as explicit context.

## API and authority requirements

- House remains authoritative for resident identity, ownership, permissions, item metadata, lifecycle, and persistence.
- The browser must not access House data directories, Git repositories, or resident files directly.
- Do not expose arbitrary filesystem or shell operations as a shortcut for workspace UI.
- Before implementing Personal Space or House Space panels, add narrowly scoped House API endpoints with explicit owner/resident authorization, pagination, validation, and audit behavior.
- Git history must remain mediated by House's existing spaces service. The client should consume revisions and history through API responses, never run Git itself.
- Publishing from Personal Space into House Space must remain an explicit action with a clear destination and provenance.
- Disposable scratch expiry and privacy boundaries must remain enforced by the server.
- The client must not create a parallel memory, conversation, task, or document store.

## Library product boundary

The first Library is owner-supplied only: one owner-selected folder, read-only scanning, folder-derived shelves, a dedicated catalog and reading API, unchanged source files, and a rebuildable conversion cache. EPUB and TXT are the initial direct-reading formats; Calibre conversion is optional and limited to validated input formats. PDF is intentionally unsupported. There is no Open Library lookup, borrowing, or resident-published collection in the first release. Reading progress and bookmarks are private per resident by default.

The Library is distinct from Personal Space, House Space, Memory, and resident-published documents.

## Current implementation boundary

The current standalone client is the chat/work foundation: it retains resident selection, conversation history, safe Markdown, live streaming, tool-use notices, cancellation, cross-client synchronization, and contextual one-shot approval cards.

Dedicated Personal Space, House Space, document, scratchpad, and task panels are not implemented yet. They depend on the scoped House APIs described above; they must not be simulated by direct browser filesystem access or by silently turning resident-private content into shared content.
