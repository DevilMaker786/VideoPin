/* =====================================================
   MAIN / PAGE INIT
   The single entry point that runs on every page. Loads
   the shared header + modal HTML fragments, wires up their
   events, then kicks off whichever page-specific setup is
   relevant (home page grid/list, or the watch page).

   ---------------------------------------------------------
   HOW TO ADD A NEW PAGE LATER (stars.html and companies.html were added
   this way — see js/12-stars-companies.js for a full example):
   1. Create newpage.html by copying any existing page: keep the <head>, the
      #sharedHeader / #addVideoModalContainer divs and the single
      <script src="js/load.js"> tag. Give <body> a data-page="newpage"
      attribute so the header nav highlights the right link (see
      initializeSharedHeader()), and add a link to the <nav> in the header template (js/04-templates.js).
   2. Add your page's own markup + a container element with a unique id.
   3. Add an initializeNewPage() function in a new js/NN-new-page.js file,
      following the pattern of initializeStarsCompaniesPage().
   4. Add the file name to js/load.js (before 15-main.js) and call your init
      function from the DOMContentLoaded handler below. Every page loads every
      script; page-specific functions no-op if their container isn't found.
===================================================== */

/* ==================== STARTUP SEQUENCE ==================== */

/* ==================== BROWSER-TAB ICON ====================
   Builds the tab icon from the same logo mark as the header (LOGO_MARK_INNER in
   js/04-templates.js), coloured with the current theme's colours, and points every
   page's <link id="siteFavicon"> at it. Re-runs when the theme changes. */
function applySiteFavicon() {
    const link = document.getElementById("siteFavicon");
    if (!link) return;
    const css = getComputedStyle(document.documentElement);
    const pin = css.getPropertyValue("--accent-text").trim();
    const core = css.getPropertyValue("--surface").trim();
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">` +
        `<style>.pin{fill:${pin}}.logo-core,.play{fill:${core}}</style>${LOGO_MARK_INNER}</svg>`;
    link.type = "image/svg+xml";
    link.href = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
}
new MutationObserver(applySiteFavicon).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

document.addEventListener("DOMContentLoaded", async () => {
    applySiteFavicon();
    applyTheme(getSetting("theme"));   // before anything renders, so there is no colour flash
    applyAppearanceSettings();
    loadSharedHeader();
    loadAddEditVideoModal();
    renderVideoLinksModal();
    initializeSharedEvents();
    initializeViewSwitcher();
    initializeHomePage();
    applyHomeSettings();
    await loadDatabase();
    initializeWatchPage();
    initializeStarsCompaniesPage();
    initializeSettingsPage();   // no-ops unless settings.html is showing
});

/* ==================== SHARED HEADER / MODAL LOADING ==================== */
// Injects the header template (js/04-templates.js) into #sharedHeader on every page.
function loadSharedHeader() {
    const container = $("sharedHeader");
    if (!container) return;
    container.innerHTML = TEMPLATES.header;
    initializeSharedHeader();
}

// Injects the Add/Edit video modal template into #addVideoModalContainer on every page.
function loadAddEditVideoModal() {
    const container = $("addVideoModalContainer");
    if (container) container.innerHTML = TEMPLATES.addEditVideoModal;
}

// Wires up the header's "+" (add video) button, the live search box, and highlights the active nav link.
function initializeSharedHeader() {
    $("globalSearch")?.addEventListener("input", e => {
        searchText = e.target.value;
        refreshCurrentView();
        renderStarsCompanies(); // no-ops unless stars.html or companies.html has the grid
    });

    // Mark whichever nav link matches this page's <body data-page="..."> as active.
    const page = document.body.dataset.page;
    document.querySelectorAll(".nav-link, .sidebar-link[data-page]").forEach(link => {
        link.classList.toggle("active", link.dataset.page === page);
    });

    initializeSidebar();
    initializeExtras();
}

/* ==================== HEADER ACTIONS ====================
   Add video and Export sit in the header bar (see TEMPLATES.header). */
function initializeSidebar() {
    $("sidebarAddBtn")?.addEventListener("click", () => openAddVideoModal());
    $("sidebarDownloadBtn")?.addEventListener("click", () => exportDatabase());
    initializeSettings();
}

/* ==================== SETTINGS ====================
   Saved in this browser's localStorage and edited on settings.html (no popup any more).
   To add a setting:
     1. add a row in settings.html — a [data-setting="key"] group of [data-value] buttons / a <select>,
        or a [data-toggle="key"] switch (stores "on" / "off")
     2. add its default to SETTING_DEFAULTS below
     3. if it must act immediately, add an entry in SETTING_EFFECTS (and, for look-and-feel,
        in applyAppearanceSettings so it is also applied on every page load)
     4. read it anywhere with getSetting("key") */
const SETTING_DEFAULTS = {
    theme: "dark", accent: "red", scale: "100", radius: "default", density: "comfortable", reduceMotion: "off", blur: "medium",
    view: "grid", sort: "default", columns: "auto", showDuration: "on", showViews: "on", cardTitles: "hover",
    hoverPreview: "on", autoplay: "on", loop: "off", speed: "1",
    confirmDelete: "on", shortcuts: "on", backToTop: "on"
};


const ACCENTS = {
    red:    { rgb: "230 0 35",   strong: "#e60023", hover: "#c4001e", text: "#ff6b7d", textLight: "#c4001e" },
    orange: { rgb: "234 88 12",  strong: "#c2410c", hover: "#9a3412", text: "#fb923c", textLight: "#9a3412" },
    blue:   { rgb: "59 130 246", strong: "#2563eb", hover: "#1d4ed8", text: "#6ea8fe", textLight: "#1d4ed8" },
    green:  { rgb: "21 128 61",  strong: "#15803d", hover: "#166534", text: "#4ade80", textLight: "#166534" },
    teal:   { rgb: "15 118 110", strong: "#0f766e", hover: "#115e59", text: "#2dd4bf", textLight: "#115e59" },
    purple: { rgb: "124 58 237", strong: "#7c3aed", hover: "#6d28d9", text: "#a78bfa", textLight: "#6d28d9" },
    pink:   { rgb: "219 39 119", strong: "#db2777", hover: "#be185d", text: "#f472b6", textLight: "#be185d" }
};

const RADII = { sharp: ["0px", "2px"], default: ["5px", "8px"], round: ["10px", "16px"] };

const SETTING_EFFECTS = {
    theme: applyTheme,
    accent: applyAccent,
    scale: applyScale,
    radius: applyRadius,
    density: () => applyAppearanceSettings(),
    reduceMotion: () => applyAppearanceSettings(),
    blur: () => applyAppearanceSettings(),
    showDuration: () => applyAppearanceSettings(),
    showViews: () => applyAppearanceSettings(),
    cardTitles: () => applyAppearanceSettings(),
    backToTop: () => applyAppearanceSettings(),
    view: view => switchView(view),
    sort: () => { applyHomeSettings(); refreshCurrentView(); },
    columns: () => refreshCurrentView(),
};

function loadSetting(key, fallback) {
    try { return localStorage.getItem("videopin." + key) || fallback; } catch { return fallback; }
}

function saveSetting(key, value) {
    try { localStorage.setItem("videopin." + key, value); } catch { /* storage blocked: setting just won't persist */ }
}

function getSetting(key) {
    return loadSetting(key, SETTING_DEFAULTS[key]);
}

function applyAccent(name) {
    const accent = ACCENTS[name] || ACCENTS.red;
    const root = document.documentElement;
    root.style.setProperty("--accent-rgb", accent.rgb);
    root.style.setProperty("--accent-strong", accent.strong);
    root.style.setProperty("--accent-hover", accent.hover);
    root.style.setProperty("--accent-text", root.dataset.theme === "light" ? accent.textLight : accent.text);
}

// "system" follows the OS; dark/light are explicit. Accent is re-applied because its text colour differs per theme.
function applyTheme(preference) {
    const dark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    document.documentElement.dataset.theme = preference === "system" ? (dark ? "dark" : "light") : (preference === "light" ? "light" : "dark");
    applyAccent(getSetting("accent"));
}

function applyScale(value) {
    const percent = Number(value) || 100;
    document.documentElement.style.zoom = percent === 100 ? "" : String(percent / 100);
}

function applyRadius(name) {
    const [small, large] = RADII[name] || RADII.default;
    document.documentElement.style.setProperty("--radius", small);
    document.documentElement.style.setProperty("--radius-lg", large);
}

// Look-and-feel settings that are plain data-attributes on <html> (the CSS reacts to them).
// Runs on every page load, and again whenever one of these settings changes.
function applyAppearanceSettings() {
    const root = document.documentElement;
    root.dataset.density = getSetting("density");
    root.dataset.motion = getSetting("reduceMotion") === "on" ? "reduce" : "full";
    root.dataset.blur = getSetting("blur");
    root.dataset.showDuration = getSetting("showDuration");
    root.dataset.showViews = getSetting("showViews");
    root.dataset.cardTitles = getSetting("cardTitles");
    root.dataset.backToTop = getSetting("backToTop");
    applyScale(getSetting("scale"));
    applyRadius(getSetting("radius"));
    applyStudioImageAlignment();
}

// Sets the object-position used by the studio/distributor wide thumbnails (cards and details popup).
// Studio/distributor wide thumbnails are always centered (no alignment setting).
function applyStudioImageAlignment() {
    document.documentElement.style.setProperty("--sc-wide-img-pos", "center center");
}

// Home-page-only settings (default sort + default view).
function applyHomeSettings() {
    const select = $("sortSelect");
    const sort = getSetting("sort");
    if (select && [...select.options].some(option => option.value === sort)) select.value = sort;
    if (getSetting("view") === "list") switchView("list");
}

// Highlights the current value in every settings control on settings.html.
function markSettingsSelected() {
    document.querySelectorAll("#settingsPage [data-setting]").forEach(group => {
        const value = getSetting(group.dataset.setting);
        if (group.tagName === "SELECT") { group.value = value; return; }
        group.querySelectorAll("[data-value]").forEach(btn => btn.classList.toggle("selected", btn.dataset.value === value));
    });
    document.querySelectorAll("#settingsPage [data-toggle]").forEach(toggle => {
        toggle.setAttribute("aria-checked", String(getSetting(toggle.dataset.toggle) === "on"));
    });
}

function changeSetting(key, value) {
    saveSetting(key, value);
    SETTING_EFFECTS[key]?.(value);
    markSettingsSelected();
    flashSettingsSaved();
}

function resetAllSettings() {
    Object.keys(SETTING_DEFAULTS).forEach(key => {
        try { localStorage.removeItem("videopin." + key); } catch { /* ignore */ }
    });
    try { localStorage.removeItem("videopin.listColumnWidths"); } catch { /* ignore */ }
    applyTheme(SETTING_DEFAULTS.theme);
    applyAppearanceSettings();
    switchView(SETTING_DEFAULTS.view);
    applyHomeSettings();
    refreshCurrentView();
    markSettingsSelected();
    flashSettingsSaved("Reset to defaults");
}

function initializeSettings() {
    // Settings page: segmented buttons, swatches, selects and on/off switches.
    $("settingsPage")?.addEventListener("click", e => {
        const toggle = e.target.closest("[data-toggle]");
        if (toggle) {
            changeSetting(toggle.dataset.toggle, getSetting(toggle.dataset.toggle) === "on" ? "off" : "on");
            return;
        }
        const btn = e.target.closest("[data-value]");
        const group = btn?.closest("[data-setting]");
        if (group) changeSetting(group.dataset.setting, btn.dataset.value);
    });

    $("settingsPage")?.addEventListener("change", e => {
        if (e.target.matches("select[data-setting]")) changeSetting(e.target.dataset.setting, e.target.value);
    });

    $("resetSettings")?.addEventListener("click", () => {
        if (confirm("Reset every setting to its default?")) resetAllSettings();
    });

    // Sun/moon button in the menu: quick dark <-> light switch.
    $("themeToggleBtn")?.addEventListener("click", () => {
        changeSetting("theme", document.documentElement.dataset.theme === "light" ? "dark" : "light");
    });

    // "System" mode should follow the OS if it changes while the page is open.
    window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
        if (getSetting("theme") === "system") applyTheme("system");
    });

    markSettingsSelected();
}

// Wires up all Add/Edit-modal buttons, click-outside-to-close, and the Escape key shortcut.
function initializeSharedEvents() {
    initializeDataPages();
    $("closeAddModal")?.addEventListener("click", closeAddVideoModal);
    $("cancelAddVideo")?.addEventListener("click", closeAddVideoModal);
    $("saveVideo")?.addEventListener("click", saveVideoFromForm);
    $("deleteEditVideo")?.addEventListener("click", () => {
        if (editingVideoId !== null) deleteVideo(editingVideoId);
    });
    $("closeNotice")?.addEventListener("click", hideNotice);
    initializeVideoThumbPreview();

    $("addVideoModal")?.addEventListener("click", e => {
        if (e.target === $("addVideoModal")) {
            closeAddVideoModal();
            return;
        }
    });

    // Shared paste-button handler for every popup/modal, including dynamically rendered fields.
    document.addEventListener("click", e => {
        const pasteBtn = e.target.closest(".paste-btn");
        if (!pasteBtn) return;
        e.preventDefault();
        e.stopPropagation();
        pasteIntoField(pasteBtn.dataset.pasteTarget);
    });

    document.addEventListener("keydown", e => {
        if (e.key !== "Escape") return;
        closeExtraModals();
        closeAddVideoModal();
        closeVideoLinksModal();
        hideNotice();
    });
}

/* ==================== HOME PAGE ==================== */
function initializeHomePage() {
    $("sortSelect")?.addEventListener("change", () => {
        clearListSort();
        if ($("sortSelect").value === "random") reseedRandomSort();
        refreshCurrentView();
    });
    initializeSourceFilter();
    initializeColumnVisibility();

    // Arrived via a celebrity or company card (index.html?star=Name / ?company=Name)? Pre-fill the search box.
    const params = new URLSearchParams(location.search);
    // Arrived from the Tags page (index.html?tag=key)? Pre-select that tag.
    if (params.get("tag")) currentTag = getTagKey(params.get("tag"));
    // Opened from a sub-tag on the Tags page (index.html?tag=main&sub=sub)? Pre-select that sub-tag too.
    if (params.get("sub")) currentSubTag = getTagKey(params.get("sub"));

    // Only the home page fills the search box from the URL. Star / company links open the
    // Stars / Companies page with that item selected in its Details view instead (no search text).
    const prefill = params.get("star") || params.get("company");
    if (prefill && $("globalSearch") && document.body.dataset.page === "home") {
        $("globalSearch").value = prefill;
        searchText = prefill;
    }
    // Opened from a list-view link (view=list): stay in list view.
    if (params.get("view") === "list") switchView("list");
}

/* ==================== VIEW REFRESH ====================
   Central "re-render whatever is currently on screen" call —
   used after every filter/sort/add/edit/delete so the UI
   never goes stale. */
const VIEW_RENDERERS = { grid: renderGrid, list: renderList };

// Updates the "N videos" counter in the toolbar.
function updateResultCount() {
    const count = getFilteredVideos().length;
    const resultCount = $("resultCount");
    if (resultCount) resultCount.textContent = `${count} ${count === 1 ? "video" : "videos"}`;
}

function refreshCurrentView() {
    updateResultCount();
    VIEW_RENDERERS[currentView]?.();
    renderDataPages(); // tags / health pages (no-ops elsewhere)
}

/* ==================== VIEW SWITCHER (grid <-> list) ==================== */
function initializeViewSwitcher() {
    $("gridViewBtn")?.addEventListener("click", () => switchView("grid"));
    $("listViewBtn")?.addEventListener("click", () => switchView("list"));
}

// Toggles between the grid and list containers/buttons and re-renders.
function switchView(view) {
    currentView = view;

    if ($("gridViewContainer")) $("gridViewContainer").style.display = view === "grid" ? "" : "none";
    if ($("listViewContainer")) $("listViewContainer").style.display = view === "list" ? "" : "none";
    $("columnVisibility")?.classList.toggle("list-view-only", view === "list");

    $("gridViewBtn")?.classList.toggle("active", view === "grid");
    $("listViewBtn")?.classList.toggle("active", view === "list");

    refreshCurrentView();
}

