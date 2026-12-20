/* =====================================================
   EXTRAS
   Small quality-of-life features that sit on top of the
   core app: favorites, random video, 
   keyboard shortcuts, search clear button, back-to-top.
   initializeExtras() is called once the shared header exists.
===================================================== */

/* ==================== FAVORITES ==================== */
// Stored as a list of video ids in this browser's localStorage.
let favoriteIds = null;

function loadFavorites() {
    if (favoriteIds) return favoriteIds;
    try { favoriteIds = new Set(JSON.parse(localStorage.getItem("videopin.favorites") || "[]").map(String)); }
    catch { favoriteIds = new Set(); }
    return favoriteIds;
}

function isFavorite(video) {
    return video?.id != null && loadFavorites().has(String(video.id));
}

function toggleFavorite(id) {
    const favorites = loadFavorites();
    const key = String(id);
    if (favorites.has(key)) favorites.delete(key); else favorites.add(key);
    try { localStorage.setItem("videopin.favorites", JSON.stringify([...favorites])); } catch { /* storage blocked */ }
}

// The ☆/★ button used on grid cards and list rows (not shown for not-yet-saved "New" files).
function favButtonHTML(video, extraClass = "") {
    if (!video || video.isNewFile || video.id == null) return "";
    const on = isFavorite(video);
    return `<button type="button" class="fav-btn ${extraClass}${on ? " on" : ""}" data-fav-id="${escapeHTML(String(video.id))}" aria-pressed="${on}" title="${on ? "Remove from favorites" : "Add to favorites"}">${on ? "★" : "☆"}</button>`;
}

/* ==================== RANDOM VIDEO ==================== */
// Opens the details popup of a random video from whatever is currently visible (falls back to the whole library).
function openRandomVideo() {
    const pool = getFilteredVideos().filter(video => !video.isNewFile);
    const list = pool.length ? pool : videos;
    if (!list.length) return;
    openVideoLinksModal(list[Math.floor(Math.random() * list.length)]);
}

/* ==================== COUNT HELPER (used by Library health) ==================== */
function countBy(list, getter) {
    const counts = new Map();
    list.forEach(video => parseTags(getter(video)).forEach(name => {
        const key = name.toLowerCase();
        const entry = counts.get(key) || { name, count: 0 };
        entry.count++;
        counts.set(key, entry);
    }));
    return [...counts.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

/* ==================== SMALL POPUPS ==================== */
const EXTRA_MODALS = ["shortcutsModal"];

function setExtraModalOpen(id, open) {
    $(id)?.classList.toggle("show", open);
}

function closeExtraModals() {
    EXTRA_MODALS.forEach(id => setExtraModalOpen(id, false));
}

/* ==================== KEYBOARD SHORTCUTS ==================== */
const SHORTCUTS = [
    ["/", "Focus the search box"],
    ["g", "Grid view"],
    ["l", "List view"],
    ["r", "Open a random video"],
    ["m", "Open / close the menu"],
    ["t", "Switch dark / light mode"],
    [",", "Open settings"],
    ["?", "Show this list"],
    ["Esc", "Close popups, clear search"]
];

function renderShortcuts() {
    const list = $("shortcutsList");
    if (!list) return;
    list.innerHTML = SHORTCUTS.map(([key, text]) => `<div class="shortcut-row"><kbd>${escapeHTML(key)}</kbd><span>${escapeHTML(text)}</span></div>`).join("");
}

function handleShortcut(e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (getSetting("shortcuts") === "off") return;   // Settings > Behavior > Keyboard shortcuts
    if (e.target.closest("input, textarea, select, [contenteditable]")) return;
    // Don't fire page shortcuts while a popup is open.
    if (document.querySelector(".modal.show")) return;

    const actions = {
        "/": () => $("globalSearch")?.focus(),
        "g": () => switchView("grid"),
        "l": () => switchView("list"),
        "r": openRandomVideo,
        "t": () => $("themeToggleBtn")?.click(),
        ",": () => { location.href = "settings.html"; },
        "?": () => setExtraModalOpen("shortcutsModal", true)
    };
    const action = actions[e.key];
    if (!action) return;
    e.preventDefault();
    action();
}

/* ==================== INIT ==================== */
function initializeExtras() {
    renderShortcuts();

    // Favorites: one capture-phase listener covers every ☆/★ button, including ones rendered later.
    // Capture + stopPropagation keeps the click from also opening the card / list row.
    document.addEventListener("click", e => {
        const button = e.target.closest(".fav-btn");
        if (!button) return;
        e.preventDefault();
        e.stopPropagation();
        toggleFavorite(button.dataset.favId);
        const on = loadFavorites().has(button.dataset.favId);
        document.querySelectorAll(`.fav-btn[data-fav-id="${CSS.escape(button.dataset.favId)}"]`).forEach(btn => {
            btn.classList.toggle("on", on);
            btn.textContent = on ? "★" : "☆";
            btn.setAttribute("aria-pressed", String(on));
            btn.title = on ? "Remove from favorites" : "Add to favorites";
        });
        if (currentSource === "favorites") refreshCurrentView();
    }, true);

    // Header button that opens the keyboard shortcuts popup.
    $("sidebarShortcutsBtn")?.addEventListener("click", () => setExtraModalOpen("shortcutsModal", true));

    // Popups: × button + click on the dim backdrop.
    EXTRA_MODALS.forEach(id => {
        $(id)?.addEventListener("click", e => {
            if (e.target === $(id) || e.target.closest("[data-close-modal]")) setExtraModalOpen(id, false);
        });
    });

    // Search box: × clear button, and Esc clears + leaves the box.
    const search = $("globalSearch"), clear = $("clearSearchBtn");
    const syncClear = () => { if (clear) clear.hidden = !search.value; };
    search?.addEventListener("input", syncClear);
    search?.addEventListener("keydown", e => {
        if (e.key !== "Escape" || !search.value) return;
        search.value = "";
        search.dispatchEvent(new Event("input"));
        search.blur();
    });
    clear?.addEventListener("click", () => {
        search.value = "";
        search.dispatchEvent(new Event("input"));
        search.focus();
    });

    // Back-to-top button.
    const top = document.createElement("button");
    top.className = "back-to-top";
    top.type = "button";
    top.title = "Back to top";
    top.setAttribute("aria-label", "Back to top");
    top.textContent = "↑";
    top.addEventListener("click", () => window.scrollTo({ top: 0, behavior: "smooth" }));
    document.body.appendChild(top);
    window.addEventListener("scroll", () => top.classList.toggle("show", window.scrollY > 500), { passive: true });

    document.addEventListener("keydown", handleShortcut);
}
