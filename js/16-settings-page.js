/* =====================================================
   SETTINGS PAGE (settings.html)
   Page-only extras: "Saved" feedback, search box, section
   navigation highlight, shortcut list, library summary, and
   the Data & backup buttons (database JSON export / import, settings export / import, clear).

   The settings themselves (defaults, effects, getSetting, ...)
   live in js/17-main.js. initializeSettingsPage() is called from
   there and no-ops on every page except settings.html.
===================================================== */

let settingsSavedTimer = null;

// Small "Saved" label next to the page subtitle. Safe to call from any page.
function flashSettingsSaved(message = "Saved ✓") {
    const label = $("settingsSaved");
    if (!label) return;
    label.textContent = message;
    label.classList.add("show");
    clearTimeout(settingsSavedTimer);
    settingsSavedTimer = setTimeout(() => label.classList.remove("show"), 1600);
}

function initializeSettingsPage() {
    const page = $("settingsPage");
    if (!page) return;

    renderSettingsShortcuts();
    renderSettingsLibraryInfo();
    renderListWidthSettings();
    initializeSettingsFilter();
    initializeSettingsNav();
    initializeSettingsDataButtons();
}

/* ==================== SHORTCUT LIST ==================== */
function renderSettingsShortcuts() {
    const list = $("settingsShortcuts");
    if (!list || typeof SHORTCUTS === "undefined") return;
    list.innerHTML = SHORTCUTS.map(([key, text]) => `<div class="shortcut-row"><kbd>${escapeHTML(key)}</kbd><span>${escapeHTML(text)}</span></div>`).join("");
}

/* ==================== LIST VIEW COLUMN WIDTHS ==================== */
// One px box per list column. The value is saved on change and the home list is redrawn with it.
function renderListWidthSettings() {
    const box = $("settingsListWidths");
    if (!box || typeof LIST_COLUMNS === "undefined") return;

    const widths = loadListColumnWidths();
    box.innerHTML = LIST_COLUMNS.map(([key, label, width]) => {
        const value = widths[key] || defaultColumnPx(width);
        return `
            <div class="sp-row" data-search="list column width px ${escapeHTML(label)}">
                <div class="sp-row-text"><div class="settings-name">${escapeHTML(label)}</div></div>
                <div class="settings-options">
                    <input type="number" class="sp-width-input" min="30" max="1200" step="1"
                           data-width-key="${escapeHTML(key)}" value="${value}" aria-label="${escapeHTML(label)} width in px">
                    <span class="sp-width-unit">px</span>
                </div>
            </div>`;
    }).join("");

    box.querySelectorAll(".sp-width-input").forEach(input => {
        input.addEventListener("change", () => {
            const value = Math.round(Number(input.value));
            if (!Number.isFinite(value)) { renderListWidthSettings(); return; }
            const clamped = Math.min(1200, Math.max(30, value));
            const current = loadListColumnWidths();
            current[input.dataset.widthKey] = clamped;
            saveListColumnWidths(current);
            input.value = clamped;
            if (typeof renderList === "function" && $("listTable")) renderList();
            flashSettingsSaved();
        });
    });

    $("settingsListWidthsReset")?.addEventListener("click", () => {
        try { localStorage.removeItem(LIST_WIDTHS_KEY); } catch { /* ignore */ }
        renderListWidthSettings();
        if (typeof renderList === "function" && $("listTable")) renderList();
        flashSettingsSaved("Reset to defaults");
    });
}

/* ==================== LIBRARY SUMMARY ==================== */
function renderSettingsLibraryInfo() {
    const info = $("settingsLibraryInfo");
    if (!info) return;
    const favorites = loadFavorites().size;
    const count = videos.length;
    info.textContent = `${count.toLocaleString()} ${count === 1 ? "video" : "videos"} · ${favorites.toLocaleString()} ${favorites === 1 ? "favorite" : "favorites"}`;
}

/* ==================== SEARCH BOX ==================== */
// Filters rows by their data-search keywords + visible text; hides sections that end up empty.
function initializeSettingsFilter() {
    const input = $("settingsFilter");
    if (!input) return;

    input.addEventListener("input", () => {
        const query = input.value.trim().toLowerCase();
        let anyVisible = false;

        document.querySelectorAll("#settingsPage .sp-card").forEach(card => {
            const items = card.querySelectorAll(".sp-row, .sp-shortcuts");
            let visibleInCard = 0;
            items.forEach(item => {
                const haystack = `${item.dataset.search || ""} ${item.textContent}`.toLowerCase();
                const match = !query || haystack.includes(query);
                item.hidden = !match;
                if (match) visibleInCard++;
            });
            // A section whose own title matches shows everything in it.
            const titleMatch = query && card.querySelector(".sp-card-title").textContent.toLowerCase().includes(query);
            if (titleMatch) items.forEach(item => { item.hidden = false; });
            const show = !query || titleMatch || visibleInCard > 0;
            card.hidden = !show;
            if (show) anyVisible = true;
        });

        $("settingsNoResults").style.display = anyVisible ? "none" : "";
    });
}

/* ==================== SECTION NAV ==================== */
// Highlights the nav link of the section currently in view.
function initializeSettingsNav() {
    const links = [...document.querySelectorAll(".sp-nav-link")];
    const sections = links.map(link => document.querySelector(link.getAttribute("href"))).filter(Boolean);
    if (!links.length || !("IntersectionObserver" in window)) return;

    const setActive = id => links.forEach(link => link.classList.toggle("active", link.getAttribute("href") === `#${id}`));
    setActive(sections[0]?.id);

    const observer = new IntersectionObserver(entries => {
        const visible = entries.filter(entry => entry.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (visible) setActive(visible.target.id);
    }, { rootMargin: "-60px 0px -65% 0px" });
    sections.forEach(section => observer.observe(section));
}

/* ==================== DATA & BACKUP ==================== */
function initializeSettingsDataButtons() {
    initializeSettingsDatabaseRows();

    $("settingsClearFavsBtn")?.addEventListener("click", () => {
        if (!loadFavorites().size) { flashSettingsSaved("No favorites to clear"); return; }
        if (!confirm("Remove every favorite? Your videos are not deleted.")) return;
        try { localStorage.removeItem("videopin.favorites"); } catch { /* ignore */ }
        favoriteIds = new Set();
        renderSettingsLibraryInfo();
        flashSettingsSaved("Favorites cleared");
    });

    $("settingsExportBtn")?.addEventListener("click", () => {
        const data = {};
        Object.keys(SETTING_DEFAULTS).forEach(key => { data[key] = getSetting(key); });
        const blob = new Blob([JSON.stringify({ app: "VideoPin", settings: data }, null, 2)], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = "videopin-settings.json";
        document.body.appendChild(link);
        link.click();
        link.remove();
        URL.revokeObjectURL(url);
        flashSettingsSaved("Exported ✓");
    });

    $("settingsImportBtn")?.addEventListener("click", () => $("settingsImportFile")?.click());

    $("settingsImportFile")?.addEventListener("change", async e => {
        const file = e.target.files?.[0];
        e.target.value = "";
        if (!file) return;
        try {
            const parsed = JSON.parse(await file.text());
            const incoming = parsed?.settings && typeof parsed.settings === "object" ? parsed.settings : parsed;
            let applied = 0;
            Object.keys(SETTING_DEFAULTS).forEach(key => {
                const value = incoming?.[key];
                if (typeof value === "string" && value.length <= 40) { saveSetting(key, value); applied++; }
            });
            if (!applied) throw new Error("No VideoPin settings found in that file.");
            applyTheme(getSetting("theme"));
            applyAppearanceSettings();
            applyHomeSettings();
            refreshCurrentView();
            markSettingsSelected();
            flashSettingsSaved(`Imported ${applied} settings ✓`);
        } catch (error) {
            alert(`Couldn't import settings: ${error.message || error}`);
        }
    });
}

/* ==================== DATABASE JSON EXPORT / IMPORT ====================
   One row per database. "All databases" exports/imports every database in one file;
   the others only touch their own database (and also accept a raw allData/<name>.json file).
   Merge vs Replace comes from the mode drop-down above the rows. */
function settingsDbCount(key) {
    if (key === "videos") return videos.length;
    if (key === "tags") return tagDatabase.length;
    if (key === "stars") return scDetails.female.size + scDetails.male.size;
    if (key === "companies") return new Set([...scDetails.studio.keys(), ...scDetails.distributor.keys()]).size;
    return null;
}

const SETTINGS_DB_KEYS = ["videos", "stars", "companies", "tags"];

function renderSettingsDatabaseRows() {
    const container = $("settingsDbRows");
    if (!container) return;
    container.innerHTML = SETTINGS_DB_KEYS.map(key => {
        const count = settingsDbCount(key);
        return `
            <div class="sp-row" data-search="${key} database json export import clear">
                <div class="sp-row-text">
                    <div class="settings-name">${escapeHTML(DB_LABELS[key])}<span class="sp-count">${count} ${count === 1 ? "entry" : "entries"}</span></div>
                </div>
                <div class="sp-actions">
                    <button type="button" class="sp-btn" data-db-replace="${key}">Replace</button>
                    <button type="button" class="sp-btn" data-db-export="${key}">Export</button>
                    <button type="button" class="sp-btn danger" data-db-clear="${key}">Clear</button>
                </div>
            </div>`;
    }).join("");
}

function showSettingsDbStatus(message, isError = false) {
    const row = $("settingsDbStatusRow"), box = $("settingsDbStatus");
    if (!row || !box) return;
    box.textContent = message;
    box.style.color = isError ? "var(--danger-text)" : "";
    row.hidden = false;
}

async function refreshSettingsDataFolder() {
    const desc = $("settingsDataFolderDesc");
    if (!desc || !window.VideoPinFolder) return;
    const name = await window.VideoPinFolder.name();
    desc.textContent = name
        ? `Current folder: "${name}". Choose it again if you moved the project.`
        : "Where your JSON databases are saved. Choose it again if you moved the project.";
}

function initializeSettingsDataFolder() {
    refreshSettingsDataFolder();
    $("settingsDataFolderBtn")?.addEventListener("click", async () => {
        try {
            const name = await window.VideoPinFolder.choose();
            await loadDatabase();
            renderSettingsDatabaseRows();
            renderSettingsLibraryInfo();
            refreshSettingsDataFolder();
            showSettingsDbStatus(`Now using the "${name}" folder.`);
            flashSettingsSaved("Folder changed ✓");
        } catch (error) {
            if (error && error.name === "AbortError") return;   // cancelled
            showSettingsDbStatus(`Couldn't use that folder: ${error.message || error}`, true);
        }
    });
}

function initializeSettingsDatabaseRows() {
    renderSettingsDatabaseRows();          // draw the four rows (Videos, Stars, Companies, Tags)
    let importTarget = "";
    let importMode = "replace";
    $("settingsDbRows")?.addEventListener("click", async e => {
        const exportBtn = e.target.closest("[data-db-export]");
        const replaceBtn = e.target.closest("[data-db-replace]");
        const clearBtn = e.target.closest("[data-db-clear]");
        if (exportBtn) {
            const key = exportBtn.dataset.dbExport;
            const ok = await exportDatabase(key);
            if (ok) showSettingsDbStatus(`Exported ${DB_LABELS[key].toLowerCase()}.`);
        }
        if (replaceBtn) {
            importTarget = replaceBtn.dataset.dbReplace;
            importMode = "replace";                // the file's records replace this database
            $("settingsDbFile")?.click();
        }
        if (clearBtn) {
            const key = clearBtn.dataset.dbClear;
            if (!window.VideoPinAuth || !VideoPinAuth.user()) { showSettingsDbStatus("Sign in to clear a database.", true); return; }
            if (!confirm(`Clear ALL ${DB_LABELS[key].toLowerCase()}? A backup copy is saved first.`)) return;
            try {
                const response = await fetch("/api/clear-db", { method: "POST", body: JSON.stringify({ only: key }) });
                const payload = await response.json().catch(() => ({}));
                if (!response.ok) throw new Error(payload.error || "HTTP " + response.status);
                await loadDatabase();
                renderSettingsDatabaseRows();
                showSettingsDbStatus(payload.remaining
                    ? `Cleared, but Firebase still has ${payload.remaining} ${DB_LABELS[key].toLowerCase()} record(s). Check the sign-in and rules.`
                    : `Cleared ${DB_LABELS[key].toLowerCase()} in Firebase (0 records left). A backup was saved.`, !!payload.remaining);
            } catch (error) {
                showSettingsDbStatus(`Could not clear: ${error.message || error}`, true);
            }
        }
    });

    $("settingsDbFile")?.addEventListener("change", async e => {
        const file = e.target.files?.[0];
        e.target.value = "";
        if (!file) return;

        const mode = importMode;
        const label = importTarget ? DB_LABELS[importTarget].toLowerCase() : "ALL databases found in the file";
        if (mode === "replace" && !confirm(`Replace ${label} with the contents of "${file.name}"?\n\nA backup copy is saved first.`)) return;

        try {
            const summary = await importDatabaseFile(file, { only: importTarget, mode });
            renderSettingsDatabaseRows();
            renderSettingsLibraryInfo();
            showSettingsDbStatus(describeImport(summary));
            flashSettingsSaved("Imported ✓");
        } catch (error) {
            showSettingsDbStatus(`Import failed: ${error.message || error}`, true);
            alert(`Couldn't import: ${error.message || error}`);
        }
    });
}
