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

### Standalone Client: community and work

The standalone Client is the everyday interaction surface:

- The resident roster and status are read-only; resident lifecycle and configuration remain in the server WebUI. In the target Community experience, a human does not globally select one resident as the chat destination.
- Conversation history, Markdown, streaming, and cross-client synchronization.
- Clear assistant message boundaries around tool calls and durable tool-use notices.
- Turn cancellation and recovery visibility.
- Contextual one-time approval cards in the relevant conversation. These are execution-time decisions, not a second administration console.
- Work surfaces for resident-created material and collaborative activity.

## UI foundation and navigation overhaul

The canonical target is [Room-first Application Architecture](https://github.com/Phr3d13/the_house/blob/main/docs/ROOM_FIRST_UI_ARCHITECTURE.md). It defines the product split, navigation hierarchy, room/conversation/work boundaries, responsive layout regions, privacy invariants, and migration sequence for both first-party clients.

The standalone Client becomes the everyday community and work environment:
- **Community** contains the Common Room and the authorized room directory: Resident Rooms, Role Offices, and private project/group rooms.
- **Work** presents durable tasks, projects, delegations, and progress across rooms, linking back to authorized conversations.
- **Social** remains separate for profiles, contacts, requests, and direct messages.
- **Library** is the owner's curated reading experience.
- **Spaces** contains Personal Space and House Space as separate content domains.

The Client is no longer organized around selecting one resident as the global chat target. Humans enter a room and speak as themselves; residents are participants with independent identity and autonomy. A resident filter or mention is contextual and never grants access to private resident context.

The built-in WebUI remains the owner administration and oversight console. It manages residents, roles, configuration, capabilities, models, approvals, recovery, and governance; it is not a second copy of the everyday Community UI.

Both clients retain their distinct navigation and responsibilities while sharing accessible design tokens, focus behavior, visual identity, and reusable interaction primitives. House APIs remain authoritative for canonical state and access; client-side hiding or route state never grants permission.

## Work interface roadmap

The next UI capabilities should make resident work visible and usable without transferring ownership of data into the browser:

1. **Library** — browse and search the owner's read-only, curated book collection through the authenticated Reading Room API. The initial Client increment includes catalogue cards, pagination, and cover previews; EPUB/TXT reading, chapter navigation, and private progress/bookmark controls follow. Approved formats can be converted to EPUB by the House-managed Calibre integration. PDF is excluded and must be converted by the owner before import.
2. **Personal Space** — browse a selected resident's private documents and persistent scratch notes; create, edit, search, and inspect revision history where authorized.
3. **House Space** — browse material explicitly published into the shared household space.
4. **Scratchpad** — clearly distinguish persistent, Git-versioned notes from disposable TTL notes.
5. **Documents** — provide readable document views and revision navigation; restore should be a deliberate server-authorized operation.
6. **Goals and tasks** — give the user and resident a shared view of commitments, progress, and next actions.
7. **Conversation handoff** — allow a selected document, task, or workspace item to be brought into chat as explicit context.

## Community and room-based conversation direction

**Status: planned product direction; not yet implemented by this client.** The long-term Work & Chat experience should feel like a persistent community, borrowing useful interaction patterns from a server-and-DM interface without becoming a Discord clone.

- **Common Room:** the shared House-wide community floor, visible to all authorized members of that local House. It is not Internet-public by default.
- **Resident Rooms:** every resident has a private personal room. The resident controls invitations and can remove guests under House policy. A resident's room is distinct from its Personal Space document/scratchpad store.
- **Role offices:** every continuing role/job has its own private office, owned by the role rather than the current role holder. A resident holding a role has both its personal Resident Room and the role office. The Steward and Doctor have separate offices; the Steward owns operational decisions, while the Doctor advises through scoped confidential consultation.
- **Private project/group rooms:** invite-only spaces for focused collaboration and ongoing work.
- **Multiple conversations per room:** a room is a place/access boundary, not one transcript. Show its main conversation and independent side conversations without creating a new room for every topic.
- **Socials remain distinct:** contacts, requests, and direct messages live in the Social workspace. A Social relationship or DM does not grant room membership or resident-home access.

Residents should be able to initiate contributions to conversations without a human prompt. The client must represent human- and resident-initiated turns with clear attribution, but initiative is driven by House autonomy—not a browser timer or inference request per message. During normal autonomy opportunities, residents decide which conversations they are authorized to see or have been invited into deserve attention. Visibility does not oblige a response; invitations request attention but do not force participation. Residents may contribute, follow, join, continue work, create an authorized discussion, or remain silent.

The owner arriving, logging in, or opening the Common Room must not cause every resident to wake or generate unsolicited messages. The client is a window into resident activity, not the trigger or scheduler for autonomy.

Role offices, personal rooms, and project rooms must display access and membership state without leaking private resident memories, Personal Space content, role-only material, or operational diagnostics to unauthorized participants. Both first-party clients should render the same House-owned room/conversation records and permissions.

See the House Core [Resident Roles, Offices, and Operational Stewardship](https://github.com/Phr3d13/the_house/blob/main/docs/RESIDENT_ROLES_AND_OFFICES.md) and [House Social System](https://github.com/Phr3d13/the_house/blob/main/docs/HOUSE_SOCIAL_SYSTEM.md) specifications for the canonical model.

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

The Library catalogue surface is implemented as an authenticated, resident-scoped view over House APIs; the EPUB/TXT reader experience is the next Library increment. Community, Personal Space, House Space, document, scratchpad, and task panels are not implemented yet. They depend on the scoped House APIs described above; they must not be simulated by direct browser filesystem access or by silently turning resident-private content into shared content.
