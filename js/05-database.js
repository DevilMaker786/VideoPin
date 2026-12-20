/* =====================================================
   JSON DATABASES (load, save, export)
   Everything that talks to the databases (JSON files in the allData/ folder, see js/03-local-api.js):
   loading videos, stars/companies and tags on startup, saving edits,
   resolving tag display names, and JSON import / export.
===================================================== */

/* ==================== LOAD ==================== */
// Fetches the videos, tags and stars/companies databases and fills `videos`.
async function loadDatabase() {
    try {
        const response = await fetch(`${VIDEOS_API}?v=${Date.now()}`, { cache: "no-store" });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(`Could not load the videos database (HTTP ${response.status})${data.error ? ": " + data.error : ""}`);
        if (!Array.isArray(data.videos)) throw new Error("Unexpected response from the videos database");

        await loadTagDatabase();
        await loadScDatabase();

        videos = data.videos.map(convertStoredVideo).filter(v => v.title || v.local);

        createHomeTagButtons();
        refreshCurrentView();
        renderStarsCompanies(); // no-ops unless stars.html or companies.html has the grid
    } catch (error) {
        console.error("Database error:", error);
        videos = [];
        showDatabaseError(error.message);
    }
}

// Cleans one stored video record into our internal "video" object shape.
function convertStoredVideo(row) {
    return {
        id: row.id,
        femaleStars: cleanString(row.femaleStars),
        maleStars: cleanString(row.maleStars),
        title: cleanString(row.title),
        studio: cleanString(row.studio),
        distributor: cleanString(row.distributor),
        date: normalizeDate(row.date),
        duration: formatDuration(row.duration),
        views: parseNumber(row.views),
        tags: Array.isArray(row.tags) ? row.tags.map(cleanString).filter(Boolean) : parseTags(row.tags),
        thumbnail: normalizeVideoUrl(cleanString(row.thumbnail)),
        local: normalizeVideoUrl(cleanString(row.local ?? row.url)),
        iafd: normalizeVideoUrl(cleanString(row.iafd)),
        data18: normalizeVideoUrl(cleanString(row.data18)),
        website: normalizeVideoUrl(cleanString(row.website)),
        url1: normalizeVideoUrl(cleanString(row.url1)),
        url2: normalizeVideoUrl(cleanString(row.url2)),
        url3: normalizeVideoUrl(cleanString(row.url3)),
        url4: normalizeVideoUrl(cleanString(row.url4)),
        url5: normalizeVideoUrl(cleanString(row.url5)),
        url6: normalizeVideoUrl(cleanString(row.url6 ?? row.intro)),
        url7: normalizeVideoUrl(cleanString(row.url7 ?? row.others))
    };
}

/* ==================== MASTER TAGS ====================
   Tags have their own database (allData/tags.json, via /api/tags) —
   masterTags maps a lowercase
   tag key to its display name so the UI never shows a differently-capitalized
   duplicate; the description / sub-tag maps are filled the same way. */
const masterTagDescriptions = new Map();
const masterTagSubTags = new Map();
const hiddenFromBar = new Set();   // tag keys removed from the tag bar (still in the database)
let tagDatabaseError = false;   // true when /api/tags could not be loaded 

// Fetches the tag database and rebuilds every tag map.
async function loadTagDatabase() {
    try {
        const response = await fetch(`${TAGS_API}?v=${Date.now()}`, { cache: "no-store" });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data = await response.json();
        if (!Array.isArray(data.tags)) throw new Error("unexpected response");
        setTagDatabase(data.tags);
    } catch (error) {
        console.error("Tag database error :", error);
        setTagDatabase([]);
        tagDatabaseError = true;
    }
}

// Replaces the in-memory tag list (after loading, adding, editing, deleting or importing).
function setTagDatabase(tags) {
    tagDatabase = Array.isArray(tags) ? tags : [];
    masterTags.clear();
    masterTagDescriptions.clear();
    masterTagSubTags.clear();
    hiddenFromBar.clear();

    tagDatabase.forEach(tag => {
        const displayName = cleanString(tag.name);
        const key = getTagKey(displayName);
        if (!key) return;
        masterTags.set(key, displayName);
        if (tag.hidden) hiddenFromBar.add(key);
        if (tag.description) masterTagDescriptions.set(key, cleanString(tag.description));
        masterTagSubTags.set(key, (tag.subTags || []).map(cleanString).filter(Boolean));
    });
}

const getTagKey = tag => cleanString(tag).toLowerCase();                         // normalized lookup key for a tag
const getTagDisplayName = tag => masterTags.get(getTagKey(tag)) || cleanString(tag); // canonical display text for a tag

/* ==================== STARS & COMPANIES DATABASES ====================
   the female stars, male stars, studios and distributors databases
   each hold one entry per name plus a "Thumbnails" link and the link columns below.
   scThumbnails maps each category's lowercase name to its thumbnail so
   stars-companies.js can show it instead of a sample video thumbnail;
   scDetails maps the same keys to the complete entry. */
const SC_LINK_COLUMNS = [
    "Website", "IAFD", "DATA 18",
    "URL 1", "URL 2", "URL 3", "URL 4", "URL 5", "URL 6", "URL 7", "URL 8", "URL 9", "URL 10"
];
const SC_DETAIL_COLUMNS = ["Thumbnails", ...SC_LINK_COLUMNS];
// Companies that are both a studio and a distributor have a separate IAFD and DATA 18 link for each role.
const SC_COMPANY_LINK_FIELDS = ["IAFD-Studios", "IAFD-Distributors", "DATA 18-Studios", "DATA 18-Distributors"];

// Fetches the four stars/companies databases and rebuilds scDetails + scThumbnails.
async function loadScDatabase() {
    const response = await fetch(`${SC_API}?v=${Date.now()}`, { cache: "no-store" });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(`Could not load the Stars & Companies databases (HTTP ${response.status})${payload.error ? ": " + payload.error : ""}`);
    const data = payload.data || {};

    Object.keys(SC_SHEETS).forEach(type => {
        const details = scDetails[type];
        const thumbnails = scThumbnails[type];
        details.clear();
        thumbnails.clear();

        (data[type] || []).forEach(item => {
            const name = cleanString(item.name);
            if (!name) return;

            const entry = { name, favorite: item.favorite === true };
            SC_DETAIL_COLUMNS.forEach(column => { entry[column] = cleanString(item[column]); });
            SC_COMPANY_LINK_FIELDS.forEach(field => { if (item[field] !== undefined) entry[field] = cleanString(item[field]); });
            details.set(name.toLowerCase(), entry);

            const thumbnail = normalizeVideoUrl(entry["Thumbnails"]);
            if (thumbnail) thumbnails.set(name.toLowerCase(), thumbnail);
        });
    });
}

function getScDetails(type, name) {
    return scDetails[type]?.get(cleanString(name).toLowerCase()) || {
        name: cleanString(name),
        ...Object.fromEntries(SC_DETAIL_COLUMNS.map(column => [column, ""]))
    };
}

/* Updates one entry in memory and saves it to its JSON database through the local API. */
async function updateScDetails(type, name, values) {
    const key = cleanString(name).toLowerCase();
    const details = getScDetails(type, name);

    SC_DETAIL_COLUMNS.forEach(column => {
        details[column] = cleanString(values[column]);
    });
    // The role-specific links are sent only from a common name's form (all four are in it).
    const extras = SC_COMPANY_LINK_FIELDS.filter(field => values[field] !== undefined);
    extras.forEach(field => { details[field] = cleanString(values[field]); });

    details.name = cleanString(name);
    scDetails[type].set(key, details);

    const thumbnail = normalizeVideoUrl(details["Thumbnails"]);
    if (thumbnail) scThumbnails[type].set(key, thumbnail);
    else scThumbnails[type].delete(key);

    try {
        const result = await apiJson(SC_API, {
            method: "PUT",
            body: JSON.stringify({ type, name: details.name, values: Object.fromEntries([...SC_DETAIL_COLUMNS, ...extras].map(column => [column, details[column] || ""])) })
        });
        // Reload the databases so a common name shows the new values under both studios and distributors.
        try { await loadScDatabase(); }
        catch (error) { console.error("Reload after save failed:", error); }
        showNotice(`${getScTypeLabel(type)} updated successfully.`);
        return result;
    } catch (error) {
        console.error("Stars/Companies save failed:", error);
        showNotice(`Save failed: ${error.message}`);
        throw error;
    }
}

/* ==================== SAVING ====================
   Small operations are sent to the local API, which saves them in the allData folder
   (nothing is rebuilt).
===================================================== */

function videoToStored(video) {
    return {
        femaleStars: video.femaleStars, maleStars: video.maleStars, title: video.title,
        studio: video.studio, distributor: video.distributor, date: video.date,
        duration: video.duration, views: video.views,
        tags: Array.isArray(video.tags) ? video.tags : parseTags(video.tags),
        thumbnail: video.thumbnail, local: video.local, iafd: video.iafd, data18: video.data18,
        website: video.website, url1: video.url1, url2: video.url2, url3: video.url3,
        url4: video.url4, url5: video.url5, url6: video.url6, url7: video.url7,
        favorite: video.favorite === true
    };
}

async function apiJson(path, options = {}) {
    const headers = { "Content-Type": "application/json", ...(options.headers || {}) };
    const response = await fetch(path, { ...options, headers });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || `Request failed (HTTP ${response.status})`);
    return result;
}

async function saveVideoRecord(video, successMessage) {
    const id = Number(video.id);
    if (!Number.isInteger(id) || id < 1) throw new Error("This video does not have a valid ID.");

    await apiJson(`${VIDEOS_API}/${id}`, {
        method: "PUT",
        body: JSON.stringify({ video: videoToStored(video) })
    });

    showNotice(successMessage);
}

async function addVideoRecord(video) {
    const result = await apiJson(VIDEOS_API, {
        method: "POST",
        body: JSON.stringify({ video: videoToStored(video) })
    });

    video.id = Number(result.id);   // the next free ID is handed out by the database
    showNotice("Video added successfully.");
}

async function deleteVideoRecord(video) {
    const id = Number(video.id);
    if (!Number.isInteger(id) || id < 1) throw new Error("This video does not have a valid ID.");

    await apiJson(`${VIDEOS_API}/${id}`, { method: "DELETE" });
    showNotice("Video deleted successfully.");
}

/* ==================== JSON EXPORT / IMPORT ====================
   Export: downloads a database (or all of them) as one VideoPin JSON file
           (`only` = "videos" | "stars" | "companies" | "tags", or omit for all).
   Import: reads a chosen file. mode "merge" adds what is new and keeps
           everything that exists; "replace" makes the file the whole database (a backup copy
           is saved to allData/backups first). */
const DB_LABELS = {
    videos: "Videos", stars: "Stars (female & male)",
    companies: "Companies (studios & distributors)", tags: "Tags"
};

async function exportDatabase(only) {
    try {
        const response = await fetch(`${EXPORT_API}?${only ? `only=${encodeURIComponent(only)}&` : ""}v=${Date.now()}`, { cache: "no-store" });
        if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error || `HTTP ${response.status}`);

        const blob = await response.blob();
        const disposition = response.headers.get("Content-Disposition") || "";
        const name = (disposition.match(/filename="([^"]+)"/) || [])[1] || `videopin-${only || "all"}.json`;
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = name;
        document.body.appendChild(link);
        link.click();
        link.remove();
        URL.revokeObjectURL(url);
        showNotice(`${only ? DB_LABELS[only] : "All databases"} exported.`);
        return true;
    } catch (error) {
        console.error("JSON export failed:", error);
        showNotice(`Export failed: ${error.message}`);
        return false;
    }
}

// Reads a .json file from an <input type=file>, imports it and reloads the data.
// Resolves to a summary; throws a readable Error when the file or import is rejected.
async function importDatabaseFile(file, { only = "", mode = "merge" } = {}) {
    let data;
    try {
        data = JSON.parse(await file.text());
    } catch {
        throw new Error("That file is not valid JSON.");
    }
    const result = await apiJson(IMPORT_API, { method: "POST", body: JSON.stringify({ data, mode, only }) });
    await loadDatabase();
    return result;
}

// One short sentence describing an import summary, e.g. "Videos: 12 added, 3 already there."
function describeImport(summary) {
    const parts = Object.entries(summary.results || {}).map(([key, r]) => {
        const label = DB_LABELS[key] || key;
        if (summary.mode === "replace") return `${label}: ${r.total} loaded`;
        const extra = key === "tags" && r.subTagsAdded ? `, ${r.subTagsAdded} sub-tag${r.subTagsAdded === 1 ? "" : "s"} added` : "";
        return `${label}: ${r.added} added${r.updated ? `, ${r.updated} extended` : ""}, ${r.skipped} already there${extra}`;
    });
    return `${parts.join(" · ")}${summary.backup ? ` · Backup: ${summary.backup}` : ""}`;
}

/* ==================== LIVE SAVE NOTICE ==================== */
let noticeTimer = null;

function showNotice(message) {
    $("noticeMessage").textContent = message || "Database updated successfully.";
    $("notice").style.display = "block";

    if (noticeTimer) clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => {
        hideNotice();
    }, 2000);
}

function hideNotice() {
    if (noticeTimer) {
        clearTimeout(noticeTimer);
        noticeTimer = null;
    }
    $("notice").style.display = "none";
}

/* ==================== DATABASE ERROR ==================== */
// Shown in place of the grid/list when the database can't be read at all.
function showDatabaseError(message) {
    const errorHTML = `
        <div class="database-error">
            <h2>Database Error</h2>
            <p>${escapeHTML(message)}</p>
        </div>
    `;
    ["videoGrid", "listTable"].forEach(id => {
        if ($(id)) $(id).innerHTML = errorHTML;
    });
}

