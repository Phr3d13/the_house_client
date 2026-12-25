/**
 * Resident-facing Library catalog for the standalone House Client.
 *
 * House remains authoritative for catalogue contents and authorization.
 * This module only renders safe projections returned by the authenticated
 * Reading Room API; it never reads local files or treats book text as markup.
 */

export function buildReadingRoomPath(residentId) {
    if (typeof residentId !== "string" || !residentId.trim()) {
        throw new TypeError("A resident ID is required");
    }
    return "residents/" + encodeURIComponent(residentId) + "/reading-room";
}

export function buildReadingRoomCatalogPath(residentId, {
    query = "",
    offset = 0,
    limit = 50,
} = {}) {
    const root = buildReadingRoomPath(residentId);
    const normalizedQuery = typeof query === "string" ? query.trim() : "";
    const safeOffset = Number.isSafeInteger(offset) && offset >= 0 ? offset : 0;
    const safeLimit = Number.isSafeInteger(limit) && limit > 0 ? Math.min(limit, 100) : 50;
    if (!normalizedQuery) {
        const params = new URLSearchParams({ limit: String(safeLimit), offset: String(safeOffset) });
        return root + "?" + params.toString();
    }
    const params = new URLSearchParams({
        q: normalizedQuery,
        limit: String(Math.min(safeLimit, 25)),
        offset: String(safeOffset),
    });
    return root + "/search?" + params.toString();
}

export function buildReadingRoomCoverPath(residentId, itemId) {
    if (typeof itemId !== "string" || !itemId.trim()) {
        throw new TypeError("A Library item ID is required");
    }
    return buildReadingRoomPath(residentId) + "/items/" + encodeURIComponent(itemId) + "/cover";
}

export function formatLibraryFileSize(value) {
    const bytes = Number(value);
    if (!Number.isFinite(bytes) || bytes < 0) return "Size unavailable";
    if (bytes < 1024) return Math.round(bytes) + " B";
    const units = ["KB", "MB", "GB", "TB"];
    let size = bytes / 1024;
    let unit = 0;
    while (size >= 1024 && unit < units.length - 1) {
        size /= 1024;
        unit += 1;
    }
    return size.toFixed(size >= 10 ? 0 : 1) + " " + units[unit];
}

export function describeReadingRoomError(error) {
    switch (error?.code) {
        case "LIBRARY_READER_USER_REQUIRED":
            return "Sign in with a human House user account to enter the Reading Room.";
        case "RESIDENT_ACCESS_REQUIRED":
            return "This account does not currently have access to the selected resident.";
        case "LIBRARY_READER_CAPABILITY_REQUIRED":
            return "The selected resident does not have the Library Reader capability. Ask the House owner to enable it for this resident.";
        case "RESIDENT_NOT_FOUND":
            return "The selected resident is no longer available.";
        case "LIBRARY_UNAVAILABLE":
        case "LIBRARY_NOT_CONFIGURED":
            return "The House Library is not configured yet. The owner must choose its source folder in House administration.";
        case "LIBRARY_SOURCE_CHANGED":
        case "LIBRARY_SCAN_IN_PROGRESS":
            return "The Library catalogue is being updated. Refresh the catalogue and try again.";
        default:
            return error?.message || "The Reading Room could not be loaded. Try again.";
    }
}

function element(documentRef, tagName, className = "", text = "") {
    const node = documentRef.createElement(tagName);
    if (className) node.className = className;
    if (text !== "") node.textContent = String(text);
    return node;
}

function displayFormat(item) {
    const format = String(item?.format || "book").toUpperCase();
    if (item?.readable_format && item.readable_format !== item.format) {
        return format + " · " + String(item.readable_format).toUpperCase() + " ready";
    }
    if (item?.format === "mobi" && item?.conversion_status === "pending") {
        return "MOBI · conversion pending";
    }
    if (item?.format === "mobi" && item?.conversion_status === "failed") {
        return "MOBI · conversion unavailable";
    }
    return format;
}

export class HouseLibraryWorkspace {
    constructor({ root, apiBaseUrl = "/api/v1", request, getResidentId } = {}) {
        if (!root || typeof request !== "function" || typeof getResidentId !== "function") {
            throw new TypeError("Library workspace requires a root, authenticated request, and resident selector");
        }
        this.root = root;
        this.document = root.ownerDocument || globalThis.document;
        this.apiBaseUrl = apiBaseUrl.replace(/\/$/, "");
        this.request = request;
        this.getResidentId = getResidentId;
        this.role = null;
        this.visible = false;
        this.generation = 0;
        this.query = "";
        this.items = [];
        this.hasMore = false;
        this.loading = false;
        this.shell = null;
        this.searchInput = null;
        this.statusNode = null;
        this.summaryNode = null;
        this.itemsNode = null;
        this.emptyNode = null;
        this.loadMoreButton = null;
        this.refreshButton = null;
        this.setRole(null);
    }

    setRole(role) {
        this.role = role === "user" ? "user" : null;
        if (this.role !== "user") {
            this.generation += 1;
            this.items = [];
            this.hasMore = false;
        } else if (this.visible) {
            void this.load();
        }
    }

    show() {
        this.visible = true;
        this.root.hidden = false;
        if (!this.shell) this.renderShell();
        if (this.role !== "user") {
            this.setStatus("Sign in with a human House user account to use the Reading Room.", "notice");
            return;
        }
        void this.load();
    }

    hide() {
        this.visible = false;
        this.generation += 1;
        this.root.hidden = true;
    }

    handleResidentChange() {
        if (this.visible) void this.load();
    }

    async api(path) {
        const response = await this.request(this.apiBaseUrl + "/" + path, {
            cache: "no-store",
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok || result.success !== true) {
            const error = new Error(result.error || ("Reading Room request failed (HTTP " + response.status + ")"));
            error.code = result.code || null;
            error.status = response.status;
            throw error;
        }
        return result.data;
    }

    renderShell() {
        const doc = this.document;
        const shell = element(doc, "div", "house-library-shell");
        const header = element(doc, "header", "house-library-header");
        const heading = element(doc, "div", "house-library-heading");
        heading.append(
            element(doc, "p", "house-library-eyebrow", "HOUSE COLLECTION"),
            element(doc, "h1", "", "Library"),
            element(doc, "p", "house-library-intro",
                "Browse the owner's curated collection. Reading activity and bookmarks remain private to each resident."),
        );
        const actions = element(doc, "div", "house-library-actions");
        this.refreshButton = element(doc, "button", "btn btn-secondary", "Refresh");
        this.refreshButton.type = "button";
        this.refreshButton.addEventListener("click", () => void this.load());
        actions.append(this.refreshButton);
        header.append(heading, actions);

        const toolbar = element(doc, "form", "house-library-toolbar");
        const searchLabel = element(doc, "label", "house-library-search-label", "Search the collection");
        this.searchInput = element(doc, "input", "house-library-search-input");
        this.searchInput.type = "search";
        this.searchInput.name = "q";
        this.searchInput.placeholder = "Title, author, series, or description";
        this.searchInput.autocomplete = "off";
        this.searchInput.setAttribute("aria-label", "Search Library catalogue");
        searchLabel.append(this.searchInput);
        const submit = element(doc, "button", "btn btn-primary", "Search");
        submit.type = "submit";
        const clear = element(doc, "button", "btn btn-secondary", "Clear");
        clear.type = "button";
        clear.addEventListener("click", () => {
            this.query = "";
            this.searchInput.value = "";
            void this.load();
        });
        toolbar.append(searchLabel, submit, clear);
        toolbar.addEventListener("submit", event => {
            event.preventDefault();
            this.query = this.searchInput.value.trim();
            void this.load();
        });

        this.statusNode = element(doc, "p", "house-library-status");
        this.statusNode.setAttribute("role", "status");
        this.statusNode.setAttribute("aria-live", "polite");
        this.summaryNode = element(doc, "p", "house-library-summary");
        this.itemsNode = element(doc, "div", "house-library-grid");
        this.emptyNode = element(doc, "p", "house-library-empty");
        this.emptyNode.hidden = true;
        this.loadMoreButton = element(doc, "button", "btn btn-secondary house-library-load-more", "Load more");
        this.loadMoreButton.type = "button";
        this.loadMoreButton.hidden = true;
        this.loadMoreButton.addEventListener("click", () => {
            if (!this.loading && this.hasMore) void this.load({ append: true });
        });

        shell.append(header, toolbar, this.statusNode, this.summaryNode, this.itemsNode,
            this.emptyNode, this.loadMoreButton);
        this.root.replaceChildren(shell);
        this.shell = shell;
    }

    setStatus(message, state = "idle") {
        if (!this.statusNode) return;
        this.statusNode.textContent = message;
        this.statusNode.dataset.state = state;
    }

    isCurrent(generation, residentId) {
        return this.visible && generation === this.generation &&
            residentId === this.getResidentId() && this.role === "user";
    }

    async load({ append = false } = {}) {
        if (!this.visible || this.role !== "user") return;
        if (!this.shell) this.renderShell();
        const residentId = this.getResidentId();
        if (!residentId) {
            this.generation += 1;
            this.items = [];
            this.hasMore = false;
            this.itemsNode.replaceChildren();
            this.summaryNode.textContent = "";
            this.emptyNode.hidden = false;
            this.emptyNode.textContent = "Choose a resident with Library access to browse the collection.";
            this.loadMoreButton.hidden = true;
            this.loading = false;
            this.refreshButton.disabled = false;
            this.loadMoreButton.disabled = false;
            this.setStatus("No resident selected.", "notice");
            return;
        }

        const generation = ++this.generation;
        const offset = append ? this.items.length : 0;
        this.loading = true;
        this.loadMoreButton.disabled = true;
        this.refreshButton.disabled = true;
        this.setStatus(this.query ? "Searching the collection…" : "Loading the collection…", "loading");
        if (!append) {
            this.items = [];
            this.hasMore = false;
            this.loadMoreButton.hidden = true;
            this.itemsNode.replaceChildren();
            this.emptyNode.hidden = true;
        }

        try {
            const path = buildReadingRoomCatalogPath(residentId, {
                query: this.query,
                offset,
                limit: this.query ? 25 : 50,
            });
            const data = await this.api(path);
            if (!this.isCurrent(generation, residentId)) return;
            const pageItems = Array.isArray(data?.items) ? data.items : [];
            this.items = append ? this.items.concat(pageItems) : pageItems;
            this.hasMore = Boolean(data?.has_more);
            this.renderItems();
            const count = Number(data?.summary?.present ?? data?.total ?? this.items.length);
            const shelfCount = Array.isArray(data?.shelves) ? data.shelves.length : null;
            this.summaryNode.textContent = this.query
                ? (Number(data?.total) || this.items.length) + " matching books"
                : count + " books" + (shelfCount === null ? "" : " · " + shelfCount + " shelves");
            this.emptyNode.hidden = this.items.length > 0;
            this.emptyNode.textContent = this.query
                ? "No books match this search. Try another title, author, or phrase."
                : "The Library is empty. The owner can add books to the configured source folder.";
            this.loadMoreButton.hidden = !this.hasMore;
            this.setStatus(this.items.length ? "" : "No catalogue entries to display.", "idle");
        } catch (error) {
            if (!this.isCurrent(generation, residentId)) return;
            if (!append) {
                this.items = [];
                this.hasMore = false;
                this.itemsNode.replaceChildren();
                this.summaryNode.textContent = "";
                this.emptyNode.hidden = false;
                this.emptyNode.textContent = describeReadingRoomError(error);
            }
            this.setStatus(describeReadingRoomError(error), "error");
            this.loadMoreButton.hidden = !this.hasMore;
        } finally {
            if (this.isCurrent(generation, residentId)) {
                this.loading = false;
                this.refreshButton.disabled = false;
                this.loadMoreButton.disabled = false;
            }
        }
    }

    renderItems() {
        const doc = this.document;
        const fragment = doc.createDocumentFragment();
        for (const item of this.items) {
            const card = element(doc, "article", "house-library-card");
            const coverFrame = element(doc, "div", "house-library-cover");
            if (item.cover_available) {
                const image = element(doc, "img", "house-library-cover-image");
                image.src = this.apiBaseUrl + "/" + buildReadingRoomCoverPath(
                    this.getResidentId(), String(item.id),
                );
                image.alt = "Cover of " + String(item.title || "untitled book");
                image.loading = "lazy";
                image.decoding = "async";
                image.addEventListener("error", () => {
                    image.remove();
                    coverFrame.append(element(doc, "span", "house-library-cover-placeholder", "Cover unavailable"));
                }, { once: true });
                coverFrame.append(image);
            } else {
                coverFrame.append(element(doc, "span", "house-library-cover-placeholder", "No cover"));
            }

            const details = element(doc, "div", "house-library-card-content");
            details.append(element(doc, "h2", "house-library-title", item.title || "Untitled"));
            if (item.creator) details.append(element(doc, "p", "house-library-creator", item.creator));
            if (item.description) {
                details.append(element(doc, "p", "house-library-description", item.description));
            }
            const metadata = element(doc, "div", "house-library-meta");
            metadata.append(element(doc, "span", "house-library-format", displayFormat(item)));
            if (item.shelf) metadata.append(element(doc, "span", "house-library-shelf", item.shelf));
            if (Number.isFinite(Number(item.size_bytes))) {
                metadata.append(element(doc, "span", "house-library-size", formatLibraryFileSize(item.size_bytes)));
            }
            if (item.language) metadata.append(element(doc, "span", "house-library-language", item.language));
            if (item.series) metadata.append(element(doc, "span", "house-library-series", item.series));
            details.append(metadata);
            card.append(coverFrame, details);
            fragment.append(card);
        }
        this.itemsNode.replaceChildren(fragment);
    }
}
