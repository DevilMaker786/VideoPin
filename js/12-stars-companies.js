/* =====================================================
   STARS & COMPANIES PAGE
   Cards keep their existing navigation/behaviour. Clicking
   ONLY the card title opens a details/edit popup for the
   selected Female Star, Male Star, Studio, or Distributor.
===================================================== */

let scType = "female";   // "female" | "male" | "studio" | "distributor"
let scLetter = "all";    // "all" | "A".."Z"
let scSort = "default";  // "default" | "videos" | "locals"
let scDetailsMode = false;   // Details button: selected star on the left, its videos on the right
let scSelected = null;       // { type, name } of the last card selected

function initializeStarsCompaniesPage() {
    if (!$("scGrid")) return;

    buildScAlphabetButtons();
    initializeScBarEvents();
    initScSelectedInfo();
    initializeScSortEvents();
    initializeScCardEvents();
    initializeScCheckEvents();

    // stars.html opens on Female, companies.html on Studios (set via data-sc-default on <body>).
    scType = document.body.dataset.scDefault || scType;

    // Favorites is the default selector. Opening a star or company from a link (below) switches it off.
    scFavoritesOnly = true;
    scSort = "default";
    if ($("scSortSelect")) $("scSortSelect").value = "default";

    // Opened from a star or company link on the home page (stars.html?star=Name&type=female|male,
    // companies.html?company=Name&type=studio|distributor): select it and show its details.
    const params = new URLSearchParams(location.search);
    const starName = params.get("star");
    const companyName = params.get("company");
    if (starName || companyName) {
        const type = starName
            ? (params.get("type") === "male" ? "male" : "female")
            : (params.get("type") === "distributor" ? "distributor" : "studio");
        scType = type;
        scSelected = { type, name: starName || companyName };
        scDetailsMode = true;
        scFavoritesOnly = false;
    }

    syncScBarButtons();
    renderStarsCompanies();

    window.addEventListener("resize", () => {
        if (scEditInline) syncScInlineCardWidth();
        if (scDetailsMode) renderScSplit();
    });
}

function isCelebType(type) {
    return type === "female" || type === "male";
}

/* ==================== BUILDING THE LISTS ==================== */

// Which video field(s) feed each tab, and the shared "broken image -> show fallback" handler.
function getScVideoField(video, type) {
    return { female: video.femaleStars, male: video.maleStars, studio: video.studio, distributor: video.distributor }[type];
}

function hideBrokenImages(root, imgSelector, errorSelector) {
    root.querySelectorAll(imgSelector).forEach(img => {
        img.addEventListener("error", () => {
            img.style.display = "none";
            const error = img.parentElement?.querySelector(errorSelector);
            if (error) error.style.display = "flex";
        }, { once: true });
    });
}

// Counts videos (total / local) per name for one tab, with its thumbnail from the stars/companies databases.
function getScList(type) {
    const entries = new Map();

    videos.forEach(video => {
        const isLocal = isLocalVideo(video) ? 1 : 0;
        parseTags(getScVideoField(video, type)).forEach(name => {
            const key = name.toLowerCase();
            const entry = entries.get(key) || { name, gender: type, count: 0, localCount: 0 };
            entry.count++;
            entry.localCount += isLocal;
            entries.set(key, entry);
        });
    });

    return [...entries.values()]
        .map(entry => ({ ...entry, thumbnail: scThumbnails[type].get(entry.name.toLowerCase()) || "" }))
        .sort((a, b) => a.name.localeCompare(b.name));
}

function getCurrentScList() {
    return getScList(scType);
}

/* ==================== SC BAR ==================== */

function buildScAlphabetButtons() {
    const row = $("scAlphaRow");
    if (!row) return;

    // Avoid duplicate A-Z buttons if initialization ever runs again.
    row.querySelectorAll(".sc-letter:not([data-letter='all'])").forEach(button => button.remove());

    for (let i = 0; i < 26; i++) {
        const letter = String.fromCharCode(65 + i);
        const button = document.createElement("button");
        button.className = "sc-letter";
        button.dataset.letter = letter;
        button.textContent = letter;
        row.appendChild(button);
    }
}

let scFavoritesOnly = false;   // when on, the list shows only favorites of the current category
let scCommonOnly = false;      // companies page: when on, the list shows only names that are both a studio and a distributor

function initializeScBarEvents() {
    document.querySelectorAll(".sc-fav-filter-btn").forEach(button => {
        button.addEventListener("click", () => {
            if (scDetailsMode) {
                // Leaving Details by clicking the star always opens Favorites (it never toggles it off).
                scDetailsMode = false;
                scSelected = null;
                exitScInlineEdit();
                scFavoritesOnly = true;
            } else {
                scFavoritesOnly = !scFavoritesOnly;
            }
            if (scFavoritesOnly) scCommonOnly = false;
            // Favorites always start alphabetical; the user can still pick another sort afterwards.
            if (scFavoritesOnly) {
                scSort = "default";
                if ($("scSortSelect")) $("scSortSelect").value = "default";
            }
            syncScBarButtons();
            renderStarsCompanies();
        });
    });

    // Common (companies page only): toggles the names that are both a studio and a distributor.
    document.querySelectorAll(".sc-common-filter-btn").forEach(button => {
        button.addEventListener("click", () => {
            if (scDetailsMode) {
                scDetailsMode = false;
                scSelected = null;
                exitScInlineEdit();
                scCommonOnly = true;
            } else {
                scCommonOnly = !scCommonOnly;
            }
            if (scCommonOnly) {
                scFavoritesOnly = false;
                scSort = "default";
                if ($("scSortSelect")) $("scSortSelect").value = "default";
            }
            syncScBarButtons();
            renderStarsCompanies();
        });
    });

    $("scTypeSwitch")?.addEventListener("click", e => {
        const button = e.target.closest(".sc-type-btn");
        if (!button || button.classList.contains("sc-fav-filter-btn") || button.classList.contains("sc-common-filter-btn")) return;
        if (button.classList.contains("sc-details-mode-btn")) { toggleScDetailsMode(); return; }

        scType = button.dataset.type;
        scFavoritesOnly = false;
        scCommonOnly = false;
        scDetailsMode = false;
        scSelected = null;   // a selection belongs to one category; the Details selector hides until a new pick
        syncScBarButtons();
        renderStarsCompanies();
    });

    $("scAlphaRow")?.addEventListener("click", e => {
        const button = e.target.closest("[data-letter]");
        if (!button) return;

        scLetter = button.dataset.letter;
        syncScBarButtons();
        renderStarsCompanies();
    });
}

/* Filter bar: name and video count of the selected star/company, shown before the count.
   Clicking the name opens its inline details panel (the card no longer carries the name). */
function renderScSelectedInfo() {
    const box = $("scSelectedInfo");
    if (!box) return;
    if (!scSelected || !scDetailsMode) {
        box.hidden = true;
        box.innerHTML = "";
        return;
    }
    const { type, name } = scSelected;
    const item = getScList(type).find(entry => entry.name.toLowerCase() === name.toLowerCase())
        || { name, count: 0, localCount: 0 };
    const common = isCommonScName(name) && !isCelebType(type)
        ? '<span class="sc-common-badge" title="Studio and distributor: this name is in both lists, with its own IAFD and DATA 18 links for each">S+D</span>'
        : "";
    box.innerHTML = `
        <span class="sc-selected-name" title="Open details for ${escapeHTML(name)}">${escapeHTML(name)}</span>
        <span class="sc-selected-meta">${item.localCount}/${item.count} ${item.count === 1 ? "video" : "videos"}</span>
        ${common}`;
    box.hidden = false;
}

// Clicking the selected name in the filter bar opens its inline details panel.
function initScSelectedInfo() {
    $("scSelectedInfo")?.addEventListener("click", e => {
        if (!e.target.closest(".sc-selected-name") || !scSelected) return;
        openScDetailsModal(scSelected.type, scSelected.name);
    });
}

function syncScBarButtons() {
    // Only one selector is lit: Details replaces Female/Male while it is on.
    document.querySelectorAll("#scTypeSwitch .sc-type-btn[data-type]")
        .forEach(b => b.classList.toggle("active", !scFavoritesOnly && !scCommonOnly && !scDetailsMode && b.dataset.type === scType));
    const detailsButton = $("scDetailsModeBtn");
    if (detailsButton) {
        detailsButton.hidden = !scSelected;   // the Details selector appears only once a star/company is selected
        detailsButton.classList.toggle("active", scDetailsMode);
        detailsButton.setAttribute("aria-pressed", String(scDetailsMode));
    }
    renderScSelectedInfo();
    document.querySelectorAll(".sc-fav-filter-btn").forEach(button => {
        // In the selector group only one button is lit: Details replaces the Favorites star while it is on.
        const lit = scFavoritesOnly && !(scDetailsMode && button.closest("#scTypeSwitch"));
        button.classList.toggle("active", lit);
        button.setAttribute("aria-pressed", String(lit));
    });
    document.querySelectorAll(".sc-common-filter-btn").forEach(button => {
        const lit = scCommonOnly && !scDetailsMode;   // same rule as Favorites: Details replaces it while on
        button.classList.toggle("active", lit);
        button.setAttribute("aria-pressed", String(lit));
    });

    document.querySelectorAll(".sc-letter[data-letter]")
        .forEach(b => b.classList.toggle("active", b.dataset.letter === scLetter));
}

function initializeScSortEvents() {
    $("scSortSelect")?.addEventListener("change", e => {
        scSort = e.target.value;
        renderStarsCompanies();
    });
}

function initializeScCheckEvents() {
    $("scCheckBtn")?.addEventListener("click", checkStarsCompanies);
    $("scNameOnlyBtn")?.addEventListener("click", openScNameOnlyModal);
}

/* ==================== NAME-ONLY ENTRIES ====================
   Lists database entries that have a name but no thumbnail and no links,
   so they can be reviewed and deleted from the database files. */

// True when an entry has nothing except its name (no thumbnail and no link columns filled in).
function isNameOnlyDetails(details) {
    return ["Thumbnails", ...SC_LINK_COLUMNS].every(column => !cleanString(details[column]));
}

// Name-only entries for each Female / Male / Studio / Distributor database, sorted by name.
function getNameOnlyScResults() {
    return ["female", "male", "studio", "distributor"].map(type => ({
        type,
        label: getScTypeLabel(type),
        sheet: SC_SHEETS[type].sheet,
        entries: [...(scDetails[type]?.values() || [])]
            .filter(isNameOnlyDetails)
            .map(details => ({ type, name: cleanString(details.name) }))
            .filter(entry => entry.name)
            .sort((a, b) => a.name.localeCompare(b.name))
    }));
}

function ensureScNameOnlyModal() {
    if ($("scNameOnlyModal")) return;

    document.body.insertAdjacentHTML("beforeend", `
        <div id="scNameOnlyModal" class="modal sc-details-modal">
            <div class="modal-content sc-check-modal-content">
                <div class="sc-details-header">
                    <div>
                        <div class="sc-details-kicker">DATABASE CHECK</div>
                        <h2>Name-only Entries</h2>
                    </div>
                    <button id="closeScNameOnlyModal" class="modal-close" type="button" aria-label="Close">×</button>
                </div>
                <div id="scNameOnlyBody" class="sc-check-body"></div>
            </div>
        </div>
    `);

    $("closeScNameOnlyModal")?.addEventListener("click", closeScNameOnlyModal);
    $("scNameOnlyModal")?.addEventListener("click", e => {
        if (e.target === $("scNameOnlyModal")) closeScNameOnlyModal();
    });
}

function closeScNameOnlyModal() {
    $("scNameOnlyModal")?.classList.remove("show");
}

// Reloads the databases so the list reflects the saved files, then opens the modal.
async function openScNameOnlyModal() {
    try {
        await loadDatabase();
        renderScNameOnlyResults(getNameOnlyScResults());
        $("scNameOnlyModal")?.classList.add("show");
    } catch (error) {
        console.error("Name-only check failed:", error);
        showNotice(`Check failed: ${error.message}`);
    }
}

function renderScNameOnlyResults(results) {
    ensureScNameOnlyModal();
    const total = results.reduce((sum, result) => sum + result.entries.length, 0);
    const body = $("scNameOnlyBody");

    body.innerHTML = `
        <div class="sc-check-summary ${total ? "has-extra" : "clean"}">
            ${total
                ? `<strong>${total} name-only ${total === 1 ? "entry" : "entries"} found.</strong> These have no thumbnail and no links. Delete them here, or use "Delete all" below.`
                : `<strong>No name-only entries found.</strong> Every entry has a thumbnail or a link.`}
        </div>
        ${results.map(result => `
            <section class="sc-check-section">
                <div class="sc-check-section-title">
                    <span>${escapeHTML(result.label)}</span>
                    <span class="sc-check-count">${result.entries.length}</span>
                </div>
                ${result.entries.length
                    ? result.entries.map(entry => `
                        <div class="sc-check-entry sc-name-only-entry" data-sc-check-type="${escapeHTML(entry.type)}" data-sc-check-name="${escapeHTML(entry.name)}">
                            <div class="sc-check-entry-info">
                                <strong>${escapeHTML(entry.name)}</strong>
                                <span>${escapeHTML(result.sheet)}</span>
                            </div>
                            <button type="button" class="sc-check-delete-btn sc-name-only-delete" data-sc-delete="1">Delete</button>
                        </div>`).join("")
                    : `<div class="sc-check-none">No name-only entries</div>`}
            </section>`).join("")}
        <div class="sc-name-only-actions">
            <div id="scNameOnlyProgress" class="sc-name-only-progress" hidden></div>
            ${total ? `<button type="button" class="sc-check-delete-btn sc-name-only-delete" id="scNameOnlyDeleteAll">Delete all ${total}</button>` : ""}
        </div>
    `;

    body.querySelectorAll("[data-sc-delete='1']").forEach(button => {
        button.addEventListener("click", async () => {
            const entry = button.closest(".sc-check-entry");
            if (!entry) return;
            await deleteScDetails(entry.dataset.scCheckType, entry.dataset.scCheckName, { closeDetails: false });
            renderScNameOnlyResults(getNameOnlyScResults());
        });
    });

    $("scNameOnlyDeleteAll")?.addEventListener("click", () => deleteAllNameOnlyEntries());
}

// Deletes every name-only entry currently listed. Uses a fresh list (so entries already removed
// one by one are not sent again), shows progress, keeps going if one entry fails, and
// reports how many were deleted and which ones failed.
async function deleteAllNameOnlyEntries() {
    const list = getNameOnlyScResults().flatMap(result => result.entries);
    if (!list.length) return;
    if (!confirm(`Delete ${list.length} name-only ${list.length === 1 ? "entry" : "entries"} from the database?`)) return;

    setScNameOnlyBusy(true);
    const failed = [];
    let done = 0;
    for (const entry of list) {
        try {
            await apiJson(SC_API, { method: "DELETE", body: JSON.stringify({ type: entry.type, name: entry.name }) });
            const key = cleanString(entry.name).toLowerCase();
            scDetails[entry.type]?.delete(key);
            scThumbnails[entry.type]?.delete(key);
        } catch (error) {
            console.error(`Could not delete "${entry.name}":`, error);
            failed.push(entry.name);
        }
        done++;
        updateScNameOnlyProgress(`Deleting… ${done} / ${list.length}`);
    }

    renderStarsCompanies();
    renderScNameOnlyResults(getNameOnlyScResults());
    const message = failed.length
        ? `Deleted ${done - failed.length} of ${list.length}. ${failed.length} failed (see console).`
        : `Deleted ${list.length} name-only ${list.length === 1 ? "entry" : "entries"}.`;
    updateScNameOnlyProgress(message);
    showNotice(message);
    setScNameOnlyBusy(false);
}

// Shows a progress or result line in the name-only window.
function updateScNameOnlyProgress(text) {
    const line = $("scNameOnlyProgress");
    if (!line) return;
    line.textContent = text;
    line.hidden = !text;
}

// Disables the buttons while a bulk delete is running, so nothing is clicked twice.
function setScNameOnlyBusy(busy) {
    document.querySelectorAll("#scNameOnlyBody button").forEach(button => { button.disabled = busy; });
}

function getVideoNamesForScType(type) {
    const names = new Set();
    videos.forEach(video => {
        parseTags(getScVideoField(video, type)).forEach(name => {
            const key = cleanString(name).toLowerCase();
            if (key) names.add(key);
        });
    });
    return names;
}

function getExtraScEntries(type) {
    const usedNames = getVideoNamesForScType(type);
    return [...scDetails[type].values()]
        .filter(details => {
            const key = cleanString(details.name).toLowerCase();
            return key && !usedNames.has(key);
        })
        .map(details => ({ type, name: cleanString(details.name), details: { ...details } }))
        .sort((a, b) => a.name.localeCompare(b.name));
}

function getScCheckResults() {
    return Object.keys(SC_SHEETS).map(type => ({
        type,
        label: getScTypeLabel(type),
        sheet: SC_SHEETS[type].sheet,
        entries: getExtraScEntries(type)
    }));
}

function ensureScCheckModal() {
    if ($("scCheckModal")) return;

    document.body.insertAdjacentHTML("beforeend", `
        <div id="scCheckModal" class="modal sc-details-modal">
            <div class="modal-content sc-check-modal-content">
                <div class="sc-details-header">
                    <div>
                        <div class="sc-details-kicker">DATABASE CHECK</div>
                        <h2>Extra Stars & Companies Entries</h2>
                    </div>
                    <button id="closeScCheckModal" class="modal-close" type="button" aria-label="Close">×</button>
                </div>
                <div id="scCheckBody" class="sc-check-body"></div>
            </div>
        </div>
    `);

    $("closeScCheckModal")?.addEventListener("click", closeScCheckModal);
    $("scCheckModal")?.addEventListener("click", e => {
        if (e.target === $("scCheckModal")) closeScCheckModal();
    });
}

function closeScCheckModal() {
    $("scCheckModal")?.classList.remove("show");
}

function renderScCheckResults(results) {
    ensureScCheckModal();
    const total = results.reduce((sum, result) => sum + result.entries.length, 0);
    const body = $("scCheckBody");

    body.innerHTML = results.map(result => {
        const entries = result.entries.length
            ? result.entries.map(entry => {
                const thumb = entry.details["Thumbnails"]
                    ? `<img class="sc-check-thumbnail-image" src="${escapeHTML(normalizeVideoUrl(entry.details["Thumbnails"]))}" alt="">
                       <div class="thumbnail-error sc-check-thumbnail-error" style="display:none;">Thumbnail unavailable</div>`
                    : `<div class="thumbnail-error sc-check-thumbnail-error">No thumbnail</div>`;
                return `
                    <div class="sc-check-entry" data-sc-check-type="${escapeHTML(entry.type)}" data-sc-check-name="${escapeHTML(entry.name)}">
                        <div class="sc-check-entry-thumb">${thumb}</div>
                        <div class="sc-check-entry-info">
                            <strong>${escapeHTML(entry.name)}</strong>
                            <span>${escapeHTML(result.sheet)}</span>
                        </div>
                        <button type="button" class="sc-check-delete-btn" data-sc-delete="1">Delete</button>
                    </div>`;
            }).join("")
            : `<div class="sc-check-none">No extra entries</div>`;

        return `
            <section class="sc-check-section">
                <div class="sc-check-section-title">
                    <span>${escapeHTML(result.label)}</span>
                    <span class="sc-check-count">${result.entries.length}</span>
                </div>
                ${entries}
            </section>`;
    }).join("");

    body.insertAdjacentHTML("afterbegin", `
        <div class="sc-check-summary ${total ? "has-extra" : "clean"}">
            ${total ? `<strong>${total} extra ${total === 1 ? "entry" : "entries"} found.</strong> These are in the Stars &amp; Companies databases but are not used by any video.` : `<strong>No extra entries found.</strong> All four databases match the names used by the videos.`}
        </div>
    `);

    hideBrokenImages(body, ".sc-check-thumbnail-image", ".sc-check-thumbnail-error");

    body.querySelectorAll("[data-sc-delete='1']").forEach(button => {
        button.addEventListener("click", async () => {
            const entry = button.closest(".sc-check-entry");
            if (!entry) return;
            const type = entry.dataset.scCheckType;
            const name = entry.dataset.scCheckName;
            await deleteScDetails(type, name, { closeDetails: false });
            renderScCheckResults(getScCheckResults());
        });
    });
}

async function checkStarsCompanies() {
    try {
        // loadDatabase reloads the four JSON databases 
        // before checking, so the result always reflects the latest saved data.
        await loadDatabase();
        renderScCheckResults(getScCheckResults());
        $("scCheckModal")?.classList.add("show");
    } catch (error) {
        console.error("Stars & Companies check failed:", error);
        showNotice(`Check failed: ${error.message}`);
    }
}

function sortScList(list) {
    if (scSort === "videos") {
        return [...list].sort((a, b) =>
            b.count - a.count || a.name.localeCompare(b.name)
        );
    }

    if (scSort === "locals") {
        return [...list].sort((a, b) =>
            b.localCount - a.localCount || a.name.localeCompare(b.name)
        );
    }

    return list;
}

/* ==================== CARD TITLE CLICK ==================== */

function initializeScCardEvents() {
    // Clicking a card selects it (no navigation). Clicking its name opens the inline details, as before.
    $("scGrid")?.addEventListener("click", e => {
        const card = e.target.closest(".sc-card");
        if (!card) return;
        e.preventDefault();
        const onName = !!e.target.closest(".sc-name");

        if (card.dataset.scNew) {
            if (onName) openScNewEntryModal(card.dataset.scType, card.dataset.scPath, card.dataset.scName);
            return;
        }

        scSelected = { type: card.dataset.scType, name: card.dataset.scName };
        if (onName) {
            // The name still opens the inline details/edit panel under the card, as before.
            e.stopPropagation();
            syncScBarButtons();   // show the Details selector now that a star is selected
            openScDetailsModal(scSelected.type, scSelected.name);
        } else {
            // Any other part of the card goes straight to the details view.
            setScDetailsMode(true);
        }
    });

    // Links in the details view open in a new tab.
    $("scSplitLeft")?.addEventListener("click", e => {
        if (e.target.closest(".sc-thumb-fav-btn")) {
            e.preventDefault();
            e.stopPropagation();
            if (scSelected) toggleScFavorite(scSelected.type, scSelected.name);
            return;
        }
        if (e.target.closest(".sc-split-edit-btn")) {
            e.preventDefault();
            e.stopPropagation();
            // The panel opens at the top of the right column (placeScInlinePanel handles the Details view).
            if (scSelected) openScEditInline({ type: scSelected.type, name: scSelected.name }, scSelected.type, scSelected.name, getScDetails(scSelected.type, scSelected.name));
            return;
        }
        const button = e.target.closest("[data-sc-link]");
        if (button?.dataset.scLink) window.open(button.dataset.scLink, "_blank", "noopener");
    });
}

// Clicking the Details selector again deselects it: the grid returns with the category lit,
// and the selection is cleared so the Details selector hides until a star is picked again.
function toggleScDetailsMode() {
    setScDetailsMode(!scDetailsMode);
}

function setScDetailsMode(on) {
    scDetailsMode = on;
    if (!on) scSelected = null;
    exitScInlineEdit();
    syncScBarButtons();
    renderStarsCompanies();
}

// Details view: the selected star/company card and its links on the left, every video of it on the right.
function renderScSplit() {
    const left = $("scSplitLeft");
    const right = $("scSplitVideos");
    if (!left || !right) return;

    if (!scSelected) {
        left.innerHTML = `<div class="sc-split-empty">Select a star or company to see its details.</div>`;
        right.innerHTML = "";
        return;
    }

    const { type, name } = scSelected;
    const item = getScList(type).find(entry => entry.name.toLowerCase() === name.toLowerCase())
        || { name, gender: type, count: 0, localCount: 0, thumbnail: scThumbnails[type].get(name.toLowerCase()) || "" };
    left.innerHTML = `
        <div class="sc-split-card">
            ${createScCard(item, isCelebType(type), false)}
            <button type="button" class="sc-thumb-fav-btn" id="scSplitFavBtn"></button>
            <button type="button" class="sc-split-edit-btn" id="scSplitEditBtn" aria-label="Edit">✎ Edit</button>
        </div>
        <div class="sc-split-links">${scSplitLinksHTML(type, name)}</div>`;
    hideBrokenImages(left, ".sc-thumbnail-image", ".sc-thumbnail-error");
    hydrateLinkPreviews(left);
    paintScSplitFavorite(type, name);

    const videoList = sortVideos(videos.filter(video =>
        parseTags(getScVideoField(video, type)).some(tag => tag.toLowerCase() === name.toLowerCase())
    ));
    if (!videoList.length) {
        right.innerHTML = `<div class="empty-message">No videos for ${escapeHTML(name)}.</div>`;
        return;
    }
    const columnCount = Math.max(1, Math.min(5, Math.floor(right.parentElement.clientWidth / 210)));
    fillVideoGrid(right, videoList, columnCount);
}

function scSplitLinksHTML(type, name) {
    const details = getScDetails(type, name);
    const links = SC_LINK_COLUMNS
        .filter(column => details[column])
        .map(column => linkPreviewButtonHTML(details[column]))
        .join("");
    return links || `<div class="sc-details-empty">No links added.</div>`;
}

/* ==================== RENDER ==================== */

function renderStarsCompanies() {
    const grid = $("scGrid");
    if (!grid) return;

    // The inline edit panel lives inside the grid; move it out before the cards are rebuilt.
    if (scEditInline) detachScInlinePanel();

    const query = searchText.trim().toLowerCase();
    const isCeleb = isCelebType(scType);
    let list, countText, emptyText;

    const sourceList = scFavoritesOnly ? getFavoriteScList() : scCommonOnly ? getCommonScList() : getCurrentScList();
    list = sortScList(sourceList.filter(item =>
        (scLetter === "all" || item.name[0].toUpperCase() === scLetter) &&
        (!query || item.name.toLowerCase().includes(query))
    ));
    const [singular, plural] = isCeleb ? ["celebrity", "celebrities"] : ["company", "companies"];
    countText = `${list.length} ${list.length === 1 ? singular : plural}`;
    emptyText = `No ${plural} found.`;
    grid.innerHTML = list.map(item => createScCard(item, isCeleb)).join("");

    if ($("scResultCount")) {
        $("scResultCount").textContent = countText;
        $("scResultCount").hidden = scDetailsMode;   // the Details selector shows no celebrities/companies count
    }
    renderScSelectedInfo();
    hideBrokenImages(grid, ".sc-thumbnail-image", ".sc-thumbnail-error");

    const emptyMessage = $("scEmptyMessage");
    if (emptyMessage) {
        emptyMessage.textContent = emptyText;
        emptyMessage.style.display = list.length ? "none" : "block";
    }

    grid.hidden = scDetailsMode;
    const split = $("scSplit");
    if (split) split.hidden = !scDetailsMode;
    if (scDetailsMode) renderScSplit();

    // Put the inline edit panel back under its card; close it if that card is no longer listed.
    if (scEditInline && !placeScInlinePanel()) closeScDetailsModal();
}

/* Per-entry Fit / Fill for studio and distributor thumbnails, stored in this browser by type + name.
   "crop" (the default) is not stored. */
const SC_FIT_STORAGE_KEY = "videopin.thumbFit";

function readThumbFitMap() {
    try { return JSON.parse(localStorage.getItem(SC_FIT_STORAGE_KEY) || "{}") || {}; }
    catch { return {}; }
}

function getThumbFit(type, name) {
    return readThumbFitMap()[`${type}:${name}`] || "crop";
}

function setThumbFit(type, name, mode) {
    const map = readThumbFitMap();
    if (mode === "crop") delete map[`${type}:${name}`];
    else map[`${type}:${name}`] = mode;
    try { localStorage.setItem(SC_FIT_STORAGE_KEY, JSON.stringify(map)); } catch { /* storage blocked: not saved */ }
}

// True when a company name is in both the studios and the distributors databases.
function isCommonScName(name) {
    const key = cleanString(name).toLowerCase();
    return !!key && scDetails.studio.has(key) && scDetails.distributor.has(key);
}

function createScCard(item, isCeleb, showCaption = true) {
    const thumb = item.thumbnail
        ? `<img class="sc-thumbnail-image" src="${escapeHTML(item.thumbnail)}" alt="">
           <div class="thumbnail-error sc-thumbnail-error" style="display:none;">Thumbnail unavailable</div>`
        : `<div class="thumbnail-error sc-thumbnail-error">No thumbnail</div>`;

    const thumbClass = isCeleb ? "sc-thumb" : "sc-thumb sc-thumb-wide";
    const cardType = item.gender || scType;
    const fitAttr = ` data-fit="${getThumbFit(cardType, item.name)}"`;

    return `
        <a class="sc-card"
           data-sc-type="${escapeHTML(cardType)}"
           data-sc-name="${escapeHTML(item.name)}">
            <div class="${thumbClass}"${fitAttr}>${thumb}</div>
            ${showCaption ? `
            <div class="sc-name" title="${escapeHTML(item.name)}">${escapeHTML(item.name)}</div>
            <div class="sc-meta">
                <span>${item.localCount}/${item.count} ${item.count === 1 ? "video" : "videos"}</span>
                ${isCommonScName(item.name) && !isCeleb ? '<span class="sc-common-badge" title="Studio and distributor: this name is in both lists, with its own IAFD and DATA 18 links for each">S+D</span>' : ""}
            </div>` : ""}
        </a>`;
}

// One card per unlinked image found by the "New" scan. Clicking its title opens the same
// details modal in "add" mode (openScNewEntryModal) instead of the usual read-only view,
// since there's no existing Female/Male/Studio/Distributor entry to show yet.
function createScNewImageCard(item, isCeleb) {
    const thumbClass = isCeleb ? "sc-thumb" : "sc-thumb sc-thumb-wide";

    return `
        <a class="sc-card sc-card-new"
           href="#"
           data-sc-new="1"
           data-sc-type="${escapeHTML(scType)}"
           data-sc-path="${escapeHTML(item.path)}"
           data-sc-name="${escapeHTML(item.name)}">
            <div class="${thumbClass}">
                <img class="sc-thumbnail-image" src="${escapeHTML(item.path)}" alt="">
                <div class="thumbnail-error sc-thumbnail-error" style="display:none;">Thumbnail unavailable</div>
            </div>
            <div class="new-badge" title="Not linked to any ${escapeHTML(getScTypeLabel(scType))} entry">🆕 New</div>
            <div class="sc-name" title="Click to name and link this image">${escapeHTML(item.name)}</div>
            <div class="sc-meta">Not linked yet</div>
        </a>`;
}

/* ==================== DETAILS MODAL ==================== */

// Label shown for a link column. Studios and distributors have their own IAFD and DATA 18 links,
// e.g. "IAFD-Studios" or "DATA 18-Distributors"; the other columns keep their name.
function scLinkLabel(type, column) {
    const suffix = { studio: "Studios", distributor: "Distributors" }[type];
    if (suffix && (column === "IAFD" || column === "DATA 18")) return `${column}-${suffix}`;
    return column;
}

function getScTypeLabel(type) {
    return {
        female: "Female Star",
        male: "Male Star",
        studio: "Studio",
        distributor: "Distributor"
    }[type] || "Details";
}

function ensureScDetailsModal() {
    if ($("scDetailsModal")) return;

    document.body.insertAdjacentHTML("beforeend", `
        <div id="scDetailsModal" class="modal sc-details-modal">
            <div class="modal-content sc-details-modal-content">
                <div class="sc-details-header">
                    <div>
                        <div id="scDetailsKicker" class="sc-details-kicker">DETAILS</div>
                        <h2 id="scDetailsTitle">Details</h2>
                    </div>
                    <button id="closeScDetailsModal" class="modal-close" type="button" aria-label="Close">×</button>
                </div>

                <div id="scDetailsBody" class="sc-details-body"></div>
            </div>
        </div>
    `);

    $("closeScDetailsModal")?.addEventListener("click", closeScDetailsModal);

    $("scDetailsModal")?.addEventListener("click", e => {
        if (e.target === $("scDetailsModal")) closeScDetailsModal();
    });
}

// Opens a star/company's details as an inline panel directly under its card (no popup).
function openScDetailsModal(type, name) {
    ensureScDetailsModal();
    exitScInlineEdit();

    const details = getScDetails(type, name);
    currentScDetails = { type, name, details: { ...details } };

    $("scDetailsKicker").textContent = getScTypeLabel(type).toUpperCase();
    $("scDetailsTitle").textContent = name;

    renderScDetailsView(type, details);

    scInlineAnchor = { type, name };
    scEditInline = true;
    if (!placeScInlinePanel()) {
        // The card isn't on screen, so fall back to the popup rather than show nothing.
        exitScInlineEdit();
        $("scDetailsModal").classList.add("show");
    }
}

// Opens the details modal directly in "add" mode for an image found by the "New" scan:
// the Thumbnail is pre-filled with that image's path and the name is left for the user to
// type, since the image isn't linked to a Female/Male/Studio/Distributor entry yet.
function openScNewEntryModal(type, imagePath, suggestedName) {
    ensureScDetailsModal();

    const details = {
        name: suggestedName,
        Thumbnails: imagePath,
        ...Object.fromEntries(SC_LINK_COLUMNS.map(column => [column, ""]))
    };
    currentScDetails = { type, name: "", details: { ...details } };

    openScEditInline({ type, name: suggestedName, path: imagePath }, type, suggestedName, details, { isNew: true });
}

function renderScDetailsView(type, details) {
    // A name that is both a studio and a distributor shows its IAFD / DATA 18 links for both roles in this one panel.
    const name = currentScDetails.name;
    const isCommon = (type === "studio" || type === "distributor") && isCommonScName(name);
    const linkItems = isCommon
        ? [
            ...["studio", "distributor"].flatMap(role => {
                const roleDetails = getScDetails(role, name);
                return ["IAFD", "DATA 18"]
                    .filter(column => roleDetails[column])
                    .map(column => ({ url: roleDetails[column], label: scLinkLabel(role, column) }));
            }),
            ...SC_LINK_COLUMNS
                .filter(column => column !== "IAFD" && column !== "DATA 18" && details[column])
                .map(column => ({ url: details[column], label: column }))
        ]
        : SC_LINK_COLUMNS
            .filter(column => details[column])
            .map(column => ({ url: details[column], label: scLinkLabel(type, column) }));

    const links = linkItems
        .map(item => linkPreviewButtonHTML(item.url))
        .join("");

    // The details panel shows only the links (no thumbnail).
    $("scDetailsBody").innerHTML = `
        <div class="sc-details-main">
            <div class="sc-details-links">
                ${links || `<div class="sc-details-empty">No links added.</div>`}
            </div>
        </div>
    `;

    // Favorite star and Edit sit in the header, just left of the close (×) button.
    clearScHeaderActions();
    $("closeScDetailsModal").insertAdjacentHTML("beforebegin", `
        <div class="sc-details-header-actions">
            <button id="scDetailsFavBtn" class="sc-details-fav-btn" type="button"></button>
            <button id="scDetailsEditBtn" class="sc-details-edit-btn" type="button">✎ Edit</button>
        </div>
    `);
    paintScFavorite(type, currentScDetails.name);
    $("scDetailsFavBtn")?.addEventListener("click", e => {
        e.stopPropagation();
        toggleScFavorite(type, currentScDetails.name);
    });

    $("scDetailsBody").querySelectorAll(".sc-detail-link").forEach(button => {
        button.addEventListener("click", e => {
            e.stopPropagation();
            const url = button.dataset.scLink;
            if (url) window.open(url, "_blank", "noopener");
        });
    });
    hydrateLinkPreviews($("scDetailsBody"));

    $("scDetailsEditBtn")?.addEventListener("click", () => {
        openScEditInline({ type, name: currentScDetails.name }, type, currentScDetails.name, getScDetails(type, currentScDetails.name));
    });
}

/* Favorites from every category on the current page (Female + Male, or Studio + Distributor). */
function getFavoriteScList() {
    const types = [...document.querySelectorAll("#scTypeSwitch .sc-type-btn[data-type]")]
        .map(b => b.dataset.type);
    const seen = new Set();
    const favorites = types.flatMap(type => getScList(type).filter(item =>
        getScDetails(type, item.name).favorite === true
    )).filter(item => {
        // Studio and distributor share one record, so a common name is listed once.
        const isCompany = item.gender === "studio" || item.gender === "distributor";
        const id = isCompany ? cleanString(item.name).toLowerCase() : `${item.gender}|${cleanString(item.name).toLowerCase()}`;
        if (seen.has(id)) return false;
        seen.add(id);
        return true;
    });
    return favorites.sort((a, b) => a.name.localeCompare(b.name));
}

/* Common (companies page): names that are both a studio and a distributor. Each name is listed once,
   and its video counts include a video that lists it as either studio or distributor. */
function getCommonScList() {
    const entries = new Map();

    videos.forEach(video => {
        const isLocal = isLocalVideo(video) ? 1 : 0;
        const names = new Map();   // lowercase key -> display name, so one video counts a name once
        [...parseTags(video.studio), ...parseTags(video.distributor)].forEach(name => {
            const key = name.toLowerCase();
            if (!names.has(key)) names.set(key, name);
        });
        names.forEach((name, key) => {
            if (!isCommonScName(name)) return;
            const entry = entries.get(key) || { name, gender: "distributor", count: 0, localCount: 0 };
            entry.count++;
            entry.localCount += isLocal;
            entries.set(key, entry);
        });
    });

    return [...entries.entries()]
        .map(([key, entry]) => ({
            ...entry,
            thumbnail: scThumbnails.distributor.get(key) || scThumbnails.studio.get(key) || ""
        }))
        .sort((a, b) => a.name.localeCompare(b.name));
}

/* Shows the favorite star for the open entry: ☆ when not a favorite, ★ when it is. */
function paintScSplitFavorite(type, name) {
    const button = $("scSplitFavBtn");
    if (!button) return;
    const on = getScDetails(type, name).favorite === true;
    const label = on ? "Remove from favorites" : "Add to favorites";
    button.textContent = on ? "★" : "☆";
    button.classList.toggle("is-on", on);
    button.setAttribute("aria-pressed", String(on));
    button.setAttribute("aria-label", label);
    button.title = label;
}

function paintScFavorite(type, name) {
    paintScSplitFavorite(type, name);
    const button = $("scDetailsFavBtn");
    if (!button) return;
    const on = getScDetails(type, name).favorite === true;
    const label = on ? "Remove from favorites" : "Add to favorites";
    button.textContent = on ? "★" : "☆";
    button.classList.toggle("is-on", on);
    button.setAttribute("aria-pressed", String(on));
    button.setAttribute("aria-label", label);
    button.title = label;
}

/* Flips an entry's favorite flag, saves it, and reverts if the save fails.
   A studio/distributor name shares one record, so both roles are updated together. */
async function toggleScFavorite(type, name) {
    const isCompany = type === "studio" || type === "distributor";
    const roles = isCompany && isCommonScName(name) ? ["studio", "distributor"] : [type];
    const id = cleanString(name).toLowerCase();
    const previous = getScDetails(type, name).favorite === true;
    const next = !previous;

    const setLocal = value => roles.forEach(role => {
        const entry = getScDetails(role, name);
        entry.favorite = value;
        scDetails[role].set(id, entry);
    });

    setLocal(next);
    paintScFavorite(type, name);
    try {
        await apiJson(`${SC_API}/favorite`, {
            method: "PUT",
            body: JSON.stringify({ type, name, favorite: next })
        });
        showNotice(next ? "Added to favorites." : "Removed from favorites.");
    } catch (error) {
        setLocal(previous);
        paintScFavorite(type, name);
        alert(`Could not save favorite: ${error.message}`);
    }
}

/* Removes the Cancel / Save buttons from the header (they are re-added while editing). */
function clearScHeaderActions() {
    $("scDetailsModal")?.querySelector(".sc-details-header-actions")?.remove();
}

/* Fit / Fill buttons for a studio or distributor, shown in the details footer left of Edit. */
function renderScFitControls() {
    return `
        <div class="sc-align-controls" title="Thumbnail alignment (studios and distributors)">
            <button type="button" class="settings-seg" data-sc-fit="fit" title="Show the whole image inside the thumbnail">Fit</button>
            <button type="button" class="settings-seg" data-sc-fit="fill" title="Stretch the image to fill the whole thumbnail">Fill</button>
        </div>`;
}

// Updates the open popup and the matching card without re-rendering the grid.
function applyScEntryFit(type, name, mode) {
    $("scDetailsBody")?.querySelector(".sc-details-thumbnail, .sc-edit-thumb-preview")?.setAttribute("data-fit", mode);
    document.querySelectorAll(".sc-card").forEach(card => {
        if (card.dataset.scType === type && card.dataset.scName === name) {
            card.querySelector(".sc-thumb")?.setAttribute("data-fit", mode);
        }
    });
}

function initializeScFitControls(footer) {
    // Fit and Fill apply to the open entry only; clicking the active one turns it off (back to crop).
    footer.querySelectorAll("[data-sc-fit]").forEach(button => {
        button.addEventListener("click", () => {
            if (!currentScDetails) return;
            const { type, name } = currentScDetails;
            const mode = button.dataset.scFit;
            const next = getThumbFit(type, name) === mode ? "crop" : mode;
            setThumbFit(type, name, next);
            applyScEntryFit(type, name, next);
            markScFitSelected(footer);
        });
    });
    markScFitSelected(footer);
}

function markScFitSelected(root) {
    const current = currentScDetails ? getThumbFit(currentScDetails.type, currentScDetails.name) : "crop";
    root.querySelectorAll("[data-sc-fit]").forEach(button =>
        button.classList.toggle("selected", current === button.dataset.scFit));
}

function renderScEditView(type, name, details, options = {}) {
    const isNew = !!options.isNew;
    // Preview shape matches the card: companies cards are 16:9, stars cards are square.
    const isWideThumb = type === "studio" || type === "distributor";
    // Fit/Fill and the shared field layout appear for both stars and companies.
    const isWideType = true;

    $("scDetailsKicker").textContent = isNew
        ? `NEW ${getScTypeLabel(type).toUpperCase()}`
        : `EDIT ${getScTypeLabel(type).toUpperCase()}`;
    $("scDetailsTitle").textContent = isNew ? "Link this image" : name;

    // Edit panel header: the same S+D badge as the card, shown just before Cancel when the name is both a studio and a distributor.
    const showCommonBadge = !isNew && (type === "studio" || type === "distributor") && isCommonScName(name);
    const commonBadgeHtml = showCommonBadge
        ? '<span class="sc-common-badge sc-common-badge-header" title="Studio and distributor: this name is in both lists, with its own IAFD and DATA 18 links for each">S+D</span>'
        : "";

    // A name that is both a studio and a distributor gets all four IAFD / DATA 18 boxes; otherwise only this role's two.
    const isCommonEdit = !isNew && (type === "studio" || type === "distributor") && isCommonScName(name);
    const linkFields = isCommonEdit
        ? [
            ["IAFD-Studios", "IAFD-Studios"], ["IAFD-Distributors", "IAFD-Distributors"],
            ["DATA 18-Studios", "DATA 18-Studios"], ["DATA 18-Distributors", "DATA 18-Distributors"],
            ...SC_LINK_COLUMNS.filter(column => column !== "IAFD" && column !== "DATA 18").map(column => [column, column])
        ]
        : SC_LINK_COLUMNS.map(column => [column, scLinkLabel(type, column)]);
    const fields = [["Thumbnails", "Thumbnail link"], ...linkFields];

    const thumbCellHtml = `
        <div class="sc-edit-field sc-edit-thumb-cell">
            <span>Thumbnail</span>
            <div class="sc-thumb sc-edit-thumb-preview${isWideThumb ? " sc-thumb-wide" : ""}" data-fit="${getThumbFit(type, name)}">
                <img id="scEditThumbImg" alt="">
                <span id="scEditThumbText" class="sc-edit-thumb-text">No thumbnail</span>
            </div>
            ${renderScFitControls()}
        </div>
    `;

    $("scDetailsBody").innerHTML = `
        <form id="scDetailsEditForm" class="sc-details-edit-form">
            <div class="sc-edit-layout">
            <div class="sc-edit-thumb-col">${thumbCellHtml}</div>
            <div class="sc-edit-fields">
                ${isNew ? `
                    <label class="sc-edit-field">
                        <span>Name</span>
                        <div class="sc-edit-field-row">
                            <input type="text"
                                   id="scNewNameInput"
                                   value="${escapeHTML(name || "")}"
                                   placeholder="${escapeHTML(getScTypeLabel(type))} name"
                                   autocomplete="off">
                            <button type="button"
                                    class="paste-btn sc-paste-btn"
                                    data-paste-target="scNewNameInput"
                                    title="Paste from clipboard">📋</button>
                        </div>
                    </label>
                ` : ""}
                ${(() => {
                    const renderField = ([key, label]) => `
                    <label class="sc-edit-field">
                        <span>${escapeHTML(label)}</span>
                        <div class="sc-edit-field-row">
                            <input type="text"
                                   id="scEditInput_${escapeHTML(key)}"
                                   data-sc-field="${escapeHTML(key)}"
                                   value="${escapeHTML(details[key] || "")}"
                                   autocomplete="off">
                            <button type="button"
                                    class="paste-btn sc-paste-btn"
                                    data-paste-target="scEditInput_${escapeHTML(key)}"
                                    title="Paste from clipboard">📋</button>
                        </div>
                    </label>
                `;
                    if (!isWideType) return fields.map(renderField).join("");
                    // Wide types: Thumbnail link, Website, IAFD and DATA 18 share one row; the rest follow below.
                    const topFields = fields.slice(0, 4);
                    const restFields = fields.slice(4);
                    return `<div class="sc-edit-thumb-row">${topFields.map(renderField).join("")}</div>${restFields.map(renderField).join("")}`;
                })()}
            </div>
            </div>
        </form>
    `;

    $("scEditInput_Thumbnails")?.addEventListener("input", e => updateScThumbPreview(e.target.value));
    updateScThumbPreview(details.Thumbnails);
    if (isWideType) initializeScFitControls($("scDetailsEditForm"));

    // Cancel / Save sit in the header, just left of the close button, while editing.
    clearScHeaderActions();
    $("closeScDetailsModal").insertAdjacentHTML("beforebegin", `
        <div class="sc-details-header-actions">
            ${commonBadgeHtml}
            <button id="scDetailsCancelBtn" class="sc-details-cancel-btn" type="button">Cancel</button>
            <button id="scDetailsSaveBtn" class="sc-details-save-btn" type="button">${isNew ? "Add" : "Save Changes"}</button>
        </div>
    `);

    $("scDetailsCancelBtn")?.addEventListener("click", closeScDetailsModal);

    $("scDetailsSaveBtn")?.addEventListener("click", async () => {
        const values = {};
        $("scDetailsEditForm").querySelectorAll("[data-sc-field]").forEach(input => {
            values[input.dataset.scField] = input.value.trim();
        });

        const finalName = isNew ? ($("scNewNameInput")?.value || "").trim() : name;
        if (isNew && !finalName) {
            alert("Enter a name before saving.");
            return;
        }

        await updateScDetails(type, finalName, values);

        // Refresh the card thumbnail immediately without changing any other card behaviour.
        // For a brand-new entry this also drops its image out of the "New" scan, since it's
        // now referenced by scThumbnails.
        renderStarsCompanies();

        closeScDetailsModal();
    });
}

// Loads the thumbnail link into the preview box above the Thumbnail field.
function updateScThumbPreview(value) {
    const img = $("scEditThumbImg");
    const text = $("scEditThumbText");
    if (!img || !text) return;

    const url = normalizeVideoUrl(String(value || "").trim());
    img.style.display = "none";
    text.style.display = "";

    if (!url) {
        img.removeAttribute("src");
        text.textContent = "No thumbnail";
        return;
    }

    text.textContent = "Loading…";
    img.onload = () => { img.style.display = "block"; text.style.display = "none"; };
    img.onerror = () => { img.style.display = "none"; text.textContent = "Thumbnail unavailable"; };
    img.src = url;
}

async function deleteScDetails(type, name, options = {}) {
    const key = cleanString(name).toLowerCase();
    try {
        const result = await apiJson(SC_API, {
            method: "DELETE",
            body: JSON.stringify({ type, name })
        });

        scDetails[type]?.delete(key);
        scThumbnails[type]?.delete(key);
        renderStarsCompanies();

        if (options.closeDetails !== false) closeScDetailsModal();
        showNotice(`${getScTypeLabel(type)} deleted.`);
        return result;
    } catch (error) {
        console.error("Stars/Companies delete failed:", error);
        showNotice(`Delete failed: ${error.message}`);
        throw error;
    }
}

function closeScDetailsModal() {
    exitScInlineEdit();
    currentScDetails = null;
}

/* ==================== INLINE EDIT PANEL ====================
   The edit form uses the same #scDetailsModal element, but while editing it is moved into
   the grid as a full-width row under its card instead of being shown as a popup. */

let scEditInline = false;   // true while the edit form is shown in the grid
let scInlineAnchor = null;  // { type, name, path? } of the card the panel sits under

function openScEditInline(anchor, type, name, details, options = {}) {
    ensureScDetailsModal();
    exitScInlineEdit();
    renderScEditView(type, name, details, options);

    scInlineAnchor = anchor;
    scEditInline = true;
    if (!placeScInlinePanel()) {
        // The card isn't on screen, so fall back to the popup rather than show nothing.
        exitScInlineEdit();
        $("scDetailsModal").classList.add("show");
    }
}

// Puts the panel in the grid, full width, directly after the row that holds its card.
function placeScInlinePanel() {
    const grid = $("scGrid");
    const modal = $("scDetailsModal");
    if (!modal || !scInlineAnchor) return false;

    // Details view: the panel goes at the top of the right column, above the videos.
    // It closes if the selection has changed since it was opened.
    if (scDetailsMode) {
        const right = document.querySelector("#scSplit .sc-split-right");
        const sameEntry = scSelected
            && scInlineAnchor.type === scSelected.type
            && scInlineAnchor.name === scSelected.name;
        if (!right || !sameEntry) return false;

        // Keep the page where it is: the panel is inserted without scrolling.
        const scrollX = window.scrollX;
        const scrollY = window.scrollY;
        modal.classList.add("sc-inline", "sc-split-inline");
        right.insertBefore(modal, right.firstChild);
        syncScInlineCardWidth();
        window.scrollTo(scrollX, scrollY);
        return true;
    }

    if (!grid) return false;

    const { type, name, path } = scInlineAnchor;
    const card = [...grid.querySelectorAll(".sc-card")].find(c =>
        c.dataset.scType === type &&
        (path ? c.dataset.scPath === path : (!c.dataset.scNew && c.dataset.scName === name))
    );
    if (!card) return false;

    let rowEnd = card;
    while (rowEnd.nextElementSibling?.classList.contains("sc-card") &&
           rowEnd.nextElementSibling.offsetTop === card.offsetTop) {
        rowEnd = rowEnd.nextElementSibling;
    }

    modal.classList.add("sc-inline");
    grid.insertBefore(modal, rowEnd.nextElementSibling);
    // While a panel is open, the other cards are blurred; the selected card and the panel stay sharp.
    grid.classList.add("sc-has-panel");
    grid.querySelectorAll(".sc-card-active").forEach(c => c.classList.remove("sc-card-active"));
    card.classList.add("sc-card-active");
    syncScInlineCardWidth();
    modal.scrollIntoView({ behavior: "smooth", block: "nearest" });
    return true;
}

// Makes the thumbnail column exactly as wide as a card in the grid.
function syncScInlineCardWidth() {
    const modal = $("scDetailsModal");
    // In the Details view the grid is hidden, so measure the thumbnail on the left instead.
    const card = scDetailsMode
        ? document.querySelector("#scSplitLeft .sc-thumb")
        : $("scGrid")?.querySelector(".sc-card");
    if (!modal || !card) return;
    // The Details view's edit thumbnail is 41% of the left card's width (43% reduced by a further 5%).
    const scale = scDetailsMode ? 0.41 : 1;
    modal.style.setProperty("--sc-card-w", `${Math.round(card.offsetWidth * scale)}px`);
}

// Moves the form back out of the grid to <body> (hidden) without changing the editing state.
function detachScInlinePanel() {
    const modal = $("scDetailsModal");
    $("scGrid")?.classList.remove("sc-has-panel");
    $("scGrid")?.querySelectorAll(".sc-card-active").forEach(c => c.classList.remove("sc-card-active"));
    if (!modal) return;
    modal.classList.remove("sc-inline", "sc-split-inline");
    if (modal.parentElement !== document.body) document.body.appendChild(modal);
}

// Ends inline editing completely.
function exitScInlineEdit() {
    detachScInlinePanel();
    $("scDetailsModal")?.classList.remove("show");
    scEditInline = false;
    scInlineAnchor = null;
}
