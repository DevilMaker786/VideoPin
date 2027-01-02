;

/* ---- js/01-config.js ---- */
/* =====================================================
   CONFIG & GLOBAL STATE
   Constants describing the JSON databases, plus the
   few pieces of shared state every other file reads/writes.
   Load this file FIRST on every page.
===================================================== */

// ---- databases the whole app reads from & writes to ----
const EXPORT_API = "/api/export";                     // GET  ?only=videos|stars|companies|tags (omit for everything)
const IMPORT_API = "/api/import";                     // POST {data, mode: "merge"|"replace", only?}
// Every database is saved in Firebase Firestore; js/03-local-api.js answers these routes.
const VIDEOS_API = "/api/videos";                     // videos
const SC_API = "/api/sc";                             // female / male stars (stars.json), studios / distributors (companies.json)
const TAGS_API = "/api/tags";                         // tags

// Stars & Companies databases: one JSON file per category, each keyed by its own name column,
// with a "Thumbnails" column (plus Website/IAFD/DATA 18 + URL 1-10, not read yet) alongside it.
const SC_SHEETS = {
    female: { sheet: "F-Stars", nameColumn: "Female Stars" },
    male: { sheet: "M-Stars", nameColumn: "Male Stars" },
    studio: { sheet: "Studios", nameColumn: "Studios" },
    distributor: { sheet: "Distributors", nameColumn: "Distributors" }
};


// ---- Shared app state (read/written across most of the other files) ----
let videos = [];               // all videos loaded from the videos database
let currentTag = "all";
let currentSubTag = "all";        // currently selected tag filter
let currentSource = "all";     // "all" / "local" / "new" — home-page source filter
let newVideoFiles = [];        // video-like objects for files found in the picked video folder that
                                // aren't referenced by any video's URL in the videos database (see js/13-new-files.js)
// Search text and titles are compared the same way: curly quotes and apostrophes match straight ones, "…" matches "...", case and extra spaces are ignored.
const searchKey = value => String(value ?? "")
    .normalize("NFKC")
    .replace(/[\u2018\u2019\u201A\u201B\u2032\u0060\u00B4]/g, "'")
    .replace(/[\u201C\u201D\u201E\u201F\u2033]/g, '"')
    .replace(/\u2026/g, "...")
    .replace(/[\u2010-\u2015\u2212]/g, "-")
    .toLowerCase()
    .replace(/'/g, "")                    // an apostrophe is dropped inside a word (Daddy's = Daddys)
    .replace(/[^\p{L}\p{N}]+/gu, " ")   // other symbols (" ! - ( ) . etc.) are ignored: only the words count
    .replace(/\s+/g, " ")
    .trim();
// Words in any order: every word typed must appear in the text (e.g. "Deal Daddy" finds "Daddy's ... Deal").
const searchWordsMatch = (text, query) => !query || query.split(" ").filter(Boolean).every(word => text.includes(word));
let searchText = "";           // current text typed into the header search box
let editingVideoId = null;     // id of the video being edited, or null when adding a new one
let currentView = "grid";      // "grid" or "list" — which home-page view is showing
let masterTags = new Map();    // lowercase tag key -> canonical display name, from the tag database
let tagDatabase = [];          // [{id, name, description, subTags[]}] exactly as stored in the tags database
// Per-category name -> thumbnail URL, from the female/male stars, studios and distributors databases (see SC_SHEETS above).
let scThumbnails = { female: new Map(), male: new Map(), studio: new Map(), distributor: new Map() };
let scDetails = { female: new Map(), male: new Map(), studio: new Map(), distributor: new Map() };
let currentScDetails = null;

// Shorthand for document.getElementById — used everywhere instead of the long form.
const $ = id => document.getElementById(id);


;

/* ---- js/02-utils.js ---- */
/* =====================================================
   UTILS: parsing, formatting & small helpers
   Small, dependency-free functions used by several other
   files (data cleaning, date/duration formatting, HTML
   escaping, etc). No page-specific logic lives here.
===================================================== */

// Safely trims a value to a string, turning null/undefined into "".
const cleanString = value => (value == null ? "" : String(value).trim());

// Convert backslash path separators to forward slashes so relative local paths (e.g. "videos\clip.mp4") work as URLs.
function normalizeVideoUrl(url) {
    if (!url) return url;
    if (/^[a-zA-Z]:[\\/]|^\\\\/.test(url)) return url;
    return url.replace(/\\/g, "/");
}

// Classify a video's URL so the UI knows how to render/open it: - "broken" / "image" / "video" / "external"
function getUrlType(url) {
    if (!url) return "broken";
    if (/^[a-zA-Z]:[\\/]|^\\\\/.test(url)) return "broken";

    const isHttp = /^https?:\/\//i.test(url);
    const isImageExt = /\.(jpg|jpeg|png|gif|webp|avif)(\?.*)?$/i.test(url);
    const isVideoExt = /\.(mp4|webm|ogg|ogv|mov)(\?.*)?$/i.test(url);

    if (isImageExt) return "image";
    if (!isHttp) return "video";
    if (isVideoExt) return "video";
    return "external";
}

// A "local pc video" is a playable video entry whose URL is not an http(s) web link
// (a relative/local file path). Only these are routed to the dedicated watch page.
function isLocalVideo(video) {
    return getUrlType(video.local) === "video" && !/^https?:\/\//i.test(video.local);
}

// Turns "1,234" or "" into a real number (0 for anything unparsable).
// Duration: accepts 00:53:17 (HH:MM:SS), 53:17 (MM:SS) or a number of minutes (63 = 01:03:00). Returns HH:MM:SS, "" if empty, or null if not accepted.
function normalizeDuration(value) {
    const text = String(value ?? "").trim();
    if (!text) return "";
    let seconds = null;
    let match;
    if ((match = text.match(/^(\d{1,2}):([0-5]\d):([0-5]\d)$/))) {
        seconds = Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
    } else if ((match = text.match(/^(\d{1,3}):([0-5]\d)$/))) {
        seconds = Number(match[1]) * 60 + Number(match[2]);
    } else if (/^\d{1,4}$/.test(text)) {
        seconds = Number(text) * 60;
    }
    if (seconds === null) return null;
    const pad = n => String(n).padStart(2, "0");
    return `${pad(Math.floor(seconds / 3600))}:${pad(Math.floor((seconds % 3600) / 60))}:${pad(seconds % 60)}`;
}

function parseNumber(value) {
    const n = Number(String(value ?? "").replace(/,/g, "").trim());
    return Number.isFinite(n) ? n : 0;
}

// Splits a comma-separated "Tags" cell into a clean array of tag strings.
const parseTags = value => cleanString(value).split(",").map(t => t.trim()).filter(Boolean);
// Maps a video's raw tags to their nicely-cased display names (via masterTags — see 03-database.js).
const getDisplayTags = video => video.tags.map(getTagDisplayName);

/* =====================================================
   DATE / DURATION
   Stored dates/durations can arrive in several shapes;
   these functions normalize them to one internal format
   (ISO date, HH:MM:SS duration) and back to display text.
===================================================== */

// Converts whatever is stored for a date into "YYYY-MM-DD" (or "" if unparsable).
function normalizeDate(value) {
    if (value === null || value === undefined || value === "") return "";

    // Old spreadsheet-style serial dates (e.g. 45292) are converted explicitly instead of
    // letting JavaScript read them as milliseconds since 1970.
    if (typeof value === "number" && Number.isFinite(value)) {
        if (value < 1) return "";
        const date = new Date(Date.UTC(1899, 11, 30) + Math.floor(value) * 86400000);   // day 0 = 1899-12-30
        return [
            String(date.getUTCFullYear()).padStart(4, "0"),
            String(date.getUTCMonth() + 1).padStart(2, "0"),
            String(date.getUTCDate()).padStart(2, "0")
        ].join("-");
    }

    if (value instanceof Date && !isNaN(value)) return toISODate(value);

    const text = cleanString(value);
    if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;

    // Imported files may contain DD/MM/YYYY or DD-MM-YYYY.
    let match = text.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/);
    if (match) {
        const day = Number(match[1]);
        const month = Number(match[2]);
        const year = Number(match[3]);
        const date = new Date(year, month - 1, day);
        if (date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day) {
            return toISODate(date);
        }
    }

    const date = new Date(text);
    return isNaN(date) ? "" : toISODate(date);
}

// Formats a Date object as "YYYY-MM-DD", our internal storage format.
const toISODate = date => [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0")
].join("-");

// Converts the stored "YYYY-MM-DD" into a human-readable display date, e.g. "05 Jan 2024".
function formatDate(value) {
    if (!value) return "";
    const date = new Date(`${value}T00:00:00`);
    if (isNaN(date)) return value;
    return date.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}

// Accepts duration as HH:MM:SS, MM.SS, or plain minutes and normalizes it all to "HH:MM:SS".
function formatDuration(value) {
    if (value === "" || value == null) return "";
    const text = String(value).trim();

    // ==================== HH:MM:SS ===========================
    if (/^\d+:\d{1,2}:\d{1,2}$/.test(text)) {
        const [h, m, s] = text.split(":").map(Number);
        return formatDurationFromSeconds(h * 3600 + m * 60 + s);
    }

    // ==================== MINUTES.SECONDS ====================
    if (/^\d+\.\d+$/.test(text)) {
        const [minText, secText] = text.split(".");
        const seconds = Number(secText.padEnd(2, "0").slice(0, 2));
        return formatDurationFromSeconds(Number(minText) * 60 + seconds);
    }

    // ==================== MINUTES ============================
    const minutes = Number(text);
    return Number.isFinite(minutes) && minutes >= 0 ? formatDurationFromSeconds(minutes * 60) : "";
}

// Converts a raw seconds count into "HH:MM:SS" text.
function formatDurationFromSeconds(totalSeconds) {
    const total = Math.floor(totalSeconds);
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    return [h, m, s].map(n => String(n).padStart(2, "0")).join(":");
}

// Fills durationElement in once the browser reads the local video file's own metadata. 
function loadVideoDuration(videoElement, durationElement) {
    if (!videoElement || !durationElement || videoElement.dataset.hasDuration) return;

    videoElement.addEventListener("loadedmetadata", () => {
        if (Number.isFinite(videoElement.duration)) {
            durationElement.textContent = formatDurationFromSeconds(videoElement.duration);
            durationElement.style.display = "";
        }
    });
}

/* =====================================================
   GENERAL HELPERS
   Small standalone utilities: shuffling, HTML-escaping
   and building the short "stars / studio" description text.
===================================================== */

// Escapes a value for safe insertion into innerHTML (prevents HTML/script injection).
function escapeHTML(value) {
    return String(value ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
}

// Reads the clipboard and replaces the target input's value entirely — whatever it held
// before, empty or not — with the pasted text. Powers every "📋 paste" icon button
// (see the Add/Edit Video modal's .paste-btn wiring in initializeSharedEvents).
async function pasteIntoField(targetId) {
    const input = $(targetId);
    if (!input) return;

    let text;
    try {
        text = await navigator.clipboard.readText();
    } catch (error) {
        console.error("Clipboard read failed:", error);
        alert("Couldn't read the clipboard. Your browser may be blocking clipboard access — try Ctrl/Cmd+V in the field instead.");
        return;
    }

    input.value = text;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.focus();
}


;

/* ---- js/03-local-api.js ---- */
/* =====================================================
   DATA LAYER (Firebase Firestore)
   Every database is a set of documents (one per record) in Firestore. This file answers the app's
   /api/... calls (same routes as before) from an in-memory copy, saves changes to Firestore, and
   keeps a copy in the browser so pages open at once. Writes need the owner's Google sign-in.
===================================================== */
(function () {
    const KEYS = ["videos", "stars", "companies", "tags"];
    const DEFAULTS = {
        videos: { nextId: 1, videos: [] },
        stars: { items: [] }, companies: { items: [] },
        tags: { tags: [] }
    };
    const FILES = { videos: "videos.json", stars: "stars.json", companies: "companies.json", tags: "tags.json" };
    const SC_TYPES = ["female", "male", "studio", "distributor"];   // categories the Stars & Companies pages use
    const STAR_TYPES = ["female", "male"];                           // both live in the "stars" database
    const COMPANY_TYPES = ["studio", "distributor"];                 // both live in the "companies" database
    const collectionOf = type => (STAR_TYPES.includes(type) ? "stars" : COMPANY_TYPES.includes(type) ? "companies" : type);
    // Companies: a name can be a studio, a distributor or both. The IAFD and DATA 18 links are
    // kept separately for each role; everything else is shared.
    const COMPANY_LINK = {
        studio: { IAFD: "IAFD-Studios", "DATA 18": "DATA 18-Studios" },
        distributor: { IAFD: "IAFD-Distributors", "DATA 18": "DATA 18-Distributors" }
    };
    const COMPANY_SHARED = ["Thumbnails", "Website", "URL 1", "URL 2", "URL 3", "URL 4", "URL 5", "URL 6", "URL 7", "URL 8", "URL 9", "URL 10"];
    // Stored company fields in display order: Thumbnail, Website, IAFD and DATA 18 per role, URL 1-10.
    const COMPANY_COLUMNS = ["Thumbnails", "Website", "IAFD-Studios", "IAFD-Distributors",
        "DATA 18-Studios", "DATA 18-Distributors", "URL 1", "URL 2", "URL 3", "URL 4", "URL 5", "URL 6", "URL 7", "URL 8", "URL 9", "URL 10"];
    const DETAIL_COLUMNS = ["Thumbnails", "Website", "IAFD", "DATA 18",
        "URL 1", "URL 2", "URL 3", "URL 4", "URL 5", "URL 6", "URL 7", "URL 8", "URL 9", "URL 10"];
    const VIDEO_TEXT_FIELDS = ["femaleStars", "maleStars", "title", "studio", "distributor", "date", "duration",
        "thumbnail", "local", "iafd", "data18", "website", "url1", "url2", "url3", "url4", "url5", "url6", "url7"];
    // Video link fields in display and storage order.
    const VIDEO_LINK_ORDER = ["thumbnail", "website", "iafd", "data18", "url1", "url2", "url3", "url4", "url5", "url6", "url7", "local"];   // "local" is URL 8

    const fail = (message, status = 400) => Object.assign(new Error(message), { status });
    const key = v => String(v ?? "").trim().toLowerCase();
    // The link columns XV and PH are now URL 9 and URL 10. Older records keep their values under the new names.
    const LEGACY_LINK_KEYS = { XV: "URL 9", PH: "URL 10" };
    function renameLegacyLinkKeys(item) {
        if (!item || typeof item !== "object") return item;
        for (const [oldKey, newKey] of Object.entries(LEGACY_LINK_KEYS)) {
            if (!(oldKey in item)) continue;
            if (!item[newKey] && item[oldKey]) item[newKey] = item[oldKey];
            delete item[oldKey];
        }
        return item;
    }
    // Older video field names and their new names (url = URL 1 is the local file, intro = URL 6, others = URL 7).
    // A record keeps its value under the new name; an existing new value is kept.
    const VIDEO_KEY_RENAMES = { url: "local", intro: "url6", others: "url7" };
    function renameLegacyVideoKeys(video) {
        if (!video || typeof video !== "object" || !Object.keys(VIDEO_KEY_RENAMES).some(k => k in video)) return video;
        const newNames = Object.values(VIDEO_KEY_RENAMES);
        const out = {};
        for (const [k, v] of Object.entries(video)) {
            if (k in VIDEO_KEY_RENAMES) { const n = VIDEO_KEY_RENAMES[k]; out[n] = video[n] || v; }
            else if (!newNames.includes(k)) out[k] = v;
        }
        newNames.forEach(n => { if (!(n in out)) out[n] = ""; });
        return out;
    }
    // Rebuilds a record: other fields first, then every link column in the given order.
    function orderLinkColumns(item, order) {
        if (!item || typeof item !== "object") return item;
        const out = {};
        for (const k of Object.keys(item)) if (!order.includes(k)) out[k] = item[k];
        for (const k of order) out[k] = item[k] ?? "";
        return out;
    }
    // The order used for a collection's records: stars use DETAIL_COLUMNS, companies use COMPANY_COLUMNS.
    const linkOrderFor = name => (name === "videos" ? VIDEO_LINK_ORDER : name === "stars" || STAR_TYPES.includes(name) ? DETAIL_COLUMNS
        : name === "companies" || COMPANY_TYPES.includes(name) ? COMPANY_COLUMNS : null);
    const itemsIn = payload => (Array.isArray(payload) ? payload : (payload && Array.isArray(payload.items) ? payload.items : []));
    const uuid = () => (crypto.randomUUID ? crypto.randomUUID()
        : "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, c => {
            const r = Math.random() * 16 | 0;
            return (c === "x" ? r : (r & 3 | 8)).toString(16);
        }));

    const realFetch = window.fetch.bind(window);
    const notFound = () => Object.assign(new Error("not found"), { name: "NotFoundError" });

    /* ---------- Firebase storage ----------
       Each database is a Firestore collection (videos, stars, companies, tags, plus backup copies), and each
       record is one document keyed by its ID. Reading is open to everyone; writing needs the owner's Google
       sign-in (enforced by the Firestore security rules in firestore.rules). */
    const FIREBASE_CONFIG = {
        apiKey: "AIzaSyBZkqMlHv11l-sNepiRTYWKCz-TdBqYtl8",
        authDomain: "videopin-968cc.firebaseapp.com",
        projectId: "videopin-968cc",
        storageBucket: "videopin-968cc.firebasestorage.app",
        messagingSenderId: "728839739481",
        appId: "1:728839739481:web:a6e9cabc6b41ca5d113948"
    };
    const OWNER_EMAIL = "bigdaddy697199@gmail.com";
    let fbDb = null, fbAuth = null;
    function firebaseReady() {
        if (!fbDb) {
            firebase.initializeApp(FIREBASE_CONFIG);
            fbDb = firebase.firestore();
            fbAuth = firebase.auth();
        }
        return fbDb;
    }
    const firebaseLoaded = new Promise(resolve => {
        if (window.firebase) resolve();
        else window.addEventListener("vp-firebase-ready", () => resolve(), { once: true });
    });
    const isOwnerSignedIn = () => !!(fbAuth && fbAuth.currentUser && fbAuth.currentUser.email === OWNER_EMAIL);
    // Waits until Firebase has finished restoring the sign-in (the saved copy can show "signed in" before that).
    const awaitAuthReady = () => firebaseLoaded.then(() => {
        firebaseReady();
        return new Promise(resolve => {
            const stop = fbAuth.onAuthStateChanged(() => { stop(); resolve(); });
        });
    });

    // Each database file is a Firestore collection; each record is its own document. Videos are keyed by
    // their title, stars and companies by their name, tags by their ID. Order is kept in a "position" field.
    // The videos collection also has a "_meta" document (nextId). The numeric video id stays inside each document.
    const META_DOC = "_meta";
    const COLLECTION_SPEC = {
        "videos.json":    { coll: "videos",    list: "videos", key: v => encodeURIComponent(String(v.title ?? "").trim()) || String(v.id ?? "") },
        "stars.json":     { coll: "stars",     list: "items",  key: s => encodeURIComponent(String(s.name ?? "").trim()) },
        "companies.json": { coll: "companies", list: "items",  key: c => encodeURIComponent(String(c.name ?? "").trim()) },
        "tags.json":      { coll: "tags",      list: "tags",   key: t => encodeURIComponent(String(t.name ?? t.id ?? "").trim()) }
    };

    // Builds the same JSON shape the app already uses, from the documents of one collection.
    function collectionToJson(spec, snap) {
        const rows = [];
        let nextId = 1;
        snap.docs.forEach(d => {
            const data = d.data();
            if (d.id === META_DOC) { nextId = data.nextId || 1; return; }
            const { position = 0, ...item } = data;
            storedPositions.set(`${spec.coll}:${d.id}`, position);
            rows.push({ position, item });
        });
        rows.sort((a, b) => a.position - b.position);
        const list = rows.map(r => r.item);
        return spec.list === "videos" ? { nextId, videos: list } : { [spec.list]: list };
    }

    // Empty fields (missing, null, blank text, empty lists) are not stored; the app treats a missing field as empty.
    const isEmptyValue = v => v === undefined || v === null || (typeof v === "string" && !v.trim()) || (Array.isArray(v) && v.length === 0);
    function withoutEmpty(item) {
        const out = {};
        for (const [k, v] of Object.entries(item)) {
            if (isEmptyValue(v)) continue;
            if (k === "views" && v === 0) continue;   // zero views are not kept
            out[k] = JSON.parse(JSON.stringify(v));
        }
        return out;
    }

    // Saves a whole database file as documents: changed records are written, removed records are deleted.
    // Progress of the task that is running (Clear / Replace). The Settings page reads it from GET /api/progress.
    const task = { label: "", done: 0, total: 0, active: false };
    function startTask(label) { Object.assign(task, { label, done: 0, total: 0, active: true }); }
    function endTask() { task.active = false; }

    // The documents a database file should contain: id -> data (with its position).
    function rowsOf(spec, value) {
        const list = Array.isArray(value[spec.list]) ? value[spec.list] : [];
        const rows = new Map();
        list.forEach((item, position) => {
            let id = spec.key(item);
            if (!id) throw fail(`A ${spec.coll} record has no name or ID, so it cannot be saved.`, 500);
            // Two records with the same name (or a name that clashes with _meta) get an extra suffix.
            if (rows.has(id) || id === META_DOC) id = `${id}_${item.id ?? position}`;
            rows.set(id, { ...withoutEmpty(item), position });
        });
        if (spec.list === "videos") rows.set(META_DOC, { nextId: value.nextId || 1 });
        return rows;
    }

    // Saves only what changed between two versions of a database, so a stale copy cannot overwrite
    // other records (for example, a Fit / Fill choice saved from another page).
    async function writeChanges(spec, coll, before, after) {
        const oldRows = rowsOf(spec, before), newRows = rowsOf(spec, after);
        const withoutPosition = row => { const { position, ...rest } = row; return JSON.stringify(rest); };
        const ids = [...newRows.keys()].filter(id => id !== META_DOC);
        const stored = id => storedPositions.get(`${spec.coll}:${id}`);

        // Keep the stored positions that are still in order. The others get a position between their neighbours.
        const kept = ids.map(id => (oldRows.has(id) && stored(id) !== undefined ? stored(id) : null));
        let last = -Infinity;
        kept.forEach((value, i) => { if (value !== null && value > last) last = value; else kept[i] = null; });
        const position = new Map();
        let i = 0;
        while (i < ids.length) {
            if (kept[i] !== null) { position.set(ids[i], kept[i]); i++; continue; }
            let j = i;
            while (j < ids.length && kept[j] === null) j++;
            const count = j - i;
            const prev = i > 0 ? kept[i - 1] : null;
            const next = j < ids.length ? kept[j] : null;
            const start = prev !== null ? prev : (next !== null ? next - 1000 * (count + 1) : 0);
            const end = next !== null ? next : start + 1000 * (count + 1);
            const step = (end - start) / (count + 1);
            for (let k = 0; k < count; k++) position.set(ids[i + k], start + step * (k + 1));
            i = j;
        }

        const ops = [];
        oldRows.forEach((_, id) => { if (!newRows.has(id)) ops.push({ del: true, ref: coll.doc(id) }); });
        ids.forEach(id => {
            const row = newRows.get(id);
            row.position = position.get(id);
            const old = oldRows.get(id);
            if (!old || withoutPosition(old) !== withoutPosition(row)) ops.push({ set: true, ref: coll.doc(id), data: row });
            else if (stored(id) !== row.position) ops.push({ merge: true, ref: coll.doc(id), data: { position: row.position } });
        });
        for (let i = 0; i < ops.length; i += 400) {          // Firestore allows up to 500 writes per batch
            const batch = fbDb.batch();
            ops.slice(i, i + 400).forEach(op => {
                if (op.del) batch.delete(op.ref);
                else if (op.merge) batch.set(op.ref, op.data, { merge: true });
                else batch.set(op.ref, op.data);
            });
            await batch.commit();
        }
        ids.forEach(id => storedPositions.set(`${spec.coll}:${id}`, position.get(id)));
        oldRows.forEach((_, id) => { if (!newRows.has(id)) storedPositions.delete(`${spec.coll}:${id}`); });
    }

    async function writeCollection(spec, coll, value) {
        const keep = rowsOf(spec, value);
        const existing = await coll.get();
        const ops = [];
        existing.docs.forEach(d => { if (!keep.has(d.id)) ops.push({ del: true, ref: d.ref }); });
        keep.forEach((data, id) => ops.push({ del: false, ref: coll.doc(id), data }));
        task.total += ops.length;
        for (let i = 0; i < ops.length; i += 400) {          // Firestore allows up to 500 writes per batch
            const part = ops.slice(i, i + 400);
            const batch = fbDb.batch();
            part.forEach(op => op.del ? batch.delete(op.ref) : batch.set(op.ref, op.data));
            await batch.commit();
            task.done += part.length;
        }
        keep.forEach((data, id) => { if (id !== META_DOC) storedPositions.set(`${spec.coll}:${id}`, data.position); });
        existing.docs.forEach(d => { if (!keep.has(d.id)) storedPositions.delete(`${spec.coll}:${d.id}`); });
    }

    // Mimics the small part of the folder-handle API used by readJsonFile / writeJsonFile.
    // "prefix" keeps backup copies apart: backups_<stamp>_videos is its own collection.
    function firestoreDir(prefix) {
        return {
            name: "Firebase (videopin-968cc)",
            async getFileHandle(name, opts = {}) {
                const spec = COLLECTION_SPEC[name];
                if (!spec) throw fail(`Unknown database file ${name}.`, 500);
                const coll = firebaseReady().collection(prefix + spec.coll);
                const snap = await coll.get();
                if (!opts.create && snap.empty) throw notFound();
                return {
                    async getFile() { return { async text() { return JSON.stringify(collectionToJson(spec, snap)); } }; },
                    async createWritable() {
                        let text = "";
                        return {
                            async write(chunk) { text += chunk; },
                            async close() {
                                await awaitAuthReady(); if (!isOwnerSignedIn()) throw fail("Sign in with the owner Google account to save changes.", 403);
                                await writeCollection(spec, coll, JSON.parse(text));
                            }
                        };
                    }
                };
            },
            async getDirectoryHandle(sub) { return firestoreDir(`${prefix}${sub}_`); }
        };
    }
    function getDataFolder() {
        return firestoreDir("");
    }

    async function readJsonFile(dir, fileName, fallback) {
        let handle;
        try { handle = await dir.getFileHandle(fileName); }
        catch (error) {
            if (error.name !== "NotFoundError") throw error;
            await writeJsonFile(dir, fileName, fallback).catch(() => { /* visitors who are not signed in only read */ });
            return structuredClone(fallback);
        }
        const text = await (await handle.getFile()).text();
        if (!text.trim()) return structuredClone(fallback);
        try { return JSON.parse(text); }
        catch { throw fail(`${fileName} could not be read (it is not valid JSON). Fix or remove the file, then refresh.`, 500); }
    }
    async function writeJsonFile(dir, fileName, value) {
        const handle = await dir.getFileHandle(fileName, { create: true });
        const writable = await handle.createWritable();          // written to a temporary copy, swapped in on close()
        await writable.write(JSON.stringify(value, null, 2));
        await writable.close();
        dataVersion++;                                            // any background read started before this is now out of date
    }

    /* ---------- one-time rename: videos/ -> allVideos/ in stored paths ---------- */
    const OLD_PATH = /^(?:\.[\\/])?(videos)([\\/])/i;
    const fixPath = v => typeof v === "string"
        ? v.replace(OLD_PATH, (m, folder, slash) => "allVideos" + slash) : v;
    async function migrateFolderNames(dir, loaded) {
        const VIDEO_PATH_FIELDS = ["thumbnail", "local", "url2", "url3", "url4", "url5"];
        const changed = new Set();
        const before = structuredClone(loaded);
        loaded.videos.videos.forEach(v => VIDEO_PATH_FIELDS.forEach(f => {
            const next = fixPath(v[f]);
            if (next !== v[f]) { v[f] = next; changed.add("videos"); }
        }));
        ["stars", "companies"].forEach(name => loaded[name].items.forEach(i => {
            const next = fixPath(i.Thumbnails);
            if (next !== i.Thumbnails) { i.Thumbnails = next; changed.add(name); }
        }));
        if (!changed.size) return;
        // keep a copy of the files as they were before the rename
        const stamp = "before-rename-" + new Date().toISOString().replace(/[:.]/g, "-");
        const backup = await (await dir.getDirectoryHandle("backups", { create: true })).getDirectoryHandle(stamp, { create: true });
        for (const k of changed) {
            await writeJsonFile(backup, FILES[k], before[k]);
            await writeJsonFile(dir, FILES[k], loaded[k]);
        }
    }

    /* ---------- storage (JSON files + in-memory copy) ---------- */
    let data = null;
    let loading = null;
    // One shared load: concurrent calls wait for the same promise instead of racing to create the files.
    // Reads every database from Firebase (each collection once, in parallel).
    async function fetchFromServer() {
        await firebaseLoaded;
        {
            const dir = await getDataFolder();   // each collection is read once, in parallel below
            const loaded = {};
            await Promise.all(KEYS.map(async name => {
                let value = await readJsonFile(dir, FILES[name], DEFAULTS[name]);
                // A file with the wrong shape (e.g. "null" or a bare list) falls back to the default shape.
                const field = name === "videos" ? "videos" : name === "tags" ? "tags" : "items";
                if (Array.isArray(value)) value = { ...structuredClone(DEFAULTS[name]), [field]: value };
                if (!value || typeof value !== "object" || !Array.isArray(value[field])) {
                    throw fail(`${FILES[name]} does not look like a VideoPin database (expected a "${field}" list). Fix or remove the file, then refresh.`, 500);
                }
                if (name === "videos") value.videos = value.videos.map(item => orderLinkColumns(renameLegacyVideoKeys(item), VIDEO_LINK_ORDER));
                if (name === "stars" || name === "companies") {
                    value[field] = value[field].map(item => orderLinkColumns(renameLegacyLinkKeys(item), linkOrderFor(name)));
                }
                loaded[name] = value;
            }));
            await migrateFolderNames(dir, loaded);
            return loaded;
        }
    }

    /* ---------- fast start: show the saved copy in this browser, refresh it from Firebase in the background ---------- */
    // The saved copy keeps the library and when it was saved. While it is fresh, pages do not re-read Firebase.
    const CACHE_KEY = "videopin-cache-v1";
    // The position each record has in the database (used to save only what changed).
    const storedPositions = new Map();
    function readCache() {
        try {
            const saved = JSON.parse(localStorage.getItem(CACHE_KEY) || "null");
            return saved && saved.data && saved.at ? saved : null;
        } catch { return null; }
    }
    function writeCache(value) {
        try { localStorage.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), data: value, positions: Object.fromEntries(storedPositions) })); } catch { /* full or blocked: just skip the copy */ }
    }
    let refreshing = null;
    // Fetches the latest data; if it differs from what the page shows, the page is told to redraw.
    let dataVersion = 0;   // goes up on every save to Firebase
    function refreshInBackground() {
        if (refreshing) return refreshing;
        const startVersion = dataVersion;
        return refreshing = fetchFromServer().then(fresh => {
            // A save happened while this was reading (or is still being written): its result may be older, so drop it.
            if (startVersion !== dataVersion || pendingSaves > 0 || unsavedChanges) return;
            writeCache(fresh);
            if (JSON.stringify(fresh) !== JSON.stringify(data)) {
                data = fresh;
                savedState.clear();
                window.dispatchEvent(new Event("vp-data-updated"));
            }
        }).catch(error => console.error("Background refresh failed:", error))
          .finally(() => { refreshing = null; });
    }
    function load() {
        if (data) return Promise.resolve(data);
        if (loading) return loading;
        const cached = readCache();
        // Firebase is read only when the site is first opened in this browser tab, or when the page is refreshed.
        // Moving between pages in the same tab uses the saved copy.
        const navType = performance.getEntriesByType ? (performance.getEntriesByType("navigation")[0] || {}).type : "";
        const readFromFirebase = !sessionStorage.getItem("vp-read-this-tab") || navType === "reload";
        sessionStorage.setItem("vp-read-this-tab", "1");
        if (cached && KEYS.every(k => cached.data[k])) {
            Object.entries(cached.positions || {}).forEach(([key, value]) => storedPositions.set(key, value));
            data = cached.data;               // instant: the page opens from the saved copy
            if (readFromFirebase) refreshInBackground();
            return Promise.resolve(data);
        }
        return loading = fetchFromServer()
            .then(fresh => { writeCache(fresh); return (data = fresh); })
            .finally(() => { loading = null; });
    }
    // Empties one database: a backup copy is written first, then every record of it is removed.
    async function clearDatabase(key) {
        const dir = await getDataFolder();
        const stamp = "before-clear-" + new Date().toISOString().replace(/[:.]/g, "-");
        const backup = await (await dir.getDirectoryHandle("backups", { create: true })).getDirectoryHandle(stamp, { create: true });
        await writeJsonFile(backup, FILES[key], data[key]);
        await writeJsonFile(dir, FILES[key], structuredClone(DEFAULTS[key]));
        data[key] = structuredClone(DEFAULTS[key]);
        writeCache(data);
        // Check Firebase itself: how many records of this database are still there (the videos "_meta" record is not counted).
        const remaining = await firebaseReady().collection(COLLECTION_SPEC[FILES[key]].coll).get();
        return remaining.docs.filter(d => d.id !== META_DOC).length;
    }

    // Read -> change -> save. `change` may mutate the copy or return a replacement; throwing saves nothing.
    // Saves are instant: the page and the saved copy change at once, and the Firebase write follows in order.
    // A write that fails reloads the data from Firebase and tells the user.
    let pendingSaves = 0;
    let saveQueue = Promise.resolve();
    // The state Firebase has for each database (the base for the next save). Changes that are not saved yet stay on screen.
    const savedState = new Map();
    let unsavedChanges = false;
    // Saved-state tracking: a version for every change; the "saved" report waits for Firebase to have that version.
    let lastSavedVersion = 0;
    const savedWaiters = [];
    let unsavedVideoIds = new Set();
    const settleWaiters = saved => {
        for (let i = savedWaiters.length - 1; i >= 0; i--) {
            if (saved && savedWaiters[i].version <= lastSavedVersion) { savedWaiters[i].resolve(true); savedWaiters.splice(i, 1); }
            else if (!saved) { savedWaiters[i].resolve(false); savedWaiters.splice(i, 1); }
        }
    };
    function computeUnsavedVideoIds() {
        const rowsById = list => new Map(((list && list.videos) || []).map(v => [String(v.id), JSON.stringify(v)]));
        const was = rowsById(savedState.get("videos")), now = rowsById(data.videos);
        const ids = new Set();
        now.forEach((json, id) => { if (was.get(id) !== json) ids.add(id); });
        was.forEach((json, id) => { if (!now.has(id)) ids.add(id); });
        return ids;
    }
    async function flushUnsaved() {
        const covers = dataVersion;
        for (const name of KEYS) {
            if (!savedState.has(name)) continue;
            if (JSON.stringify(savedState.get(name)) === JSON.stringify(data[name])) continue;
            const spec = COLLECTION_SPEC[FILES[name]];
            await writeChanges(spec, firebaseReady().collection(spec.coll), savedState.get(name), data[name]);
            savedState.set(name, structuredClone(data[name]));
        }
        unsavedChanges = false;
        lastSavedVersion = Math.max(lastSavedVersion, covers);
        unsavedVideoIds = new Set();
        settleWaiters(true);
        window.dispatchEvent(new Event("vp-saved"));
    }
    let retries = 0;
    // Saves the unsaved changes. The returned promise resolves only when Firebase has the change.
    function queueFlush() {
        const run = saveQueue.then(flushUnsaved).then(() => { retries = 0; });
        saveQueue = run.catch(error => {
            console.error("Save failed:", error);
            unsavedChanges = true;
            unsavedVideoIds = computeUnsavedVideoIds();
            settleWaiters(false);
            window.dispatchEvent(new Event("vp-save-failed"));
            if (retries++ < 6) setTimeout(() => queueFlush().catch(() => {}), 10000);   // try again in 10 seconds (up to 6 times)
        });
        return run;
    }
    async function update(name, change) {
        const before = data[name];
        const copy = structuredClone(before);
        const result = change(copy);
        const next = result === undefined ? copy : result;
        await awaitAuthReady(); if (!isOwnerSignedIn()) throw fail("Sign in with the owner Google account to save changes.", 403);
        if (!savedState.has(name)) savedState.set(name, structuredClone(before));
        data[name] = next;
        dataVersion++;
        writeCache(data);
        unsavedChanges = true;
        pendingSaves++;
        queueFlush().catch(() => {}).finally(() => { pendingSaves--; });   // saved in the background; the caller does not wait
    }

    /* ---------- videos ---------- */
    function cleanVideo(input = {}) {
        const video = {};
        VIDEO_TEXT_FIELDS.forEach(f => { video[f] = String(input[f] ?? "").trim(); });
        const views = Number(String(input.views ?? "").replace(/,/g, ""));
        video.views = Number.isFinite(views) ? views : 0;
        const tags = Array.isArray(input.tags) ? input.tags : String(input.tags ?? "").split(",");
        video.tags = tags.map(t => String(t).trim()).filter(Boolean);
        video.favorite = input.favorite === true;
        return video;
    }
    const maxVideoId = list => list.reduce((m, v) => Math.max(m, Number(v.id) || 0), 0);
    // Same video = same first URL (slashes and case ignored); with no URL, same title + female stars.
    const videoKey = v => {
        const url = String(v.local || "").trim().toLowerCase().replace(/\\/g, "/");
        return url ? `u:${url}` : `t:${key(v.title)}|${key(v.femaleStars)}`;
    };

    async function addVideo(input) {
        let created;
        await update("videos", d => {
            const id = Math.max(Number(d.nextId) || 1, maxVideoId(d.videos) + 1);
            created = { id, ...cleanVideo(input) };
            d.videos.unshift(created);   // newest video goes first in the stored list (list top, grid first)
            d.nextId = id + 1;
        });
        return created;
    }
    async function editVideo(id, input) {
        let updated;
        await update("videos", d => {
            const index = d.videos.findIndex(v => v.id === id);
            if (index < 0) throw fail("Video not found.", 404);
            updated = { id, ...cleanVideo(input) };
            d.videos[index] = updated;
        });
        return updated;
    }
    async function removeVideo(id) {
        let removed;
        await update("videos", d => {
            const index = d.videos.findIndex(v => v.id === id);
            if (index < 0) throw fail("Video not found.", 404);
            [removed] = d.videos.splice(index, 1);
        });
        return removed;
    }
    async function replaceVideos(list, nextIdHint = 1) {
        const used = new Set();
        list.forEach(v => { const id = Number(v.id); if (Number.isInteger(id) && id > 0) used.add(id); });
        let next = Math.max(Number(nextIdHint) || 1, ...used, 0) + 1;
        const taken = new Set();
        const cleaned = list.map(v => {
            let id = Number(v.id);
            if (!Number.isInteger(id) || id < 1 || taken.has(id)) id = next++;
            taken.add(id);
            return { id, ...cleanVideo(v) };
        });
        await update("videos", () => ({ nextId: Math.max(maxVideoId(cleaned) + 1, Number(nextIdHint) || 1), videos: cleaned }));
        return cleaned.length;
    }
    async function mergeVideos(incoming) {
        const result = { added: 0, skipped: 0 };
        await update("videos", d => {
            const known = new Set(d.videos.map(videoKey));
            let next = Math.max(Number(d.nextId) || 1, maxVideoId(d.videos) + 1);
            incoming.forEach(source => {
                const video = cleanVideo(source);
                if ((!video.title && !video.local) || known.has(videoKey(video))) { result.skipped++; return; }
                known.add(videoKey(video));
                d.videos.push({ id: next++, ...video });
                result.added++;
            });
            d.nextId = next;
        });
        return result;
    }

    /* ---------- stars and companies ---------- */
    // Female and male stars share stars.json (each entry has "gender").
    // Studios and distributors share companies.json (each entry has "roles": ["studio"], ["distributor"] or both).
    // The pages still ask for the four categories; this section translates between the two.
    function scType(type) {
        if (!SC_TYPES.includes(type)) throw fail("Invalid Stars/Companies type.");
        return type;
    }
    const blankCompany = name => {
        const rec = { name: cleanText(name), roles: [] };
        COMPANY_COLUMNS.forEach(c => { rec[c] = ""; });
        return rec;
    };
    // Turns a stored company into the four-category shape the pages use (IAFD / DATA 18 for that role).
    function companyForRole(item, role) {
        const out = { name: item.name, favorite: item.favorite === true };
        if (item.thumbFit) out.thumbFit = item.thumbFit;   // the Fit / Fill choice comes back with the list
        COMPANY_SHARED.forEach(c => { out[c] = item[c] || ""; });
        out.IAFD = item[COMPANY_LINK[role].IAFD] || "";
        out["DATA 18"] = item[COMPANY_LINK[role]["DATA 18"]] || "";
        // All four role-specific links, so the edit panel of a common name can show them.
        COMPANY_COLUMNS.forEach(c => { if (!(c in out)) out[c] = item[c] || ""; });
        return out;
    }
    // Copies the form values into a stored company for one role.
    function setCompanyValues(item, role, values) {
        COMPANY_SHARED.forEach(c => { item[c] = cleanText(values[c]); });
        // A role-specific field (e.g. "IAFD-Distributors") is used when it is sent; otherwise
        // the generic IAFD / DATA 18 value applies to the role being edited.
        COMPANY_TYPES.forEach(r => {
            ["IAFD", "DATA 18"].forEach(generic => {
                const field = COMPANY_LINK[r][generic];
                if (values[field] !== undefined) item[field] = cleanText(values[field]);
                else if (r === role) item[field] = cleanText(values[generic]);
            });
        });
    }
    // Removes one role from a stored company (its IAFD / DATA 18 links for that role are cleared).
    function dropRole(item, role) {
        item.roles = item.roles.filter(r => r !== role);
        Object.values(COMPANY_LINK[role]).forEach(c => { item[c] = ""; });
        return item;
    }
    // Keeps only valid fields of a stored or imported company.
    function normalizeCompany(input) {
        const rec = blankCompany(input.name);
        rec.roles = Array.isArray(input.roles) ? input.roles.filter(r => COMPANY_TYPES.includes(r)) : [];
        COMPANY_COLUMNS.forEach(c => { rec[c] = cleanText(input[c]); });
        return rec;
    }
    // Fills blanks in `target` from `source` and adds source's roles (used when two lists name the same company).
    function mergeCompany(target, source) {
        source.roles.forEach(r => { if (!target.roles.includes(r)) target.roles.push(r); });
        COMPANY_COLUMNS.forEach(c => { if (!target[c] && source[c]) target[c] = source[c]; });
    }
    // Entries of one category, e.g. only the female stars, or only the studios.
    function itemsOf(type) {
        const items = data[collectionOf(type)].items;
        if (STAR_TYPES.includes(type)) return items.filter(i => i.gender === type);
        if (COMPANY_TYPES.includes(type)) return items.filter(i => (i.roles || []).includes(type)).map(i => companyForRole(i, type));
        return items;
    }
    // Runs `change` on one star category's entries and saves. The other gender is left as it is.
    async function updateStars(type, change) {
        await update("stars", d => {
            const others = d.items.filter(i => i.gender !== type);
            let mine = { items: d.items.filter(i => i.gender === type) };
            const result = change(mine);
            if (result !== undefined) mine = result;
            d.items = [...others, ...mine.items.map(i => ({ ...i, gender: type }))];
        });
    }
    // Builds one saved star from the form values; the gender is added.
    function cleanStar(name, values = {}, gender) {
        const item = { gender, name: cleanText(name) };
        ["Thumbnails", "Website", "IAFD", "DATA 18", "URL 1", "URL 2", "URL 3", "URL 4", "URL 5", "URL 6", "URL 7", "URL 8", "URL 9", "URL 10"]
            .forEach(c => { item[c] = cleanText(values[c]); });
        return item;
    }
    // Key that identifies an entry inside a collection.
    const recordKey = (collection, name, gender) => (collection === "stars" ? `${gender}|${key(name)}` : key(name));

    async function upsertCompany(type, name, values) {
        let saved;
        await update("companies", d => {
            let item = d.items.find(i => key(i.name) === key(name));
            if (!item) { item = blankCompany(name); d.items.push(item); }
            if (!item.roles.includes(type)) item.roles.push(type);
            setCompanyValues(item, type, values);
            saved = companyForRole(item, type);
        });
        return saved;
    }
    async function removeCompany(type, name) {
        let count = 0;
        await update("companies", d => {
            const item = d.items.find(i => key(i.name) === key(name) && (i.roles || []).includes(type));
            if (!item) throw fail(`"${name}" was not found.`, 404);
            dropRole(item, type);
            if (!item.roles.length) d.items = d.items.filter(i => i !== item);
            count = 1;
        });
        return count;
    }

    // Sets only the favorite flag, leaving every other field of the entry as it is.
    // A name that has no saved record yet (it only appears in video tags) gets one created.
    async function setScFavorite(type, name, favorite) {
        scType(type);
        if (!key(name)) throw fail("A name is required.");
        let saved;
        if (COMPANY_TYPES.includes(type)) {
            await update("companies", d => {
                let item = d.items.find(i => key(i.name) === key(name));
                if (!item) { item = blankCompany(name); d.items.push(item); }
                if (!item.roles.includes(type)) item.roles.push(type);
                item.favorite = favorite;
                saved = { name: item.name, favorite };
            });
        } else {
            await updateStars(type, d => {
                let item = d.items.find(i => i.gender === type && key(i.name) === key(name));
                if (!item) { item = cleanStar(name, {}, type); d.items.push(item); }
                item.favorite = favorite;
                saved = { name: item.name, favorite };
            });
        }
        return saved;
    }
    async function upsertItem(type, name, values) {
        scType(type);
        if (!key(name)) throw fail("A name is required.");
        if (COMPANY_TYPES.includes(type)) return upsertCompany(type, name, values);
        let saved;
        await updateStars(type, d => {
            const index = d.items.findIndex(i => key(i.name) === key(name));
            if (index < 0) { saved = cleanStar(name, values, type); d.items.push(saved); }
            else {
                const favorite = d.items[index].favorite === true;   // editing must not clear the favorite
                const fit = d.items[index].thumbFit;                   // ...or the manual Fit / Fill choice
                saved = cleanStar(d.items[index].name, values, type);
                if (favorite) saved.favorite = true;
                if (fit) saved.thumbFit = fit;
                d.items[index] = saved;
            }
        });
        return saved;
    }
    async function removeItem(type, name) {
        scType(type);
        if (!key(name)) throw fail("A name is required.");
        if (COMPANY_TYPES.includes(type)) return removeCompany(type, name);
        let count = 0;
        await updateStars(type, d => {
            const before = d.items.length;
            d.items = d.items.filter(i => key(i.name) !== key(name));
            count = before - d.items.length;
            if (!count) throw fail(`"${name}" was not found.`, 404);
        });
        return count;
    }

    // Replace a collection with `items`. For stars, `scopeGender` limits it to one gender; for companies,
    // `scopeRole` limits it to one role (the other roles of each company are kept).
    async function replaceItems(collection, items, scope) {
        const seen = new Set();
        const out = [];
        items.forEach(i => {
            if (collection === "stars") {
                const gender = scope || i.gender;
                if (!STAR_TYPES.includes(gender) || !key(i.name)) return;
                const id = recordKey(collection, i.name, gender);
                if (seen.has(id)) return;
                seen.add(id);
                out.push(cleanStar(i.name, i, gender));
            }
        });
        await update(collection, d => {
            if (scope) d.items = [...d.items.filter(i => i.gender !== scope), ...out];
            else d.items = out;
        });
        return out.length;
    }
    async function replaceCompanies(items, scopeRole) {
        const incoming = new Map();
        items.map(normalizeCompany).forEach(rec => {
            if (!key(rec.name)) return;
            if (scopeRole) rec.roles = rec.roles.filter(r => r === scopeRole).length ? [scopeRole] : [];
            if (!rec.roles.length) return;
            const k = key(rec.name);
            if (incoming.has(k)) mergeCompany(incoming.get(k), rec);
            else incoming.set(k, rec);
        });
        await update("companies", d => {
            const kept = scopeRole
                ? d.items.map(i => (i.roles || []).includes(scopeRole) ? dropRole({ ...i, roles: [...i.roles] }, scopeRole) : i).filter(i => i.roles.length)
                : [];
            const byName = new Map(kept.map(i => [key(i.name), i]));
            incoming.forEach((rec, k) => {
                const existing = byName.get(k);
                if (existing) mergeCompany(existing, rec);
                else { kept.push(rec); byName.set(k, rec); }
            });
            d.items = kept;
        });
        return incoming.size;
    }
    // Merge: adds what is new and keeps everything that exists.
    async function mergeItems(collection, items) {
        const result = { added: 0, skipped: 0 };
        await update(collection, d => {
            const known = new Set(d.items.map(i => recordKey(collection, i.name, i.gender)));
            items.forEach(source => {
                const gender = collection === "stars" ? source.gender : undefined;
                if (collection === "stars" && !STAR_TYPES.includes(gender)) { result.skipped++; return; }
                const id = recordKey(collection, source.name, gender);
                if (!key(source.name) || known.has(id)) { result.skipped++; return; }
                known.add(id);
                d.items.push(collection === "stars" ? cleanStar(source.name, source, gender) : normalizeCompany(source));
                result.added++;
            });
        });
        return result;
    }
    async function mergeCompanies(items) {
        const result = { added: 0, skipped: 0 };
        await update("companies", d => {
            const byName = new Map(d.items.map(i => [key(i.name), i]));
            items.map(normalizeCompany).forEach(rec => {
                if (!key(rec.name) || !rec.roles.length) { result.skipped++; return; }
                const existing = byName.get(key(rec.name));
                if (existing) { mergeCompany(existing, rec); result.skipped++; return; }
                d.items.push(rec);
                byName.set(key(rec.name), rec);
                result.added++;
            });
        });
        return result;
    }

    /* ---------- tags ---------- */
    const cleanText = v => String(v ?? "").replace(/\s+/g, " ").trim();
    function cleanSubTags(list) {
        const seen = new Set();
        const out = [];
        (Array.isArray(list) ? list : []).forEach(item => {
            const name = cleanText(item);
            if (name && !seen.has(key(name))) { seen.add(key(name)); out.push(name); }
        });
        return out;
    }
    function assertUniqueTag(tags, name, ignoreId) {
        if (tags.some(t => t.id !== ignoreId && key(t.name) === key(name))) throw fail(`A tag named "${name}" already exists.`, 409);
    }
    async function addTag(input) {
        const name = cleanText(input.name);
        if (!name) throw fail("Tag name is required.");
        let created;
        await update("tags", d => {
            assertUniqueTag(d.tags, name);
            created = { id: uuid(), name, description: cleanText(input.description), subTags: cleanSubTags(input.subTags), isMain: input.isMain === true, hidden: input.hidden === true };
            d.tags.push(created);
        });
        return created;
    }
    async function editTag(id, input) {
        const name = cleanText(input.name);
        if (!name) throw fail("Tag name is required.");
        let updated;
        await update("tags", d => {
            const tag = d.tags.find(t => t.id === id);
            if (!tag) throw fail("Tag not found.", 404);
            assertUniqueTag(d.tags, name, id);
            tag.name = name;
            tag.description = cleanText(input.description);
            tag.subTags = cleanSubTags(input.subTags);
            if (typeof input.isMain === "boolean") tag.isMain = input.isMain;
            if (typeof input.hidden === "boolean") tag.hidden = input.hidden;
            updated = tag;
        });
        return updated;
    }
    async function removeTag(id) {
        let removed;
        await update("tags", d => {
            const index = d.tags.findIndex(t => t.id === id);
            if (index < 0) throw fail("Tag not found.", 404);
            [removed] = d.tags.splice(index, 1);
        });
        return removed;
    }
    // `ids` is the full list of tag ids in the wanted order; anything missing is kept at the end.
    // `hidden` (optional) lists the tag ids removed from the home tag bar; the tags stay in the database.
    async function reorderTags(ids, hidden, separators) {
        if (!Array.isArray(ids)) throw fail("A list of tag ids is required.");
        await update("tags", d => {
            const byId = new Map(d.tags.map(t => [t.id, t]));
            const ordered = [];
            ids.forEach(id => { if (byId.has(id)) { ordered.push(byId.get(id)); byId.delete(id); } });
            d.tags = [...ordered, ...byId.values()];
            if (Array.isArray(hidden)) {
                const hiddenIds = new Set(hidden);
                d.tags.forEach(t => { if (hiddenIds.has(t.id)) t.hidden = true; else delete t.hidden; });
            }
            if (Array.isArray(separators)) {
                const separatorIds = new Set(separators);
                d.tags.forEach(t => { t.separatorAfter = separatorIds.has(t.id); });
            }
        });
    }
    // Merge: new tags are added; existing tags only gain sub-tags (and a description if theirs is empty).
    async function mergeTags(incoming) {
        const result = { added: 0, updated: 0, skipped: 0, subTagsAdded: 0 };
        await update("tags", d => {
            incoming.forEach(source => {
                const name = cleanText(source.name);
                if (!name) return;
                const subTags = cleanSubTags(source.subTags);
                const existing = d.tags.find(t => key(t.name) === key(name));
                if (!existing) {
                    d.tags.push({ id: uuid(), name, description: cleanText(source.description), subTags });
                    result.added++;
                    result.subTagsAdded += subTags.length;
                    return;
                }
                let changed = false;
                subTags.forEach(sub => {
                    if (!existing.subTags.some(s => key(s) === key(sub))) { existing.subTags.push(sub); result.subTagsAdded++; changed = true; }
                });
                if (!existing.description && cleanText(source.description)) { existing.description = cleanText(source.description); changed = true; }
                changed ? result.updated++ : result.skipped++;
            });
        });
        return result;
    }
    async function replaceTags(incoming) {
        const seen = new Set();
        const tags = [];
        incoming.forEach(source => {
            const name = cleanText(source && source.name);
            if (!name || seen.has(key(name))) return;
            seen.add(key(name));
            tags.push({
                id: typeof source.id === "string" && /^[\w-]+$/.test(source.id) ? source.id : uuid(),
                name, description: cleanText(source.description), subTags: cleanSubTags(source.subTags)
            });
        });
        await update("tags", () => ({ tags }));
        return tags.length;
    }

    /* ---------- JSON export / import ---------- */
    function exportData(only) {
        // older "female"/"male" names mean stars, "studio"/"distributor" mean companies
        const name = STAR_TYPES.includes(only) ? "stars" : COMPANY_TYPES.includes(only) ? "companies" : only;
        if (name && !KEYS.includes(name)) throw fail(`Unknown database: ${only}`);
        const databases = name ? { [name]: data[name] } : { ...data };
        return { app: "VideoPin", format: 1, exportedAt: new Date().toISOString(), databases };
    }

    // Turns one database's payload from a file into a plain array (or throws).
    function listFrom(name, payload) {
        const field = name === "videos" ? "videos" : name === "tags" ? "tags" : "items";
        const list = Array.isArray(payload) ? payload : payload && payload[field];
        if (!Array.isArray(list)) throw fail(`The "${name}" data in this file is not a list of ${field === "items" ? "entries" : field}.`);
        if (!list.every(item => item && typeof item === "object")) throw fail(`The "${name}" data contains entries that are not objects.`);
        if (name !== "videos" && !list.every(item => typeof item.name === "string")) {
            throw fail(name === "tags" ? 'Every tag needs a "name".' : `Every "${name}" entry needs a "name".`);
        }
        return { list, nextId: payload && !Array.isArray(payload) ? payload.nextId : undefined };
    }

    // Before a "Replace" import, copies every database into allData/backups/<time>/.
    async function backupData() {
        const name = new Date().toISOString().replace(/[:.]/g, "-");
        const dir = await (await (await getDataFolder()).getDirectoryHandle("backups", { create: true })).getDirectoryHandle(name, { create: true });
        for (const k of KEYS) await writeJsonFile(dir, FILES[k], data[k]);
        return `Firebase backups_${name}_ (all databases)`;
    }

    // Older files have separate "female" and "male" lists. Turns them into one "stars" list
    // (each entry tagged with its gender). `scope` is set when the file held just one gender and
    // no "stars" list, so a Replace only changes that gender.
    function convertLegacyStars(databases) {
        const genders = STAR_TYPES.filter(g => databases[g] !== undefined);
        if (!genders.length) return { databases, scope: undefined };

        const items = [];
        genders.forEach(g => {
            const payload = databases[g];
            const list = Array.isArray(payload) ? payload : (payload && Array.isArray(payload.items) ? payload.items : []);
            list.forEach(i => { if (i && typeof i === "object") items.push({ ...i, gender: g }); });
        });
        const out = { ...databases };
        genders.forEach(g => delete out[g]);
        const existing = out.stars;
        if (existing !== undefined) {
            items.push(...(Array.isArray(existing) ? existing : (existing.items || [])));
        }
        out.stars = { items };
        return { databases: out, scope: genders.length === 1 && existing === undefined ? genders[0] : undefined };
    }

    // Older files have separate "studio" and "distributor" lists. Turns them into one "companies" list.
    // A name that is in both lists becomes one company with both roles; the IAFD and DATA 18 links
    // of each role are kept apart. `scope` is set when the file held one role only and no "companies" list.
    function convertLegacyCompanies(databases) {
        const roles = COMPANY_TYPES.filter(t => databases[t] !== undefined);
        if (!roles.length) return { databases, scope: undefined };

        const listOf = payload => (Array.isArray(payload) ? payload : (payload && Array.isArray(payload.items) ? payload.items : []));
        const merged = new Map();
        const add = rec => {
            const k = key(rec.name);
            if (!k) return;
            const existing = merged.get(k);
            if (existing) mergeCompany(existing, rec);
            else merged.set(k, rec);
        };
        listOf(databases.companies).forEach(i => add(normalizeCompany(i)));
        roles.forEach(role => listOf(databases[role]).forEach(i => {
            const rec = blankCompany(i.name);
            rec.roles = [role];
            COMPANY_SHARED.forEach(c => { rec[c] = cleanText(i[c]); });
            rec[COMPANY_LINK[role].IAFD] = cleanText(i.IAFD);
            rec[COMPANY_LINK[role]["DATA 18"]] = cleanText(i["DATA 18"]);
            add(rec);
        }));

        const out = { ...databases };
        roles.forEach(role => delete out[role]);
        out.companies = { items: [...merged.values()] };
        return { databases: out, scope: roles.length === 1 && databases.companies === undefined ? roles[0] : undefined };
    }

    async function importData(file, { mode = "merge", only } = {}) {
        if (!["merge", "replace"].includes(mode)) throw fail('Import mode must be "merge" or "replace".');
        // older "female"/"male" names mean stars, "studio"/"distributor" mean companies
        const onlyName = STAR_TYPES.includes(only) ? "stars" : COMPANY_TYPES.includes(only) ? "companies" : only;
        if (onlyName && !KEYS.includes(onlyName)) throw fail(`Unknown database: ${only}`);
        if (!file || typeof file !== "object") throw fail("This is not a VideoPin JSON file.");

        // Accept our bundle, or a raw allData/<name>.json file when the caller says which database it is.
        let databases = file.databases;
        if (!databases || typeof databases !== "object") {
            if (only) databases = { [only]: file };
            else if (Array.isArray(file.videos)) databases = { videos: file };
            else if (Array.isArray(file.tags)) databases = { tags: file };
            else throw fail('This is not a VideoPin export file (no "databases" found).');
        }
        // Records from older exports may still use the XV/PH column names; every record gets its columns in order.
        [...KEYS, ...STAR_TYPES, ...COMPANY_TYPES].forEach(name => {
            const payload = databases[name];
            const list = name === "videos" ? (Array.isArray(payload) ? payload : payload && payload.videos) : itemsIn(payload);
            if (!Array.isArray(list)) return;
            const order = linkOrderFor(name);
            list.forEach((item, i, arr) => {
                let out = name === "videos" ? renameLegacyVideoKeys(item) : renameLegacyLinkKeys(item);
                if (order) out = orderLinkColumns(out, order);
                arr[i] = out;
            });
        });
        const starsConverted = convertLegacyStars(databases);
        const companiesConverted = convertLegacyCompanies(starsConverted.databases);
        databases = companiesConverted.databases;
        const starsScope = starsConverted.scope;
        const companiesScope = companiesConverted.scope;
        const names = KEYS.filter(k => databases[k] !== undefined && (!onlyName || k === onlyName));
        if (!names.length) throw fail(only ? `This file has no "${only}" data.` : "This file has no VideoPin databases in it.");

        const parsed = Object.fromEntries(names.map(k => [k, listFrom(k, databases[k])]));   // validate everything first
        const summary = { mode, results: {} };
        if (mode === "replace") summary.backup = await backupData();

        for (const k of names) {
            const { list, nextId } = parsed[k];
            if (mode === "replace") {
                const total = k === "videos" ? await replaceVideos(list, nextId)
                    : k === "tags" ? await replaceTags(list)
                    : k === "companies" ? await replaceCompanies(list, companiesScope)
                    : await replaceItems(k, list, k === "stars" ? starsScope : undefined);
                summary.results[k] = { total };
            } else if (k === "videos") {
                summary.results[k] = await mergeVideos(list);
            } else if (k === "tags") {
                summary.results[k] = await mergeTags(list);
            } else if (k === "companies") {
                summary.results[k] = await mergeCompanies(list);
            } else {
                summary.results[k] = await mergeItems(k, list);
            }
        }
        return summary;
    }

    /* ---------- routing ---------- */
    async function route(method, url, body) {
        const path = url.pathname;
        let match;

        if (method === "GET" && path === "/api/export") {
            const only = url.searchParams.get("only") || "";
            const text = JSON.stringify(exportData(only || undefined), null, 2);
            const day = new Date().toISOString().slice(0, 10);
            return { text, headers: { "Content-Disposition": `attachment; filename="videopin-${only || "all"}-${day}.json"` } };
        }
        if (method === "POST" && path === "/api/import") {
            startTask(`${body.mode === "replace" ? "Replacing" : "Importing"} ${body.only || "all databases"}`);
            try { return { ok: true, ...(await importData(body.data, { mode: body.mode, only: body.only || undefined })) }; }
            finally { endTask(); }
        }
        if (method === "GET" && path === "/api/progress") return { ok: true, task: { ...task } };

        if (method === "GET" && path === "/api/video-files") return { ok: true, folder: "allVideos", paths: [] };

        if (path === "/api/clear-db" && method === "POST") {
            if (!KEYS.includes(body.only)) throw fail("Unknown database.", 400);
            startTask(`Clearing ${body.only}`);
            try { return { ok: true, remaining: await clearDatabase(body.only) }; }
            finally { endTask(); }
        }
        if (path === "/api/clear-empty" && method === "POST") {
            for (const name of KEYS) await writeJsonFile(await getDataFolder(), FILES[name], data[name]);
            return { ok: true };
        }
        if (path === "/api/videos") {
            if (method === "GET") return { ok: true, videos: data.videos.videos };
            if (method === "POST") { const video = await addVideo(body.video || {}); return { ok: true, id: video.id, video }; }
        }
        if ((match = path.match(/^\/api\/videos\/(\d+)$/))) {
            if (method === "PUT") return { ok: true, video: await editVideo(Number(match[1]), body.video || {}) };
            if (method === "DELETE") return { ok: true, video: await removeVideo(Number(match[1])) };
        }

        if (path === "/api/sc/favorite" && method === "PUT") {
            return { ok: true, favorite: await setScFavorite(body.type, body.name, body.favorite === true) };
        }
        if (path === "/api/sc") {
            if (method === "GET") return { ok: true, data: Object.fromEntries(SC_TYPES.map(t => [t, itemsOf(t).map(({ gender, ...rest }) => rest)])) };
            if (method === "PUT") return { ok: true, item: await upsertItem(body.type, body.name, body.values || {}) };
            if (method === "DELETE") return { ok: true, removed: await removeItem(body.type, body.name) };
        }

        if (path === "/api/tags") {
            if (method === "GET") return { ok: true, tags: data.tags.tags };
            if (method === "POST") { const tag = await addTag(body); return { ok: true, tag, tags: data.tags.tags }; }
        }
        if (path === "/api/tags/order" && method === "PUT") { await reorderTags(body.ids, body.hidden, body.separators); return { ok: true, tags: data.tags.tags }; }
        if ((match = path.match(/^\/api\/tags\/([\w-]+)$/))) {
            if (method === "PUT") { const tag = await editTag(match[1], body); return { ok: true, tag, tags: data.tags.tags }; }
            if (method === "DELETE") { const tag = await removeTag(match[1]); return { ok: true, tag, tags: data.tags.tags }; }
        }
        throw fail("Not found", 404);
    }

    // Sign-in for the owner's edits (used by the sign-in button, js/18b-sign-in-button.js).
    window.VideoPinAuth = {
        user() { return fbAuth ? fbAuth.currentUser : null; },
        async signIn() { await firebaseLoaded; firebaseReady(); return fbAuth.signInWithPopup(new firebase.auth.GoogleAuthProvider()); },
        async signOut() { await firebaseLoaded; firebaseReady(); return fbAuth.signOut(); },
        onChange(fn) { firebaseLoaded.then(() => { firebaseReady(); fbAuth.onAuthStateChanged(fn); }); }
    };

    // Used by the page for the Fit / Fill field on each record.
    window.VideoPinData = () => data;
    window.VideoPinUpdate = (name, change) => update(name, change);
    window.VideoPinVersion = () => dataVersion;
    window.VideoPinWaitForSaved = version => new Promise(resolve => {
        if (lastSavedVersion >= version) resolve(true);
        else savedWaiters.push({ version, resolve });
    });
    window.VideoPinUnsavedIds = () => unsavedVideoIds;
    window.VideoPinRewriteVideos = () => writeCollection(COLLECTION_SPEC["videos.json"], firebaseReady().collection("videos"), data.videos || { nextId: 1, videos: [] });
    window.VideoPinRewriteTags = () => writeCollection(COLLECTION_SPEC["tags.json"], firebaseReady().collection("tags"), { tags: (data.tags && data.tags.tags) || data.tags || [] });

    window.fetch = async function (input, init = {}) {
        const raw = typeof input === "string" ? input : (input && input.url) || "";
        if (!raw.startsWith("/api/")) return realFetch(input, init);

        const json = (status, payload) => new Response(JSON.stringify(payload), { status, headers: { "Content-Type": "application/json" } });
        try {
            await load();
            const url = new URL(raw, "http://local");
            const body = init.body ? JSON.parse(init.body) : {};
            const result = await route((init.method || "GET").toUpperCase(), url, body);
            if (result.text !== undefined) return new Response(result.text, { status: 200, headers: { "Content-Type": "application/json", ...result.headers } });
            return json(200, result);
        } catch (error) {
            if (!error.status) console.error("Local API error:", error);
            return json(error.status || 500, { error: error.message || "Something went wrong." });
        }
    };
})();

;

/* ---- js/04-templates.js ---- */
/* =====================================================
   HTML TEMPLATES
   The shared header (with the save notice) and the Add/Edit video modal, injected
   into every page by loadSharedHeader() / loadAddEditVideoModal() in js/17-main.js.
   They live here (not in separate .html files) because pages opened straight from
   disk (file://) are not allowed to fetch() other files.
===================================================== */
/* The VideoPin logo mark. Used by the header logo AND the browser-tab icon (applySiteFavicon),
   so both always show the same image. Change it here only. */
const LOGO_MARK_INNER = `<path class="pin" d="M16 2.8C9.4 2.8 4.1 8 4.1 14.4c0 8 9.3 14.1 11.1 15.2.5.3 1.1.3 1.6 0 1.8-1.1 11.1-7.2 11.1-15.2C27.9 8 22.6 2.8 16 2.8Z"/><circle class="logo-core" cx="16" cy="14.1" r="7.2"/><path class="play" d="M13.8 10.2v7.8l6.1-3.9-6.1-3.9Z"/>`;

const TEMPLATES = {
header: `<header class="header">
    <!-- ==================== LOGO ============================== -->
    <a href="index.html" class="logo" aria-label="VideoPin home">
        <svg class="logo-mark" viewBox="0 0 32 32" aria-hidden="true">${LOGO_MARK_INNER}</svg>
        <span class="logo-wordmark"><span class="logo-video">Video</span><span class="logo-pin-text">Pin</span></span>
    </a>

    <!-- ==================== NAV LINKS ========================== -->
    <nav class="nav-links">
        <a href="index.html" class="nav-link" data-page="home">Home</a>
        <a href="stars.html" class="nav-link" data-page="stars">Stars</a>
        <a href="companies.html" class="nav-link" data-page="companies">Companies</a>
        <a href="tags.html" class="nav-link" data-page="tags">Tags</a>
    </nav>

    <!-- ==================== SEARCH ============================ -->
    <div class="search-container">
        <span class="search-icon">🔍</span>
        <input type="text" id="globalSearch" placeholder="Search videos, stars, studio, tags..." autocomplete="off">
        <button id="searchPasteBtn" class="search-paste" type="button" title="Paste into search" aria-label="Paste into search"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="8" y="3" width="8" height="4" rx="1"/><path d="M16 5h2a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h2"/></svg></button>
        <button id="clearSearchBtn" class="search-clear" type="button" hidden aria-label="Clear search" title="Clear search"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
    </div>

    <!-- ==================== ICON LINKS (Tags, Settings) ========= -->
    <nav class="header-icons">
        <button id="sidebarAddBtn" class="header-icon-link" type="button" title="Add video" aria-label="Add video"><svg class="header-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg></button>
        <div class="settings-menu-wrap">
            <button id="settingsMenuBtn" class="nav-link header-icon-link" type="button" data-page="settings" title="Settings menu" aria-label="Settings menu" aria-haspopup="menu" aria-expanded="false"><svg class="header-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg></button>
            <div id="settingsMenu" class="settings-menu" role="menu" hidden>
                <div class="settings-menu-status" id="menuAccountStatus">Checking sign-in…</div>
                <button type="button" role="menuitem" id="menuAuthBtn">Sign in</button>
                <button type="button" role="menuitem" id="themeToggleBtn" class="settings-menu-theme"><span id="menuThemeLabel">Light mode</span><svg class="icon-sun" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/></svg><svg class="icon-moon" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg></button>
                <button type="button" role="menuitem" id="menuShortcutsBtn">Keyboard shortcuts</button>
                <a role="menuitem" href="health.html">Library health</a>
                <a role="menuitem" href="settings.html">Settings</a>
            </div>
        </div>
    </nav>

</header>

<!-- ==================== BOTTOM TABS (phone and tablet) ==================== -->
<nav class="bottom-tabs" aria-label="Main">
    <a href="index.html" class="bottom-tab" data-page="home"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/></svg><span>Home</span></a>
    <a href="stars.html" class="bottom-tab" data-page="stars"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/></svg><span>Stars</span></a>
    <button type="button" class="bottom-tab-add" id="bottomAddBtn" aria-label="Add video"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg></button>
    <a href="companies.html" class="bottom-tab" data-page="companies"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="3" width="16" height="18" rx="2"/><path d="M9 7h2M13 7h2M9 11h2M13 11h2M9 15h2M13 15h2"/></svg><span>Companies</span></a>
    <button type="button" class="bottom-tab" id="bottomMoreBtn" aria-label="More"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg><span>More</span></button>
</nav>

<!-- ==================== KEYBOARD SHORTCUTS POPUP ==================== -->
<div id="shortcutsModal" class="modal settings-modal">
    <div class="add-modal-content settings-modal-content">
        <div class="add-modal-header">
            <h2>Keyboard shortcuts</h2>
            <button class="modal-close" type="button" data-close-modal aria-label="Close">×</button>
        </div>
        <div id="shortcutsList" class="shortcuts-list"></div>
    </div>
</div>

    <!-- Save / error notice (shown by showNotice()) -->
    <div id="notice" class="app-notice" style="display:none;">
        <div class="app-notice-content">
            <div>
                <strong>Database</strong>
                <span id="noticeMessage">Changes are saved to Firebase.</span>
            </div>
            <div class="app-notice-actions">
                <button id="closeNotice" class="close-notice-btn">×</button>
            </div>
        </div>
    </div>
`,

addEditVideoModal: `
<div id="addVideoModal" class="modal">
    <div class="modal-content add-modal-content">

        <!-- ==================== MODAL HEADER ==================== -->
        <div class="add-modal-header">
            <div>
                <div class="add-modal-kicker">VIDEOPIN DATABASE</div>
                <h2 id="addModalTitle">Add Video</h2>
            </div>
            <button id="closeAddModal" class="modal-close" type="button">×</button>
        </div>

        <!-- ==================== MODAL BODY ==================== -->
        <div class="add-modal-body">

            <!-- ==================== BASIC DETAILS ==================== -->
            <section class="form-section">
                <div class="form-grid five-column-grid">
                    <div class="form-group span-2">
                        <label for="newFemaleStars">Female Stars</label>
                        <div class="form-input-row">
                            <input type="text" id="newFemaleStars" autocomplete="off">
                            <button type="button" class="paste-btn" data-paste-target="newFemaleStars" title="Paste from clipboard">📋</button>
                        </div>
                    </div>
                    <div class="form-group span-2">
                        <label for="newMaleStars">Male Stars</label>
                        <div class="form-input-row">
                            <input type="text" id="newMaleStars" autocomplete="off">
                            <button type="button" class="paste-btn" data-paste-target="newMaleStars" title="Paste from clipboard">📋</button>
                        </div>
                    </div>
                    <div class="form-group ">
                        <label for="newDate">Date</label>
                        <div class="form-input-row">
                            <input type="date" id="newDate">
                        </div>
                    </div>
                </div>
                <div class="form-grid five-column-grid">
                    <div class="form-group span-4">
                        <label for="newTitle">Movie / Video Title <span>*</span></label>
                        <div class="form-input-row">
                            <input type="text" id="newTitle" autocomplete="off" required>
                            <button type="button" class="paste-btn" data-paste-target="newTitle" title="Paste from clipboard">📋</button>
                        </div>
                    </div>
                    <div class="form-group ">
                        <label for="newDuration">Duration</label>
                        <div class="form-input-row">
                            <input type="text" id="newDuration" placeholder="e.g. 12:30" autocomplete="off">
                        </div>
                    </div>
                </div>
                <div class="form-grid five-column-grid">
                    <div class="form-group span-2">
                        <label for="newStudio">Studio</label>
                        <div class="form-input-row">
                            <input type="text" id="newStudio" autocomplete="off">
                            <button type="button" class="paste-btn" data-paste-target="newStudio" title="Paste from clipboard">📋</button>
                        </div>
                    </div>
                    <div class="form-group span-2">
                        <label for="newDistributor">Distributor</label>
                        <div class="form-input-row">
                            <input type="text" id="newDistributor" autocomplete="off">
                            <button type="button" class="paste-btn" data-paste-target="newDistributor" title="Paste from clipboard">📋</button>
                        </div>
                    </div>
                    <div class="form-group ">
                        <label for="newViews">Views</label>
                        <div class="form-input-row">
                            <input type="number" id="newViews" min="0" value="">
                            <button type="button" class="paste-btn" data-paste-target="newViews" title="Paste from clipboard">📋</button>
                        </div>
                    </div>
                </div>
                <div class="form-grid">
                    <div class="form-group full-width">
                        <label for="newTagsText">Tags <small>(Enter or comma adds, drag to reorder)</small></label>
                        <div class="tag-editor" id="newTagsEditor">
                            <div class="tag-editor-chips" id="newTagsChips"></div>
                            <input type="text" id="newTagsText" class="tag-editor-input" placeholder="Type a tag" autocomplete="off">
                            <button type="button" class="tag-editor-paste paste-btn" data-paste-target="newTagsText" title="Paste from clipboard">📋</button>
                        </div>
                        <input type="hidden" id="newTags">
                    </div>
                </div>
            </section>

            <!-- ==================== MEDIA ==================== -->
            <section class="form-section">
                <div class="vid-media-layout">
                    <!-- Thumbnail preview + Fit/Fill, the same pane as the stars/companies edit view -->
                    <div class="vid-thumb-col">
                        <div id="vidThumbPreview" class="sc-thumb sc-thumb-wide sc-edit-thumb-preview" data-fit="crop">
                            <img id="vidThumbImg" alt="">
                            <span id="vidThumbText" class="sc-edit-thumb-text">No thumbnail</span>
                        </div>
                        <div class="sc-align-controls vid-fit-controls" title="Thumbnail alignment">
                            <button type="button" class="settings-seg" data-vid-fit="fit" title="Show the whole image inside the thumbnail">Fit</button>
                            <button type="button" class="settings-seg" data-vid-fit="fill" title="Stretch the image to fill the whole thumbnail">Fill</button>
                        </div>
                    </div>
                    <div class="vid-media-fields">
                <div class="form-grid four-column-grid">
                    <div class="form-group">
                        <label for="newThumbnail">Thumbnail</label>
                        <div class="form-input-row">
                            <input type="text" id="newThumbnail" placeholder="Thumbnail image URL" autocomplete="off">
                            <button type="button" class="paste-btn" data-paste-target="newThumbnail" title="Paste from clipboard">📋</button>
                        </div>
                    </div>
                    <div class="form-group">
                        <label for="newWebsite">Website</label>
                        <div class="form-input-row">
                            <input type="text" id="newWebsite" autocomplete="off">
                            <button type="button" class="paste-btn" data-paste-target="newWebsite" title="Paste from clipboard">📋</button>
                        </div>
                    </div>
                    <div class="form-group">
                        <label for="newIafd">💃 IAFD</label>
                        <div class="form-input-row">
                            <input type="text" id="newIafd" autocomplete="off">
                            <button type="button" class="paste-btn" data-paste-target="newIafd" title="Paste from clipboard">📋</button>
                        </div>
                    </div>
                    <div class="form-group">
                        <label for="newData18">🔞 DATA 18</label>
                        <div class="form-input-row">
                            <input type="text" id="newData18" autocomplete="off">
                            <button type="button" class="paste-btn" data-paste-target="newData18" title="Paste from clipboard">📋</button>
                        </div>
                    </div>
                </div>

                <div class="form-grid four-column-grid">
                    <div class="form-group">
                        <label for="newUrl1">URL 1</label>
                        <div class="form-input-row">
                            <input type="text" id="newUrl1" autocomplete="off">
                            <button type="button" class="paste-btn" data-paste-target="newUrl1" title="Paste from clipboard">📋</button>
                        </div>
                    </div>
                    <div class="form-group">
                        <label for="newVideoUrl2">URL 2</label>
                        <div class="form-input-row">
                            <input type="text" id="newVideoUrl2" autocomplete="off">
                            <button type="button" class="paste-btn" data-paste-target="newVideoUrl2" title="Paste from clipboard">📋</button>
                        </div>
                    </div>
                    <div class="form-group">
                        <label for="newVideoUrl3">URL 3</label>
                        <div class="form-input-row">
                            <input type="text" id="newVideoUrl3" autocomplete="off">
                            <button type="button" class="paste-btn" data-paste-target="newVideoUrl3" title="Paste from clipboard">📋</button>
                        </div>
                    </div>
                    <div class="form-group">
                        <label for="newVideoUrl4">URL 4</label>
                        <div class="form-input-row">
                            <input type="text" id="newVideoUrl4" autocomplete="off">
                            <button type="button" class="paste-btn" data-paste-target="newVideoUrl4" title="Paste from clipboard">📋</button>
                        </div>
                    </div>
                </div>

                <div class="form-grid four-column-grid">
                    <div class="form-group">
                        <label for="newVideoUrl5">URL 5</label>
                        <div class="form-input-row">
                            <input type="text" id="newVideoUrl5" autocomplete="off">
                            <button type="button" class="paste-btn" data-paste-target="newVideoUrl5" title="Paste from clipboard">📋</button>
                        </div>
                    </div>
                    <div class="form-group">
                        <label for="newUrl6">URL 6</label>
                        <div class="form-input-row">
                            <input type="text" id="newUrl6" autocomplete="off">
                            <button type="button" class="paste-btn" data-paste-target="newUrl6" title="Paste from clipboard">📋</button>
                        </div>
                    </div>
                    <div class="form-group">
                        <label for="newUrl7">URL 7</label>
                        <div class="form-input-row">
                            <input type="text" id="newUrl7" autocomplete="off">
                            <button type="button" class="paste-btn" data-paste-target="newUrl7" title="Paste from clipboard">📋</button>
                        </div>
                    </div>
                    <div class="form-group">
                        <label for="newVideoUrl">URL 8</label>
                        <div class="form-input-row">
                            <input type="text" id="newVideoUrl" placeholder="Web address" autocomplete="off">
                            <button type="button" class="paste-btn" data-paste-target="newVideoUrl" title="Paste from clipboard">📋</button>
                        </div>
                    </div>
                </div>
            </section>
        </div>

        <!-- ==================== MODAL ACTIONS ==================== -->
        <div class="modal-actions">
            <button id="deleteEditVideo" class="delete-btn" type="button" style="display:none;">Delete</button>
            <div class="modal-actions-right">
                <button id="cancelAddVideo" class="cancel-btn" type="button">Cancel</button>
                <button id="saveVideo" class="save-btn" type="button">Add Video</button>
            </div>
        </div>

    </div>
</div>
`
};

;

/* ---- js/05-database.js ---- */
/* =====================================================
   JSON DATABASES (load, save, export)
   Everything that talks to the databases (Firebase Firestore, see js/03-local-api.js):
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
   Tags have their own database (Firestore collection tags, via /api/tags) —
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
   Small operations are sent to the local API, which saves them to Firebase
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

    reportWhenSaved(successMessage);
}

// Shows the saved message only once Firebase has the change; otherwise a message that it is not saved yet.
function reportWhenSaved(successMessage) {
    const version = VideoPinVersion();
    VideoPinWaitForSaved(version).then(saved => showNotice(saved ? successMessage : "Not saved to the database yet. It will be saved again."));
}

async function addVideoRecord(video) {
    const result = await apiJson(VIDEOS_API, {
        method: "POST",
        body: JSON.stringify({ video: videoToStored(video) })
    });

    video.id = Number(result.id);   // the next free ID is handed out by the database
    reportWhenSaved("Video added successfully.");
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
           is saved to Firebase backups first). */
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


;

/* ---- js/06-tags-and-filters.js ---- */
/* =====================================================
   TAG BUTTONS + FILTERING/SORTING
   Builds the clickable tag bar under the header, and turns
   the current tag/search/sort selection into the actual
   list of videos that grid-view/list-view should render.
===================================================== */

/* ==================== TAG BUTTONS ==================== */
// Rebuilds the tag bar from masterTags (called after the databases load).
function createHomeTagButtons() {
    const container = $("homeTagSection");
    if (!container) return;

    container.innerHTML = "";
    // The favorites star and All share one selector group.
    const selector = addFavoriteButton(container);
    addTagButton(selector, "all", "All");
    const allButton = selector.querySelector('[data-tag="all"]');
    allButton.classList.remove("tag");
    allButton.classList.add("sc-type-btn");

    let previousKey = "all";
    const separatorAfterKeys = new Set(tagDatabase.filter(isSeparatorAfter).map(tag => getTagKey(tag.name)));
    masterTags.forEach((displayName, key) => {
        if (hiddenFromBar.has(key)) return;   // removed from the bar in "Tags bar order"
        addTagSeparator(container, previousKey, key);
        addTagButton(container, key, displayName);
        if (separatorAfterKeys.has(key)) appendTagSeparator(container);
        previousKey = key;
    });

    // Phone and tablet: a "More" button opens the other tags in a dropdown.
    const more = document.createElement("button");
    more.type = "button";
    more.id = "homeTagMoreBtn";
    more.className = "home-tag-more";
    more.textContent = "More ▾";
    more.setAttribute("aria-haspopup", "menu");
    more.setAttribute("aria-expanded", "false");
    more.addEventListener("click", e => { e.stopPropagation(); setHomeTagMenuOpen($("homeTagMenu").hidden); });
    container.appendChild(more);

    initializeHomeTagEvents();
    syncHomeTag();
    buildHomeTagMenu();
    renderSubTagButtons();
}

// Fills the dropdown with the tag buttons. Each item presses the real tag button, so the filter works the same.
function buildHomeTagMenu() {
    const menu = $("homeTagMenu");
    if (!menu) return;
    menu.innerHTML = "";
    document.querySelectorAll("#homeTagSection .tag[data-tag]").forEach(tag => {
        const item = document.createElement("button");
        item.type = "button";
        item.className = "home-tag-menu-item";
        item.setAttribute("role", "menuitem");
        item.dataset.tag = tag.dataset.tag;
        item.textContent = tag.textContent;
        if (tag.title) item.title = tag.title;
        item.addEventListener("click", () => { tag.click(); setHomeTagMenuOpen(false); });
        menu.appendChild(item);
    });
    syncHomeTagMenu();
}

function syncHomeTagMenu() {
    document.querySelectorAll("#homeTagMenu [data-tag]").forEach(item => {
        const tag = document.querySelector(`#homeTagSection .tag[data-tag="${CSS.escape(item.dataset.tag)}"]`);
        item.classList.toggle("active", !!tag && tag.classList.contains("active"));
    });
}

function setHomeTagMenuOpen(open) {
    const menu = $("homeTagMenu"), button = $("homeTagMoreBtn");
    if (!menu) return;
    menu.hidden = !open;
    button?.setAttribute("aria-expanded", String(open));
    if (!open || !button) return;
    // Place the dropdown under the button, but keep it fully on screen (above the button if there is no room below).
    const r = button.getBoundingClientRect();
    const w = menu.offsetWidth, h = menu.offsetHeight;
    const left = Math.min(Math.max(8, r.right - w), innerWidth - w - 8);
    const below = r.bottom + 6;
    const top = below + h > innerHeight - 8 ? Math.max(8, r.top - h - 6) : below;
    menu.style.left = `${left}px`;
    menu.style.top = `${top}px`;
    menu.style.right = "auto";
}

// Creates one clickable tag button.
function addTagButton(container, value, text) {
    const button = document.createElement("button");
    button.className = "tag";
    button.dataset.tag = value;
    button.textContent = text;

    // The tag's description (from the tag database) is the hover text.
    const description = masterTagDescriptions?.get(getTagKey(value)) || "";
    if (description) button.title = description;
    container.appendChild(button);
}

// Inserts a "|" divider between two tag buttons, but only at the pairs listed in tagSeparators.
function addTagSeparator(container, previousKey, currentKey) {
    if (previousKey.toLowerCase() !== "all") return;   // the divider after All always stays
    appendTagSeparator(container);
}

function appendTagSeparator(container) {
    const separator = document.createElement("span");
    separator.className = "tag-separator";
    separator.textContent = "|";
    container.appendChild(separator);
}

// A tag has a separator after it when set so in "Tags bar" (tags saved before that setting use the old defaults: Rel and In).
const isSeparatorAfter = tag => (tag.separatorAfter === undefined ? ["rel", "in"].includes(getTagKey(tag.name)) : tag.separatorAfter === true);

// Wires click handlers on every tag button to update currentTag and re-render.
function initializeHomeTagEvents() {
    document.querySelectorAll("#homeTagSection [data-tag]").forEach(button => {
        button.addEventListener("click", () => {
            currentTag = getTagKey(button.dataset.tag);
            currentSubTag = "all";
            if (currentSource === "favorites") currentSource = "all";   // one selection at a time
            syncSourceFilter();
            syncHomeTag();
            renderSubTagButtons();
            refreshCurrentView();
        });
    });
}

// Highlights whichever tag button matches currentTag.
function syncHomeTag() {
    const favoritesOn = currentSource === "favorites";
    document.querySelectorAll("#homeTagSection [data-tag]").forEach(button => {
        button.classList.toggle("active", !favoritesOn && getTagKey(button.dataset.tag) === currentTag);
    });
    syncHomeFavorite();
    syncHomeTagMenu();
}

// The favorites star before All: same job as the star on the Stars / Companies pages.
// It switches the home source filter to Favorites, and clicking it again returns to All.
function addFavoriteButton(container) {
    // Same segmented group as the stars page: a rounded switch holding one icon button.
    const group = document.createElement("div");
    group.className = "sc-type-switch sc-type-icons home-fav-switch";
    const button = document.createElement("button");
    button.type = "button";
    button.className = "sc-type-btn home-fav-btn";
    button.title = "Favorites";
    button.setAttribute("aria-label", "Favorites");
    button.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3.5l2.6 5.3 5.8.8-4.2 4.1 1 5.8L12 16.8l-5.2 2.7 1-5.8-4.2-4.1 5.8-.8z"/></svg>';
    button.addEventListener("click", () => {
        currentSource = currentSource === "favorites" ? "all" : "favorites";
        // Favorites always start alphabetical; the user can still pick another sort afterwards.
        if (currentSource === "favorites" && $("sortSelect")) $("sortSelect").value = "title";
        syncSourceFilter();
        refreshCurrentView();
    });
    group.appendChild(button);
    container.appendChild(group);
    return group;
}

// Highlights the favorites star while the source filter is on Favorites.
function syncHomeFavorite() {
    const button = document.querySelector("#homeTagSection .home-fav-btn");
    if (!button) return;
    const on = currentSource === "favorites";
    button.classList.toggle("active", on);
    button.setAttribute("aria-pressed", String(on));
}

/* ==================== SUB-TAGS ==================== */
// Shows the sub-tags stored in the tag database for the currently selected main tag.
// The All button clears the sub-tag filter while keeping the main tag selected.
function renderSubTagButtons() {
    const container = $("subTagSection");
    if (!container) return;

    container.innerHTML = "";
    const subTags = masterTagSubTags?.get(getTagKey(currentTag)) || [];

    // No main tag selected, or this main tag has no configured sub-tags.
    if (currentTag === "all" || !subTags.length) {
        container.style.display = "none";
        currentSubTag = "all";
        return;
    }

    container.style.display = "flex";
    addSubTagButton(container, "all", "All");
    subTags.forEach(subTag => addSubTagButton(container, getTagKey(subTag), subTag));
    syncSubTag();
}

function addSubTagButton(container, value, text) {
    const button = document.createElement("button");
    button.className = "subtag-btn";
    button.dataset.subtag = value;
    button.textContent = text;
    button.addEventListener("click", () => {
        currentSubTag = getTagKey(value);
        syncSubTag();
        refreshCurrentView();
    });
    container.appendChild(button);
}

function syncSubTag() {
    document.querySelectorAll("#subTagSection .subtag-btn").forEach(button => {
        button.classList.toggle("active", getTagKey(button.dataset.subtag) === currentSubTag);
    });
}

/* ==================== SOURCE FILTER (All / Local / New) ==================== */
// Wires the All/Local/New buttons in the toolbar; clicking one updates currentSource and re-renders.
// "New" triggers a (re)scan of the picked video folder before switching over — see js/13-new-files.js.
function initializeSourceFilterDropdown() {
    const wrapper = document.getElementById("sourceFilter");
    const toggle = document.getElementById("sourceFilterToggle");
    if (!wrapper || !toggle) return;

    toggle.addEventListener("click", e => {
        e.stopPropagation();
        const open = wrapper.classList.toggle("open");
        toggle.setAttribute("aria-expanded", String(open));
    });

    wrapper.querySelectorAll(".sc-type-btn").forEach(button => {
        button.addEventListener("click", () => {
            wrapper.classList.remove("open");
            toggle.setAttribute("aria-expanded", "false");
        });
    });

    document.addEventListener("click", e => {
        if (!wrapper.contains(e.target)) {
            wrapper.classList.remove("open");
            toggle.setAttribute("aria-expanded", "false");
        }
    });
}

function initializeSourceFilter() {
    initializeSourceFilterDropdown();
    document.querySelectorAll("#sourceFilter .sc-type-btn").forEach(button => {
        button.addEventListener("click", async () => {
            const source = button.dataset.source;

            try {
                if (source === "new") await refreshNewVideoFiles();
            } catch (error) {
                console.error("Source filter error:", error);
                alert(`Something went wrong switching to "${button.textContent}": ${error.message || error}`);
                return;
            }

            currentSource = source;
            syncSourceFilter();
            refreshCurrentView();
        });
    });
}

// Highlights whichever source-filter button matches currentSource.
function syncSourceFilter() {
    document.querySelectorAll("#sourceFilter .sc-type-btn").forEach(button => {
        button.classList.toggle("active", button.dataset.source === currentSource);
    });
    syncHomeTag();

    const selected = document.querySelector(`#sourceFilter .sc-type-btn[data-source="${CSS.escape(currentSource)}"]`);
    const label = document.getElementById("sourceFilterLabel");
    // Favorites is switched on by the star before All, so it has no menu item; show it in the label.
    if (label) label.textContent = selected ? selected.textContent.trim() : (currentSource === "favorites" ? "★ Star" : "All");
}

/* ==================== FILTERING / SORTING ==================== */
// Returns videos matching the current tag + source + search text (the single source of truth for what's "visible").
function getFilteredVideos() {
    const search = searchKey(searchText);

    // "New" filter shows folder-scan results instead of the `videos` list — see js/13-new-files.js.
    if (currentSource === "new") {
        if (!search) return newVideoFiles;
        return newVideoFiles.filter(video => video.title.toLowerCase().includes(search) || video.local.toLowerCase().includes(search));
    }

    return videos.filter(video => {
        // Main tag and sub-tag work together. A selected sub-tag must be
        // present in the video's tags AND the video must also contain the
        // currently selected main tag. The All sub-tag clears only the
        // sub-tag filter while keeping the main tag filter active.
        if (currentTag !== "all") {
            const matchesMainTag = video.tags.some(t => getTagKey(t) === currentTag);
            if (!matchesMainTag) return false;
        }
        if (currentSubTag !== "all") {
            const matchesSubTag = video.tags.some(t => getTagKey(t) === currentSubTag);
            if (!matchesSubTag) return false;
        }
        if (currentSource === "local" && !isLocalVideo(video)) return false;
        if (currentSource === "favorites" && !isFavorite(video)) return false;
        if (!search) return true;

        const searchableText = [
            video.title, video.femaleStars, video.maleStars, video.studio,
            video.distributor, ...getDisplayTags(video),
            video.local, video.url2, video.url3, video.url4, video.url5,
            video.iafd, video.data18, video.url6, video.url7
        ].map(searchKey).join(" ");

        return searchWordsMatch(searchableText, search);
    });
}

// Random positions for "Random Sort", keyed by video object. Re-seeded only when the
// user picks Random Sort, so the order stays steady while searching or switching views.
let randomSortPositions = new Map();

function reseedRandomSort() {
    randomSortPositions = new Map();
}

function getRandomPosition(video) {
    if (!randomSortPositions.has(video)) randomSortPositions.set(video, Math.random());
    return randomSortPositions.get(video);
}

// Sorts (in place) according to the toolbar's sort dropdown; "default" leaves the stored order untouched.
function sortVideos(list) {
    const sort = $("sortSelect")?.value;

    switch (sort) {
        case "random":   return list.sort((a, b) => getRandomPosition(a) - getRandomPosition(b));
        case "longest":  return list.sort((a, b) => durationToSeconds(b.duration) - durationToSeconds(a.duration));
        case "shortest": return list.sort((a, b) => durationToSeconds(a.duration) - durationToSeconds(b.duration));
        case "views":    return list.sort((a, b) => b.views - a.views);
        case "oldest":   return list.sort((a, b) => dateToSortValue(a.date) - dateToSortValue(b.date));
        case "views-low": return list.sort((a, b) => a.views - b.views);
        case "title":    return list.sort((a, b) => String(a.title).localeCompare(String(b.title)));
        default:         return list;
    }
}

// Turns a stored "YYYY-MM-DD" date into a number for sorting; missing dates sort last.
function dateToSortValue(date) {
    const value = date ? Date.parse(`${date}T00:00:00`) : NaN;
    return Number.isNaN(value) ? Number.MAX_SAFE_INTEGER : value;
}

// Converts an "HH:MM:SS" duration string to a plain seconds number, for sorting by length.
function durationToSeconds(duration) {
    if (!duration) return 0;
    const parts = String(duration).split(":").map(Number);
    if (parts.some(v => !Number.isFinite(v))) return 0;

    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    return Number(parts[0]) || 0;
}


;

/* ---- js/07-grid-view.js ---- */
/* =====================================================
   GRID VIEW (home page thumbnail grid)
   Renders the video-card grid, builds the right kind of
   preview per URL type (image/video/external/broken), and
   handles hover-to-preview for local video files.
===================================================== */

/* ==================== GRID RESIZE ====================
   Re-render the grid after a window resize, debounced, since
   the number of columns depends on window width. */
let resizeTimer;
window.addEventListener("resize", () => {
    if (currentView !== "grid") return;
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(renderGrid, 100);
});

/* ==================== RENDER ==================== */
// Renders the filtered/sorted video list into masonry-style columns. Pass customList to render an arbitrary order.
function renderGrid(customList = null) {
    detachVideoLinksInline(); // the open details panel may sit inside the grid; move it out first
    try { renderGridCards(customList); }
    finally { restoreVideoLinksInline(); }
}

function renderGridCards(customList = null) {
    const grid = $("videoGrid");
    const emptyMessage = $("emptyMessage");
    if (!grid) return;

    const result = customList ? [...customList] : sortVideos(getFilteredVideos());
    grid.innerHTML = "";

    if (!result.length) {
        if (emptyMessage) emptyMessage.style.display = "block";
        return;
    }
    if (emptyMessage) emptyMessage.style.display = "none";
    fillVideoGrid(grid, result, getGridColumnCount());
}

// Builds the masonry columns inside `grid` and places the cards. Also used by the Stars details view.
function fillVideoGrid(grid, list, columnCount) {
    grid.innerHTML = "";
    grid.style.gridTemplateColumns = `repeat(${columnCount}, minmax(0, 1fr))`;
    const columns = Array.from({ length: columnCount }, () => {
        const column = document.createElement("div");
        column.className = "video-column";
        grid.appendChild(column);
        return column;
    });

    const cards = list.map(video => createVideoCard(video));
    // A card's height depends on its image/video, so re-place cards once each media item has loaded.
    cards.forEach(card => card.querySelectorAll("img, video").forEach(media => {
        const event = media.tagName === "VIDEO" ? "loadedmetadata" : "load";
        media.addEventListener(event, () => scheduleGridLayout(grid));
        media.addEventListener("error", () => scheduleGridLayout(grid));
    }));
    grid._cards = cards;
    grid._columns = columns;
    layoutGridCards(grid);
    setupVideoHover();
}

// Loads arrive one by one, so wait briefly and re-place once instead of re-placing per image.
function scheduleGridLayout(grid) {
    clearTimeout(grid._layoutTimer);
    grid._layoutTimer = setTimeout(() => layoutGridCards(grid), 150);
}

// Places cards left to right, top to bottom, with no fixed rows. Each card goes to the first column
// (from the second onward) whose stack would not end lower than the first column's bottom; if no
// column qualifies, the card goes under the first column.
// Heights are measured in one batch (one browser layout pass), then placement is computed in JS.
function layoutGridCards(grid = $("videoGrid")) {
    if (!grid || !grid._columns || !grid._cards) return;
    const columns = grid._columns;
    const cards = grid._cards;
    if (grid.offsetParent === null) {
        // Not visible yet (cannot measure): show the cards now in turn, and place them properly once it is shown.
        columns.forEach(column => column.replaceChildren());
        cards.forEach((card, index) => columns[index % columns.length].appendChild(card));
        return;
    }
    detachVideoLinksInline();
    try {
        const gap = parseFloat(getComputedStyle(columns[0]).rowGap) || 0;
        const width = columns[0].getBoundingClientRect().width;

        // Measure: put every card in a hidden, column-width box, read all heights once.
        const measure = document.createElement("div");
        measure.style.cssText = `position:absolute;visibility:hidden;left:0;top:0;width:${width}px;`;
        grid.appendChild(measure);
        cards.forEach(card => measure.appendChild(card));
        const heights = cards.map(card => card.offsetHeight);
        measure.remove();

        // Compute placement without touching the DOM.
        const stacks = columns.map(() => []);
        const bottoms = columns.map(() => 0);
        const stackHeight = (i, h) => bottoms[i] + (stacks[i].length ? gap : 0) + h;
        cards.forEach((_, index) => {
            const h = heights[index];
            let target = 0;
            for (let i = 1; i < columns.length; i++) {
                if (stackHeight(i, h) <= bottoms[0]) { target = i; break; }
            }
            bottoms[target] = stackHeight(target, h);
            stacks[target].push(index);
        });

        // Write: append cards in their final columns.
        columns.forEach((column, i) => column.replaceChildren(...stacks[i].map(index => cards[index])));
    }
    finally { restoreVideoLinksInline(); }
}

// Picks how many masonry columns to use based on current viewport width.
function getGridColumnCount() {
    const width = window.innerWidth;
    const preferred = Number(getSetting("columns"));   // Settings > Grid columns ("auto" = NaN)
    if (preferred && width > 700) return preferred;
    if (width <= 500) return 1;
    if (width <= 700) return 2;
    if (width <= 900) return 3;
    if (width <= 1150) return 4;
    return 5;
}

/* One preview renderer per URL type — keeps createVideoCard/createDetailsRow
   simple and makes it obvious where to add a new type later. */
const PREVIEW_BY_TYPE = {
    image: (url, title, duration, thumbnail) => `
        <div class="video-preview">
            <img class="local-image-preview" src="${url}" alt="${title}" loading="lazy">
            ${thumbnail ? `<img class="video-thumbnail-fallback" src="${thumbnail}" alt="${title}" loading="lazy" style="display:none;">` : ""}
            ${thumbnail ? `<div class="thumbnail-error" style="display:none;">Thumbnail unavailable</div>` : ""}
        </div>`,
    video: (url, title, duration, thumbnail) => `
        <div class="video-preview local-video-preview${thumbnail ? " has-thumbnail" : ""}">
            <video preload="metadata" muted playsinline src="${url}" ${duration ? 'data-has-duration="true"' : ""}></video>
            ${thumbnail ? `<img class="video-thumbnail-fallback" src="${thumbnail}" alt="${title}" loading="lazy">` : ""}
            ${thumbnail ? `<div class="thumbnail-error" style="display:none;">Thumbnail unavailable</div>` : ""}
        </div>`,
    external: (url, title, duration, thumbnail) => thumbnail
        ? `
            <img class="external-thumbnail" src="${thumbnail}" alt="${title}" loading="lazy">
            <div class="thumbnail-error" style="display:none;">Thumbnail unavailable</div>
            <span class="external-badge" title="Opens in a new tab">🔗</span>
        `
        : `
            <div class="external-preview">
                <span class="external-icon">🔗</span>
                <span class="external-label">Open link</span>
            </div>
        `,
    broken: (url, title, duration, thumbnail) => thumbnail
        ? `<img class="missing-file-thumbnail" src="${thumbnail}" alt="${title}" loading="lazy"><div class="thumbnail-error" style="display:none;">Thumbnail unavailable</div>`
        : `
            <div class="external-preview broken">
                <span class="external-icon">⚠️</span>
                <span class="external-label">File not found</span>
            </div>
        `
};

// ======== VIDEO CARDS ============================
function createVideoCard(video) {
    const card = document.createElement("article");
    card.className = "video-card";
    card.dataset.videoKey = String(video.id);

    const duration = video.duration || "";
    const url = escapeHTML(video.local);
    const title = escapeHTML(video.title);
    const thumbnail = escapeHTML(video.thumbnail);
    const type = getUrlType(video.local);

    card.innerHTML = `
        ${PREVIEW_BY_TYPE[type](url, title, duration, thumbnail)}
        ${video.isNewFile ? '<div class="new-badge" title="Not yet in the database">🆕 New</div>' : ""}
        <div class="duration-badge"${duration ? "" : ' style="display:none;"'}><span class="card-meta-icon" aria-hidden="true">◷</span><span>${escapeHTML(duration)}</span></div>
        ${video.views ? `<div class="card-views"><span class="card-meta-icon" aria-hidden="true">◉</span><span>${escapeHTML(video.views.toLocaleString())} K</span></div>` : ""}
        ${favButtonHTML(video)}
        <div class="card-overlay">
            <div class="card-title" title="Open video details">${title}</div>
        </div>
    `;

    if (type === "video") {
        const videoElement = card.querySelector("video");
        const thumbnailFallback = card.querySelector(".video-thumbnail-fallback");
        if (videoElement) {
            videoElement.muted = true;
            videoElement.playsInline = true;
            videoElement.preload = "auto";
            videoElement.addEventListener("error", () => {
                videoElement.dataset.previewError = "true";
                if (thumbnailFallback) {
                    videoElement.style.opacity = "0";
                    thumbnailFallback.style.opacity = "1";
                }
            }, { once: true });
            if (thumbnailFallback) {
                videoElement.style.opacity = "0";
                thumbnailFallback.style.opacity = "1";
            } else {
                // Without a thumbnail, keep the local video visible instead of
                // hiding it and leaving a black card before/after hover.
                videoElement.style.opacity = "1";
            }
            if (!duration) {
                loadVideoDuration(videoElement, card.querySelector(".duration-badge"));
            }
        }
    }

    // If a local image/file path is missing, show the stored thumbnail instead.
    if (type === "image" && !/^https?:\/\//i.test(video.local)) {
        const imageElement = card.querySelector(".local-image-preview");
        const thumbnailFallback = card.querySelector(".video-thumbnail-fallback");
        if (imageElement) {
            imageElement.addEventListener("error", () => {
                imageElement.style.display = "none";
                if (thumbnailFallback) thumbnailFallback.style.display = "block";
            }, { once: true });
        }
    }

    // Any thumbnail URL can fail because it is invalid, unavailable, blocked, or no longer exists.
    // Replace the broken image with a clear message instead of showing the browser broken-image icon.
    card.querySelectorAll("img").forEach(img => {
        const isThumbnail = img.classList.contains("video-thumbnail-fallback") ||
            img.classList.contains("external-thumbnail") ||
            img.classList.contains("missing-file-thumbnail");
        if (!isThumbnail) return;
        img.addEventListener("error", () => {
            img.style.display = "none";
            const error = img.parentElement?.querySelector(".thumbnail-error");
            if (error) error.style.display = "flex";
            const preview = img.closest(".local-video-preview");
            if (preview) preview.classList.remove("has-thumbnail");
        }, { once: true });
    });

    // Clicking the card itself opens the playable destination in a new tab.
    // The title is handled separately below so it can open the details popup.
    card.addEventListener("click", () => openVideoFromCard(video));

    card.querySelector(".card-title")?.addEventListener("click", e => {
        e.stopPropagation();
        openVideo(video);
    });

    return card;
}

function setupVideoHover() {
    if (getSetting("hoverPreview") === "off") return;   // Settings > Playback > Hover preview
    document.querySelectorAll(".video-card").forEach(card => {
        const video = card.querySelector("video");
        if (!video) return;

        const thumbnail = card.querySelector(".video-thumbnail-fallback");
        const showPreview = () => {
            if (video.dataset.previewError === "true") return;
            video.style.opacity = "1";
            if (thumbnail) thumbnail.style.opacity = "0";
            video.play().catch(() => {});
        };
        const hidePreview = () => {
            video.pause();
            try { video.currentTime = 0; } catch (e) {}
            if (thumbnail) {
                video.style.opacity = "0";
                thumbnail.style.opacity = "1";
            } else {
                video.style.opacity = "1";
            }
        };
        card.addEventListener("mouseenter", showPreview);
        card.addEventListener("mouseleave", hidePreview);
    });
}


;

/* ---- js/08-list-view.js ---- */
/* =====================================================
   LIST VIEW (home page table/spreadsheet-style view)
   Renders the alternate table layout: one header row plus
   one row per video with its key columns.
===================================================== */

// Header sorting state for list view.
// Clicking a header selects that column; clicking it again reverses the direction.
let listSortKey = null;
let listSortDirection = "asc";

const LIST_COLUMNS = [
    ["title", "Video", "minmax(250px, 1fr)"],
    ["femaleStars", "Female Stars", "180px"],
    ["maleStars", "Male Stars", "175px"],
    ["studio", "Studio", "135px"],
    ["distributor", "Distributor", "130px"],
    ["tags", "Tags", "minmax(140px, 1fr)"],
    ["date", "Date", "90px"],
    ["duration", "Duration", "70px"],
    ["views", "Views (K)", "60px"]
];

const DEFAULT_VISIBLE_LIST_COLUMNS = LIST_COLUMNS.map(([key]) => key);
let visibleListColumns = (() => {
    try {
        const saved = JSON.parse(localStorage.getItem("videopin.listVisibleColumns") || "null");
        if (Array.isArray(saved)) {
            const valid = saved.filter(key => LIST_COLUMNS.some(col => col[0] === key));
            if (valid.length) return valid;
        }
    } catch (e) {}
    return [...DEFAULT_VISIBLE_LIST_COLUMNS];
})();

function getVisibleListColumns() {
    return LIST_COLUMNS.filter(([key]) => visibleListColumns.includes(key));
}

// Column widths in px chosen on the Settings page, stored as { key: px }.
// A column with no saved width keeps its default from LIST_COLUMNS.
const LIST_WIDTHS_KEY = "videopin.listColumnWidths";

function loadListColumnWidths() {
    try { return JSON.parse(localStorage.getItem(LIST_WIDTHS_KEY) || "{}") || {}; }
    catch { return {}; }
}

function saveListColumnWidths(widths) {
    try { localStorage.setItem(LIST_WIDTHS_KEY, JSON.stringify(widths)); } catch { /* storage blocked */ }
}

// The number of px in a default width such as "180px" or "minmax(250px, 1fr)" (used as the starting value).
function defaultColumnPx(width) {
    const match = /(\d+)px/.exec(width);
    return match ? Number(match[1]) : 100;
}

// Builds the CSS grid template for the visible columns, using saved px widths where set.
function getListGridTemplate() {
    const widths = loadListColumnWidths();
    return getVisibleListColumns()
        .map(([key, , width]) => (widths[key] ? `${widths[key]}px` : width))
        .join(" ");
}

function initializeColumnVisibility() {
    const wrapper = $("columnVisibility");
    const toggle = $("columnVisibilityToggle");
    const menu = $("columnVisibilityMenu");
    if (!wrapper || !toggle || !menu) return;

    // Rebuild safely if this initializer is ever called again.
    if (toggle.dataset.columnVisibilityInitialized === "true") return;
    toggle.dataset.columnVisibilityInitialized = "true";

    menu.innerHTML = "";
    LIST_COLUMNS.forEach(([key, label]) => {
        const item = document.createElement("label");
        item.className = "column-visibility-item";
        item.innerHTML = `<input type="checkbox" data-column-key="${key}"><span>${label}</span>`;
        const checkbox = item.querySelector("input");
        checkbox.checked = visibleListColumns.includes(key);
        checkbox.addEventListener("change", () => {
            const checked = menu.querySelectorAll("input:checked");
            if (!checked.length) {
                checkbox.checked = true;
                return;
            }
            visibleListColumns = [...checked].map(input => input.dataset.columnKey);
            localStorage.setItem("videopin.listVisibleColumns", JSON.stringify(visibleListColumns));
            if (listSortKey && !visibleListColumns.includes(listSortKey)) clearListSort();
            renderList();
        });
        menu.appendChild(item);
    });

    toggle.addEventListener("click", event => {
        event.stopPropagation();
        const open = wrapper.classList.toggle("open");
        toggle.setAttribute("aria-expanded", String(open));
    });
    document.addEventListener("click", event => {
        if (!wrapper.contains(event.target)) {
            wrapper.classList.remove("open");
            toggle.setAttribute("aria-expanded", "false");
        }
    });
}

// Renders the filtered/sorted video list as a table. Pass customList for an arbitrary order.
function renderList(customList = null) {
    detachVideoLinksInline(); // the open details panel may sit inside the list; move it out first
    try { renderListRows(customList); }
    finally { restoreVideoLinksInline(); }
}

function renderListRows(customList = null) {
    const container = $("listTable");
    const emptyMessage = $("listEmptyMessage");
    if (!container) return;

    let result = customList ? [...customList] : sortVideos(getFilteredVideos());
    if (!customList && listSortKey) result = sortListByHeader(result, listSortKey, listSortDirection);

    container.innerHTML = "";
    container.style.setProperty("--list-grid-template", getListGridTemplate());

    if (!result.length) {
        if (emptyMessage) emptyMessage.style.display = "block";
        return;
    }
    if (emptyMessage) emptyMessage.style.display = "none";

    container.appendChild(createListHeader());
    result.forEach(video => container.appendChild(createListRow(video)));
}

// Builds the table header row (column labels) and wires up click-to-sort.
function createListHeader() {
    const row = document.createElement("div");
    row.className = "list-row list-header";

    getVisibleListColumns().forEach(([key, label]) => {
        const header = document.createElement("div");
        header.className = "list-sort-header";
        header.dataset.sortKey = key;
        header.setAttribute("role", "button");
        header.setAttribute("tabindex", "0");
        header.setAttribute("aria-label", `Sort by ${label}`);

        const text = document.createElement("span");
        text.className = "list-sort-label";
        text.textContent = label;
        header.appendChild(text);

        if (listSortKey === key) {
            header.classList.add("active");
            header.dataset.sortDirection = listSortDirection;
            header.setAttribute("aria-sort", listSortDirection === "asc" ? "ascending" : "descending");
        } else {
            header.setAttribute("aria-sort", "none");
        }

        const sortHandler = () => {
            if (listSortKey === key) {
                listSortDirection = listSortDirection === "asc" ? "desc" : "asc";
            } else {
                listSortKey = key;
                listSortDirection = "asc";
            }
            renderList();
        };

        header.addEventListener("click", sortHandler);
        header.addEventListener("keydown", event => {
            if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                sortHandler();
            }
        });

        row.appendChild(header);
    });

    return row;
}

// Clears header sorting so the existing toolbar sort is used again.
function clearListSort() {
    listSortKey = null;
    listSortDirection = "asc";
}

// Sorts the currently visible list by the selected header column.
// Empty values remain at the bottom in either direction.
function sortListByHeader(list, key, direction) {
    const multiplier = direction === "desc" ? -1 : 1;

    const getValue = video => {
        switch (key) {
            case "title": return String(video.title || "").trim();
            case "femaleStars": return String(video.femaleStars || "").trim();
            case "maleStars": return String(video.maleStars || "").trim();
            case "studio": return String(video.studio || "").trim();
            case "distributor": return String(video.distributor || "").trim();
            case "tags": return getDisplayTags(video).join(", ").trim();
            case "date": {
                const value = video.date ? Date.parse(`${video.date}T00:00:00`) : NaN;
                return Number.isNaN(value) ? null : value;
            }
            case "duration": return durationToSeconds(video.duration);
            case "views": return Number(video.views) || 0;
            default: return "";
        }
    };

    return list.sort((a, b) => {
        const av = getValue(a);
        const bv = getValue(b);

        const aEmpty = av === null || (typeof av === "string" && !av);
        const bEmpty = bv === null || (typeof bv === "string" && !bv);
        if (aEmpty && bEmpty) return 0;
        if (aEmpty) return 1;
        if (bEmpty) return -1;

        let comparison;
        if (typeof av === "string" && typeof bv === "string") {
            comparison = av.localeCompare(bv, undefined, { sensitivity: "base", numeric: true });
        } else {
            comparison = av < bv ? -1 : av > bv ? 1 : 0;
        }

        return comparison * multiplier;
    });
}

// Builds one table row for a video, wiring up the "open" (click row) action.
/* Each name in a cell becomes its own link. A star, studio or distributor opens its details on
   the Stars / Companies page (stars.html?star=Name&type=female|male, companies.html?company=Name&type=studio|distributor).
   A tag opens the Tags page with that tag selected (tags.html?tag=key). */
function listNameLinksHTML(names, param, type = "") {
    return names.map(name => {
        const value = param === "tag" ? getTagKey(name) : cleanString(name);
        const label = param === "tag" ? getTagDisplayName(name) : cleanString(name);
        const href = param === "star"
            ? `stars.html?star=${encodeURIComponent(value)}&type=${encodeURIComponent(type)}`
            : param === "company"
                ? `companies.html?company=${encodeURIComponent(value)}&type=${encodeURIComponent(type)}`
                : `tags.html?tag=${encodeURIComponent(value)}`;
        return `<a class="list-link" href="${href}" data-list-link="${param}">${escapeHTML(label)}</a>`;
    }).join(", ");
}

function createListRow(video) {
    const row = document.createElement("div");
    row.className = "list-row";
    row.dataset.videoKey = String(video.id);
    const duration = video.duration || "";
    const type = getUrlType(video.local);

    const cells = {
        title: `<div class="list-title open-list-title">${video.thumbnail ? `<img class="list-title-thumb" src="${escapeHTML(normalizeVideoUrl(String(video.thumbnail).trim()))}" alt="" loading="lazy" onerror="this.style.display='none'">` : ""}${video.isNewFile ? '<span class="new-badge-inline">NEW</span>' : ""}<strong>${escapeHTML(video.title)}</strong>${(VideoPinUnsavedIds() || new Set()).has(String(video.id)) ? '<span class="list-unsaved" title="Not saved to the database yet">⚠</span>' : ""}</div>`,
        femaleStars: `<div class="list-female-stars">${video.femaleStars ? `<span class="list-icon">♀️</span><span class="list-column-text">${listNameLinksHTML(parseTags(video.femaleStars), "star", "female")}</span>` : ""}</div>`,
        maleStars: `<div class="list-male-stars">${video.maleStars ? `<span class="list-icon">♂️</span><span class="list-column-text">${listNameLinksHTML(parseTags(video.maleStars), "star", "male")}</span>` : ""}</div>`,
        studio: `<div class="list-studio">${video.studio ? `<span class="list-icon">🎙️</span><span class="list-column-text">${listNameLinksHTML(parseTags(video.studio), "company", "studio")}</span>` : ""}</div>`,
        distributor: `<div class="list-distributor">${video.distributor ? `<span class="list-icon">🤝</span><span class="list-column-text">${listNameLinksHTML(parseTags(video.distributor), "company", "distributor")}</span>` : ""}</div>`,
        tags: `<div class="list-tags">${listNameLinksHTML(video.tags || [], "tag")}</div>`,
        date: `<div class="list-date">${escapeHTML(formatDate(video.date))}</div>`,
        duration: `<div class="list-duration">${escapeHTML(duration)}</div>`,
        views: `<div class="list-views">${video.views ? escapeHTML(video.views.toLocaleString()) : ""}</div>`
    };

    row.innerHTML = getVisibleListColumns().map(([key]) => cells[key]).join("");

    /* Load duration from the local file only when it's actually playable
       inline and the database doesn't already have a duration for it. */
    if (type === "video" && !duration) {
        const videoElement = document.createElement("video");
        videoElement.preload = "metadata";
        videoElement.muted = true;
        videoElement.playsInline = true;
        videoElement.src = video.local;
        loadVideoDuration(videoElement, row.querySelector(".list-duration"));
    }

    // Clicking anywhere on the row opens the video details panel, except on
    // controls inside the row (the favourite button, links, inputs).
    row.addEventListener("click", e => {
        if (e.target.closest("button, a, input, select, textarea, label")) return;
        openVideo(video);
    });


    return row;
}


;

/* ---- js/09-video-links-modal.js ---- */
/* =====================================================
   VIDEO LINKS MODAL
   The popup shown when a video card/row is clicked: lists
   all of that video's links/URLs plus its details, and can
   preview a local video or open any link in a new tab.
===================================================== */

// Entry point used by the video title: opens the existing details/links popup.
function openVideo(video) {
    openVideoLinksModal(video);
}

// Entry point used when the Home page card body is clicked.
// Priority: local -> URL 2 -> ... -> URL 5.
// Local videos are routed through watch.html in a new tab; web URLs are opened directly.
function openVideoFromCard(video) {
    const localUrl = video?.local || "";

    if (localUrl && isLocalVideo({ local: localUrl })) {
        const watchUrl = `watch.html?src=${encodeURIComponent(localUrl)}`;
        window.open(watchUrl, "_blank", "noopener");
        return;
    }

    const fallbackUrl = [video?.local, video?.url2, video?.url3, video?.url4, video?.url5]
        .map(cleanString)
        .find(Boolean);

    if (fallbackUrl) {
        openVideoLink(fallbackUrl);
        return;
    }

    // Preserve the existing no-link behavior rather than changing the card UI.
    openVideoLinksModal(video);
}

/* ==================== BUILD & OPEN THE MODAL ==================== */
let currentLinksVideo = null; // the video the modal is currently showing (used for context; cleared on close)

// Builds and shows the links modal for one video: action buttons, links grid, and details sidebar.
function openVideoLinksModal(video, allowPopup = true) {
    currentLinksVideo = video;
    const modal = $("videoLinksModal");
    if (!modal) return;

    $("videoLinksTitle").textContent = video.title || "Video Links";

    const links = $("videoLinksList");
    if (!links) return;
    links.innerHTML = "";
    // List view: the panel is inline, so Edit goes in the header (before ×). Grid popup keeps it in the body.
    const inHeader = true;   // Edit sits in the header, before the close icon
    modal.querySelector(".video-links-header-edit")?.remove();
    modal.querySelector(".video-link-fav-btn")?.remove();

    const createLinkButton = (field, label) => {
        const url = video[field] || "";
        return url ? `<button class="video-link-btn link-button" data-field="${field}" type="button">${escapeHTML(label)}</button>` : "";
    };

    // Layout: preview (left), all links (centre, including the ones not set), details (right, unchanged).
    const hostOf = url => {
        try { return new URL(normalizeVideoUrl(String(url).trim())).hostname.replace(/^www\./, ""); }
        catch { return String(url).slice(0, 40); }
    };
    const thumb = video.thumbnail ? normalizeVideoUrl(String(video.thumbnail).trim()) : "";
    // Same button as the Stars panel: the site name (or the field name when the link is not set).
    const linkItem = (field, label) => {
        const url = video[field] || "";
        if (!url) return "";                       // no button for a link that is not set
        return `<button type="button" class="sc-detail-link link-button" data-field="${field}" title="${escapeHTML(url)}"><span class="sc-detail-link-text">${escapeHTML(linkSiteName(url))}</span></button>`;
    };

    links.innerHTML = `
        <div class="video-links-grid vl-3col">
            <div class="vl-preview">
                ${thumb ? `<img class="vl-preview-img" src="${escapeHTML(thumb)}" alt="" onerror="this.style.display='none'">` : `<div class="vl-preview-empty">No preview</div>`}
            </div>
            <div class="vl-center">
                <div class="sc-details-links">
                    ${linkItem("website", "Website")}
                    ${linkItem("url1", "URL 1")}
                    ${linkItem("url2", "URL 2")}
                    ${linkItem("url3", "URL 3")}
                    ${linkItem("url4", "URL 4")}
                    ${linkItem("url5", "URL 5")}
                    ${linkItem("iafd", "IAFD")}
                    ${linkItem("data18", "DATA 18")}
                    ${linkItem("url6", "INTRO")}
                    ${linkItem("url7", "Others")}
                    ${linkItem("local", "URL 8")}
                </div>
                ${inHeader ? "" : `
                <div class="video-link-edit-row">
                    <button class="video-link-edit-btn" type="button">✎ Edit Video</button>
                </div>`}
            </div>
            <aside class="video-links-details">
                <div class="video-links-details-heading">Video Details</div>
                <div class="video-links-details-cols">
                    <div class="video-links-details-col">
                        ${video.date || video.duration || video.views ? `
                            <div class="video-links-meta">
                                ${video.date ? `<span>📅 ${escapeHTML(video.date)}</span>` : ""}
                                ${video.duration ? `<span>⏱️ ${escapeHTML(video.duration)}</span>` : ""}
                                ${video.views ? `<span>👁️ ${video.views.toLocaleString()} K Views</span>` : ""}
                            </div>` : ""}
                        ${getDisplayTags(video).length ? `
                            <div class="video-links-tags">
                                ${getDisplayTags(video).map(tag => `<span class="modal-tag">${escapeHTML(tag)}</span>`).join("")}
                            </div>` : ""}
                    </div>
                    <div class="video-links-details-col">
                        <div class="video-links-info">
                            ${video.femaleStars ? `<div class="video-links-info-row"><span>♀️</span><span>${escapeHTML(video.femaleStars)}</span></div>` : ""}
                            ${video.maleStars ? `<div class="video-links-info-row"><span>♂️</span><span>${escapeHTML(video.maleStars)}</span></div>` : ""}
                            ${video.studio ? `<div class="video-links-info-row"><span>🎙️</span><span>${escapeHTML(video.studio)}</span></div>` : ""}
                            ${video.distributor ? `<div class="video-links-info-row"><span>🤝</span><span>${escapeHTML(video.distributor)}</span></div>` : ""}
                        </div>
                    </div>
                </div>
            </aside>
        </div>
    `;

    const linkList = links.querySelector(".sc-details-links");
    if (linkList && !linkList.children.length) linkList.innerHTML = `<div class="sc-details-empty">No links added.</div>`;

    links.querySelectorAll(".link-button").forEach(button => {
        button.addEventListener("click", e => {
            e.stopPropagation();
            const url = video[button.dataset.field];
            if (url) openVideoLink(url);
        });
    });
    const editButton = links.querySelector(".video-link-edit-btn");
    const openEdit = e => {
        e.stopPropagation();
        closeVideoLinksModal();
        openEditVideoModal(video.id);
    };
    editButton?.addEventListener("click", openEdit);
    if (inHeader) {
        modal.querySelector(".video-links-header .modal-close")?.insertAdjacentHTML("beforebegin",
            `<button class="video-link-edit-btn video-links-header-edit" type="button">✎ Edit Video</button>`);
        modal.querySelector(".video-links-header-edit")?.addEventListener("click", openEdit);

        // Favorite star (icon only) sits in the header just before Edit.
        modal.querySelector(".video-links-header-edit")?.insertAdjacentHTML("beforebegin",
            `<button class="video-link-fav-btn" type="button"></button>`);
        const favButton = modal.querySelector(".video-link-fav-btn");
        const paintFavorite = () => {
            const on = isFavorite(video);
            const label = on ? "Remove from favorites" : "Add to favorites";
            favButton.textContent = on ? "★" : "☆";
            favButton.classList.toggle("is-on", on);
            favButton.setAttribute("aria-pressed", String(on));
            favButton.setAttribute("aria-label", label);
            favButton.title = label;
        };
        paintFavorite();
        favButton?.addEventListener("click", e => {
            // Same favorites list as the stars on the cards and the favorites view.
            e.stopPropagation();
            toggleFavorite(video.id);
            paintFavorite();
            if (typeof refreshCurrentView === "function") refreshCurrentView();
        });
    }

    showVideoLinksPanel(video.id, allowPopup);
}

/* ==================== INLINE PLACEMENT ====================
   The details panel opens inline directly under the clicked card (grid) or row (list),
   not as a popup. If that card/row isn't on screen, it falls back to the popup
   (allowPopup = true) when opened by a click. */
let videoLinksInlineId = null; // id of the video whose panel is currently inline (or open)
let videoLinksRestoring = false;    // true while a re-render puts the open panel back (no scrolling then)

// List view: the panel opens inline under its row. Grid view: it stays a popup.
function showVideoLinksPanel(videoId, allowPopup) {
    const modal = $("videoLinksModal");
    if (!modal) return;
    const id = String(videoId);
    const alreadyPopup = modal.classList.contains("show") && !modal.classList.contains("vl-inline") && videoLinksInlineId === id;

    detachVideoLinksInline();
    videoLinksInlineId = id;

    if (allowPopup || alreadyPopup) {
        modal.classList.add("show");
    } else {
        closeVideoLinksModal();
    }
}

// Places the panel right after its row in the list. Returns false if that row isn't rendered.
function placeVideoLinksInline() {
    return false;   // the details panel is a popup in every view
    const modal = $("videoLinksModal");
    if (!modal || videoLinksInlineId === null) return false;

    const row = $("listTable")?.querySelector(`.list-row[data-video-key="${CSS.escape(videoLinksInlineId)}"]`);
    if (!row) return false;

    modal.classList.add("vl-inline");
    row.insertAdjacentElement("afterend", modal);
    row.classList.add("vl-active");
    if (!videoLinksRestoring) modal.scrollIntoView({ behavior: "smooth", block: "nearest" });
    return true;
}

// Moves the panel back to <body> (hidden) so the grid/list can be re-rendered safely.
function detachVideoLinksInline() {
    const modal = $("videoLinksModal");
    document.querySelectorAll(".vl-active").forEach(el => el.classList.remove("vl-active"));
    if (!modal) return;
    modal.classList.remove("vl-inline");
    if (modal.parentElement !== document.body) document.body.appendChild(modal);
}

// Called after the grid or list is rendered: refreshes an open panel, or closes it if its item is gone.
function restoreVideoLinksInline() {
    if (videoLinksInlineId === null) return;
    const video = videos.find(v => String(v.id) === videoLinksInlineId);
    if (!video) { closeVideoLinksModal(); return; }
    videoLinksRestoring = true;
    try { openVideoLinksModal(video, false); } // refresh in place; never pop up again
    finally { videoLinksRestoring = false; }
}

function closeVideoLinksModal() {
    detachVideoLinksInline();
    $("videoLinksModal")?.classList.remove("show");
    videoLinksInlineId = null;
    currentLinksVideo = null;
}

/* ==================== OPENING / PREVIEWING LINKS ==================== */
// "Watch on Web" button: plays a local video inline on watch.html, or opens a web URL directly.
async function previewVideoLink(video, url) {
    const type = getUrlType(url);
    if (type === "broken") {
        showLocalVideoPathError(url);
        return;
    }

    if (isLocalVideo({ local: url })) {
        // Open the new tab immediately so the browser does not block it after the async file check.
        const previewTab = window.open("about:blank", "_blank");
        const playable = await canLoadLocalVideo(url);
        if (!playable) {
            previewTab?.close();
            showLocalVideoPathError(url);
            return;
        }
        const watchUrl = `watch.html?src=${encodeURIComponent(url)}`;
        if (previewTab) {
            previewTab.location.href = watchUrl;
            previewTab.focus();
        } else {
            window.open(watchUrl, "_blank", "noopener");
        }
        return;
    }

    openVideoLink(url);
}

// Alerts the user that a path looks like a Windows/local file path a browser can't open directly.
function showLocalVideoPathError(url) {
    alert(`This entry's path looks like a local file path and can't be opened from a browser:
${url}`);
}

// Probes whether a local video URL actually loads (browser can reach the file), resolving true/false.
function canLoadLocalVideo(url) {
    return new Promise(resolve => {
        const video = document.createElement("video");
        let settled = false;
        let timer;
        const finish = result => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            video.removeAttribute("src");
            video.load();
            resolve(result);
        };

        timer = setTimeout(() => finish(false), 5000);
        video.preload = "metadata";
        video.muted = true;
        video.playsInline = true;
        video.addEventListener("loadedmetadata", () => finish(true), { once: true });
        video.addEventListener("error", () => finish(false), { once: true });
        video.src = url;
        video.load();
    });
}

// "Open in Player"/other link buttons: just opens the URL in a new tab.
function openVideoLink(url) {
    if (url) window.open(url, "_blank", "noopener");
}

/* ==================== MODAL SCAFFOLDING ==================== */
// Injects the (initially empty) modal shell into the page once. Content is filled in by openVideoLinksModal().
function renderVideoLinksModal() {
    if ($("videoLinksModal")) return;

    document.body.insertAdjacentHTML("beforeend", `
        <div id="videoLinksModal" class="modal video-links-modal">
            <div class="modal-content video-links-modal-content">
                <div class="video-links-header">
                    <div>
                        <div class="video-links-kicker">VIDEO DETAILS</div>
                        <h2 id="videoLinksTitle">Video Links</h2>
                    </div>
                    <button id="closeVideoLinksModal" class="modal-close" type="button" aria-label="Close">×</button>
                </div>
                <div id="videoLinksList" class="video-links-list"></div>
            </div>
        </div>
    `);

    $("closeVideoLinksModal")?.addEventListener("click", closeVideoLinksModal);
    $("videoLinksModal")?.addEventListener("click", e => {
        if (e.target === $("videoLinksModal")) closeVideoLinksModal();
    });
}


;

/* ---- js/10-add-edit-video.js ---- */
/* =====================================================
   ADD / EDIT VIDEO
   Opens/closes and fills the Add/Edit form modal, and
   saves (add, edit) or deletes a video, updating both the
   in-memory `videos` array and the database.
===================================================== */

/* ==================== OPEN / CLOSE MODAL ==================== */
// IDs of every input field in the Add/Edit form — used to clear the form in one loop.
const VIDEO_FORM_FIELDS = [
    "newFemaleStars", "newMaleStars", "newTitle", "newStudio", "newDistributor",
    "newDate", "newDuration", "newViews", "newTags", "newThumbnail",
    "newVideoUrl", "newWebsite", "newUrl1", "newVideoUrl2", "newVideoUrl3", "newVideoUrl4", "newVideoUrl5",
    "newIafd", "newData18", "newUrl6", "newUrl7"
];

/* ==================== THUMBNAIL PREVIEW + FIT / FILL ====================
   The preview box and Fit / Fill buttons match the stars/companies edit pane. The choice is stored
   per video in this browser (same storage as the stars pane, under type "video"). A new video has no
   id yet, so its choice is held here and saved once the video is added. */
let pendingVideoThumbFit = "crop";

// The Fit / Fill choice for the video being edited, or the pending one while adding.
function getVideoThumbFitForForm() {
    return editingVideoId !== null ? getThumbFit("video", editingVideoId) : pendingVideoThumbFit;
}

// Shows the thumbnail URL in the preview box (blank, loading, loaded, or unavailable).
function updateVideoThumbPreview(value) {
    const img = $("vidThumbImg");
    const text = $("vidThumbText");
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

// Sets the preview's fit and highlights the matching button.
function applyVideoThumbFit(mode) {
    $("vidThumbPreview")?.setAttribute("data-fit", mode);
    document.querySelectorAll("[data-vid-fit]").forEach(button =>
        button.classList.toggle("selected", button.dataset.vidFit === mode));
}

// Fit and Fill: clicking the active one turns it off (back to crop), as in the stars pane.
function handleVideoFitClick(mode) {
    const next = getVideoThumbFitForForm() === mode ? "crop" : mode;
    if (editingVideoId !== null) setThumbFit("video", editingVideoId, next);
    else pendingVideoThumbFit = next;
    applyVideoThumbFit(next);
}

// Wires the Thumbnail field (typing and paste) and the Fit / Fill buttons. Called once at startup.
function initializeVideoThumbPreview() {
    $("newThumbnail")?.addEventListener("input", e => updateVideoThumbPreview(e.target.value));
    $("addVideoModal")?.addEventListener("click", e => {
        const button = e.target.closest("[data-vid-fit]");
        if (button) handleVideoFitClick(button.dataset.vidFit);
    });
}

// Opens the modal in "Add" mode: blank form, no delete button.
function openAddVideoModal() {
    editingVideoId = null;
    clearVideoForm();

    $("addModalTitle").textContent = "Add Video";
    $("saveVideo").textContent = "Add Video";
    $("deleteEditVideo").style.display = "none";
    pendingVideoThumbFit = "crop";
    updateVideoThumbPreview("");
    applyVideoThumbFit("crop");
    $("addVideoModal").classList.add("show");

    setTimeout(() => { $("newTitle")?.focus(); }, 50);
}

// Opens the modal in "Edit" mode: pre-fills every field from the matching video. Also handles a
// "New" folder-scan card (not yet in `videos` — see js/13-new-files.js), opening it as a prefilled Add instead.
function openEditVideoModal(id) {
    let video = videos.find(item => item.id == id);
    const isNewFile = !video;
    if (isNewFile) video = newVideoFiles.find(item => item.id == id);
    if (!video) return;

    editingVideoId = isNewFile ? null : video.id;

    $("newFemaleStars").value = video.femaleStars;
    $("newMaleStars").value = video.maleStars;
    $("newTitle").value = video.title;
    $("newStudio").value = video.studio;
    $("newDistributor").value = video.distributor;
    $("newDuration").value = video.duration;
    $("newViews").value = video.views;
    if ($("newDuration")) $("newDuration").onblur = () => { const d = normalizeDuration($("newDuration").value); if (d !== null) $("newDuration").value = d; };
    setTagEditorTags(video.tags);
    $("newDate").value = video.date;
    $("newThumbnail").value = video.thumbnail;
    $("newVideoUrl").value = video.local;
    $("newWebsite").value = video.website || "";
    $("newUrl1").value = video.url1 || "";
    $("newVideoUrl2").value = video.url2;
    $("newVideoUrl3").value = video.url3;
    $("newVideoUrl4").value = video.url4;
    $("newVideoUrl5").value = video.url5;
    $("newIafd").value = video.iafd;
    $("newData18").value = video.data18;
    $("newUrl6").value = video.url6;
    $("newUrl7").value = video.url7;

    $("addModalTitle").textContent = isNewFile ? "Add Video" : "Edit Video";
    $("saveVideo").textContent = isNewFile ? "Add Video" : "Save Changes";
    $("deleteEditVideo").style.display = isNewFile ? "none" : "block";

    // A folder-scan card has no id yet, so its Fit / Fill choice starts at crop and is saved on Add.
    if (isNewFile) pendingVideoThumbFit = "crop";
    updateVideoThumbPreview(video.thumbnail);
    applyVideoThumbFit(getVideoThumbFitForForm());

    $("addVideoModal").classList.add("show");
}

// Hides the modal and clears the "currently editing" flag.
function closeAddVideoModal() {
    $("addVideoModal")?.classList.remove("show");
    editingVideoId = null;
}

// Empties every form field (Views defaults back to 0).
function clearVideoForm() {
    VIDEO_FORM_FIELDS.forEach(id => {
        if ($(id)) $(id).value = "";
    });
    $("newViews").value = "";
    setTagEditorTags([]);
}

/* ==================== SAVE / DELETE ==================== */
// Reads the form, validates the title, then either updates the video being edited or adds a new one.
async function saveVideoFromForm() {
    const getValue = id => $(id)?.value.trim() || "";

    const title = getValue("newTitle");
    const url = normalizeVideoUrl(getValue("newVideoUrl"));

    if (!title) {
        alert("Please enter a video title.");
        $("newTitle")?.focus();
        return;
    }

    const duration = normalizeDuration(getValue("newDuration"));
    if (duration === null) {
        alert("Duration must be 00:53:17 (hours:minutes:seconds), 53:17 (minutes:seconds) or a number of minutes such as 63.");
        $("newDuration")?.focus();
        return;
    }

    const videoData = {
        femaleStars: getValue("newFemaleStars"),
        maleStars: getValue("newMaleStars"),
        title,
        studio: getValue("newStudio"),
        distributor: getValue("newDistributor"),
        duration,
        views: parseNumber($("newViews").value),
        tags: parseTags($("newTags").value),
        date: normalizeDate($("newDate").value),
        thumbnail: normalizeVideoUrl(getValue("newThumbnail")),
        local: url,
        iafd: normalizeVideoUrl(getValue("newIafd")),
        data18: normalizeVideoUrl(getValue("newData18")),
        website: normalizeVideoUrl(getValue("newWebsite")),
        url1: normalizeVideoUrl(getValue("newUrl1")),
        url2: normalizeVideoUrl(getValue("newVideoUrl2")),
        url3: normalizeVideoUrl(getValue("newVideoUrl3")),
        url4: normalizeVideoUrl(getValue("newVideoUrl4")),
        url5: normalizeVideoUrl(getValue("newVideoUrl5")),
        url6: normalizeVideoUrl(getValue("newUrl6")),
        url7: normalizeVideoUrl(getValue("newUrl7"))
    };

    /* ===== EDIT EXISTING VIDEO ==================== */
    if (editingVideoId !== null) {
        const index = videos.findIndex(video => video.id == editingVideoId);
        if (index !== -1) videos[index] = { ...videos[index], ...videoData };

        try {
            await saveVideoRecord(videos[index], "Video updated successfully.");
            closeAddVideoModal();
            await loadDatabase();
        } catch (error) {
            console.error("Video update failed:", error);
            alert(`Save failed: ${error.message}`);
        }
        return;
    }

    /* ===== ADD NEW VIDEO ==================== */
    const newVideo = { id: getNextVideoId(), ...videoData };

    try {
        await addVideoRecord(newVideo);
        videos.unshift(newVideo);
        if (pendingVideoThumbFit !== "crop") setThumbFit("video", newVideo.id, pendingVideoThumbFit);
        // If this came from the "New" folder-scan filter, drop it from that list now that it's catalogued.
        if (url) newVideoFiles = newVideoFiles.filter(file => normalizePathForComparison(file.local) !== normalizePathForComparison(url));
        closeAddVideoModal();
        await loadDatabase();
    } catch (error) {
        console.error("Video add failed:", error);
        alert(`Save failed: ${error.message}`);
    }
}

// Picks the next free integer ID (highest existing ID + 1, or 1 if the list is empty).
function getNextVideoId() {
    const ids = videos.map(video => Number(video.id)).filter(Number.isFinite);
    return ids.length ? Math.max(...ids) + 1 : 1;
}

/* ===== DELETE VIDEO ======================= */
// Confirms with the user, then removes the video from `videos` and refreshes everything.
async function deleteVideo(id) {
    const video = videos.find(item => item.id == id);
    if (!video) return;
    if (getSetting("confirmDelete") === "on" && !confirm(`Delete "${video.title}"?`)) return;

    try {
        await deleteVideoRecord(video);
        videos = videos.filter(item => item.id != id);
        closeAddVideoModal();
        await loadDatabase();
    } catch (error) {
        console.error("Video delete failed:", error);
        alert(`Delete failed: ${error.message}`);
    }
}


;

/* ---- js/11-watch-page.js ---- */
/* =====================================================
   WATCH PAGE (watch.html)
   Dedicated player + details page for local PC videos that
   can't be safely embedded as an inline preview. Reads the
   video to play from the "?src=" URL parameter.
===================================================== */

// Runs only on watch.html: reads "?src=" from the URL, finds the matching video, and renders it (or a not-found message).
function initializeWatchPage() {
    const page = $("watchPage");
    if (!page) return;

    const params = new URLSearchParams(window.location.search);
    const src = params.get("src");
    const video = videos.find(item => item.local === src);

    if (!video || !isLocalVideo(video)) {
        showWatchNotFound();
        return;
    }

    renderWatchPage(video);
}

// Fills in the player, title, meta info, and description for the video being watched.
function renderWatchPage(video) {
    const player = $("watchPlayer");

    if (player) {
        player.src = video.local;
        player.loop = getSetting("loop") === "on";                      // Settings > Playback
        player.defaultPlaybackRate = player.playbackRate = Number(getSetting("speed")) || 1;
        if (getSetting("autoplay") !== "off") player.play().catch(() => {});
    }

    if ($("watchTitle")) $("watchTitle").textContent = video.title;

    if ($("watchMeta")) {
        $("watchMeta").innerHTML = `
            ${video.duration ? `<span class="watch-meta-item">⏱️ ${escapeHTML(video.duration)}</span>` : ""}
            ${video.views ? `<span class="watch-meta-item">👁️ ${video.views.toLocaleString()} K Views</span>` : ""}
        `;
    }

    if ($("watchDescription")) {
        $("watchDescription").innerHTML = `
            ${video.femaleStars ? `
                <div class="watch-info-row">
                    <span class="watch-info-icon">♀️</span>
                    <span>${escapeHTML(video.femaleStars)}</span>
                </div>
            ` : ""}

            ${video.maleStars ? `
                <div class="watch-info-row">
                    <span class="watch-info-icon">♂️</span>
                    <span>${escapeHTML(video.maleStars)}</span>
                </div>
            ` : ""}

            ${video.studio ? `
                <div class="watch-info-row">
                    <span class="watch-info-icon">🎙️</span>
                    <span>${escapeHTML(video.studio)}</span>
                </div>
            ` : ""}

            ${video.distributor ? `
                <div class="watch-info-row">
                    <span class="watch-info-icon">🤝</span>
                    <span>${escapeHTML(video.distributor)}</span>
                </div>
            ` : ""}
        `;
    }

    if ($("watchTags")) {
        $("watchTags").innerHTML = getDisplayTags(video)
            .map(tag => `<span class="modal-tag">${escapeHTML(tag)}</span>`)
            .join("");
    }

    document.title = video.title ? `${video.title} · VideoPin` : "VideoPin";
}

// Shown when the "src" URL param doesn't match any known local video.
function showWatchNotFound() {
    const page = $("watchPage");
    if (!page) return;

    page.innerHTML = `<div class="empty-message watch-not-found">Video not found.</div>`;
}


;

/* ---- js/12-stars-companies.js ---- */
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
            if (scCommonOnly) scType = "distributor";   // Common lists the distributors (with their studios)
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

    const query = searchKey(searchText);
    const isCeleb = isCelebType(scType);
    let list, countText, emptyText;

    const sourceList = scFavoritesOnly ? getFavoriteScList() : getCurrentScList();
    list = sortScList(sourceList.filter(item =>
        (scLetter === "all" || item.name[0].toUpperCase() === scLetter) &&
        searchWordsMatch(searchKey(item.name), query)
    ));
    const [singular, plural] = isCeleb ? ["celebrity", "celebrities"] : ["company", "companies"];
    countText = `${list.length} ${list.length === 1 ? singular : plural}`;
    emptyText = `No ${plural} found.`;
    if (scCommonOnly && !scFavoritesOnly && !scDetailsMode && !isCeleb) {
        // Distributor view: each distributor on the left (its card), its studios on the right (their cards)
        const relations = new Map(distributorStudioRows().map(row => [row.key, row]));
        const studioItems = new Map(getScList("studio").map(item => [item.name.toLowerCase(), item]));
        const rows = list.map(entry => {
            const relation = relations.get(getTagKey(entry.name));
            return { entry, studios: relation ? relation.studios : new Map() };
        });
        list = rows.map(row => row.entry);
        countText = `${rows.length} ${rows.length === 1 ? "distributor" : "distributors"}`;
        emptyText = "No distributors found.";
        grid.classList.add("dsr-host");
        const studioCard = (key, name) => createScCard(studioItems.get(key) || { name, gender: "studio", count: 0, localCount: 0, thumbnail: "" }, false);
        grid.innerHTML = rows.map(row => `
            <div class="dsr-row">
                <div class="dsr-left">${createScCard(row.entry, false)}</div>
                <div class="dsr-right">
                    ${row.studios.size
                        ? [...row.studios.entries()].map(([key, name]) => studioCard(key, name)).join("")
                        : `<div class="dsr-none">No studio</div>`}
                </div>
            </div>`).join("");
        list = rows;
    } else {
        grid.classList.remove("dsr-host");
        grid.innerHTML = list.map(item => createScCard(item, isCeleb)).join("");
    }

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

/* Fit / Fill is stored as a "thumbFit" field on each record ("fit" or "fill"). No field means the default, crop.
   Videos use the videos database, stars the stars database, studios and distributors the companies database. */
function fitTarget(type, name) {
    const same = value => getTagKey(value) === getTagKey(name);
    if (type === "video") return { collection: "videos", list: "videos", match: v => String(v.id) === String(name) };
    if (type === "female" || type === "male") return { collection: "stars", list: "items", match: i => same(i.name) && i.gender === type };
    return { collection: "companies", list: "items", match: i => same(i.name) };
}

function getThumbFit(type, name) {
    const data = VideoPinData();
    const target = fitTarget(type, name);
    const row = data && (data[target.collection][target.list] || []).find(target.match);
    return (row && row.thumbFit) || "crop";
}

function setThumbFit(type, name, mode) {
    const target = fitTarget(type, name);
    VideoPinUpdate(target.collection, data => {
        const row = (data[target.list] || []).find(target.match);
        if (row) { if (mode === "crop") delete row.thumbFit; else row.thumbFit = mode; }
        return data;
    }).catch(error => showNotice(`Could not save the image setting: ${error.message}`));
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

    // Details open as a popup (not inline in the grid).
    scInlineAnchor = null;
    scEditInline = false;
    $("scDetailsModal").classList.remove("sc-edit-popup");   // the details popup keeps its own look
    $("scDetailsModal").classList.add("show");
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
    pendingScFit = "crop";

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
// Distributors with the studios they appear with in the videos (for the Common view).
function distributorStudioRows() {
    const rows = new Map();
    videos.forEach(video => {
        const distributor = cleanString(video.distributor);
        if (!distributor) return;
        const key = getTagKey(distributor);
        if (!rows.has(key)) rows.set(key, { key, name: distributor, count: 0, studios: new Map() });
        const row = rows.get(key);
        row.count++;
        const studio = cleanString(video.studio);
        if (studio) row.studios.set(getTagKey(studio), studio);
    });
    return [...rows.values()].sort((x, y) => x.name.localeCompare(y.name, undefined, { sensitivity: "base" }));
}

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
    // The preview in the popup (edit form or details) shows the same Fit / Fill at once.
    $("scDetailsModal")?.querySelectorAll(".sc-details-thumbnail, .sc-edit-thumb-preview").forEach(el => el.setAttribute("data-fit", mode));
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
            if (!name) {   // a new entry: applied when it is saved
                pendingScFit = pendingScFit === mode ? "crop" : mode;
                markScFitSelected(footer);
                return;
            }
            // The highlighted button decides the next state (the saved copy may not be updated yet).
            const shown = footer.querySelector("[data-sc-fit].selected")?.dataset.scFit || "crop";
            const next = shown === mode ? "crop" : mode;
            setThumbFit(type, name, next);
            applyScEntryFit(type, name, next);
            markScFitSelected(footer, next);
        });
    });
    markScFitSelected(footer);
}

let pendingScFit = "crop";   // the Fit / Fill choice for a new entry (before it has a name)

function markScFitSelected(root, forced) {
    const current = forced !== undefined ? forced : (currentScDetails && currentScDetails.name ? getThumbFit(currentScDetails.type, currentScDetails.name) : pendingScFit);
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
            <button id="scDetailsSaveBtn" class="sc-details-save-btn" type="button">${isNew ? "Add" : "Save Changes"}</button>
        </div>
    `);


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
        if (isNew && pendingScFit !== "crop") setThumbFit(type, finalName, pendingScFit);   // the Fit / Fill chosen for the new entry

        // Refresh the card thumbnail immediately without changing any other card behaviour.
        // For a brand-new entry this also drops its image out of the "New" scan, since it's
        // now referenced by scThumbnails.
        renderStarsCompanies();

        closeScDetailsModal();
    });
}

// Shows the thumbnail link on the open entry's cards too (the grid card and the one on the left), as you type.
function paintLiveScThumbs(url) {
    const name = currentScDetails && currentScDetails.name;
    if (!name) return;
    document.querySelectorAll(".sc-card").forEach(card => {
        if (card.dataset.scName !== name) return;
        const box = card.querySelector(".sc-thumb");
        if (!box) return;
        if (!url) {
            box.innerHTML = `<div class="thumbnail-error sc-thumbnail-error">No thumbnail</div>`;
            return;
        }
        let img = box.querySelector("img.sc-thumbnail-image");
        if (!img) {
            box.innerHTML = `<img class="sc-thumbnail-image" alt=""><div class="thumbnail-error sc-thumbnail-error" style="display:none;">Thumbnail unavailable</div>`;
            img = box.querySelector("img.sc-thumbnail-image");
        }
        const error = box.querySelector(".sc-thumbnail-error");
        img.onload = () => { img.style.display = ""; error.style.display = "none"; };
        img.onerror = () => { img.style.display = "none"; error.style.display = ""; };
        img.src = url;
    });
}

// Loads the thumbnail link into the preview box above the Thumbnail field.
function updateScThumbPreview(value) {
    const img = $("scEditThumbImg");
    const text = $("scEditThumbText");
    if (!img || !text) return;

    const url = normalizeVideoUrl(String(value || "").trim());
    paintLiveScThumbs(url);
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
    // Edit opens as a popup (not inline in the grid).
    ensureScDetailsModal();
    exitScInlineEdit();
    // Remember which entry is being edited, so its Fit / Fill buttons know what to change (new entries keep their own record).
    if (!options.isNew) currentScDetails = { type, name, details: { ...details } };
    renderScEditView(type, name, details, options);
    const modal = $("scDetailsModal");
    modal.classList.add("sc-edit-popup");
    modal.classList.add("show");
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

    modal.classList.add("sc-inline");
    const distributorRow = card.closest(".dsr-row");
    if (distributorRow && distributorRow.parentElement === grid) {
        // Distributor view: the panel opens right after the selected distributor's row
        distributorRow.insertAdjacentElement("afterend", modal);
    } else {
        let rowEnd = card;
        while (rowEnd.nextElementSibling?.classList.contains("sc-card") &&
               rowEnd.nextElementSibling.offsetTop === card.offsetTop) {
            rowEnd = rowEnd.nextElementSibling;
        }
        grid.insertBefore(modal, rowEnd.nextElementSibling);
    }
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

;

/* ---- js/12b-link-previews.js ---- */
/* =====================================================
   LINK BUTTONS (star / company details panel)
   Each button shows only the site's name, taken from the link:
   "IAFD" for iafd.com, "Data18" for data18.com (no "www", no ".com").
   Text only: the page's image is not shown on link buttons.
===================================================== */

// Sites whose name is written in a special way on the button.
const LINK_SITE_NAMES = { iafd: "IAFD" };

const LINK_PREVIEW_CACHE = new Map();   // url -> Promise of { title, image } or null

function fetchLinkPreview(url) {
    if (!LINK_PREVIEW_CACHE.has(url)) {
        const request = fetch(`/__vp/link-preview?url=${encodeURIComponent(url)}`)
            .then(response => (response.ok ? response.json() : null))
            .then(data => (data?.ok ? data : null))
            .catch(() => null);
        LINK_PREVIEW_CACHE.set(url, request);
    }
    return LINK_PREVIEW_CACHE.get(url);
}

// The site's name for the button: "iafd.com" -> "IAFD", "data18.com" -> "Data18", "www.pornhub.com" -> "Pornhub".
function linkSiteName(url) {
    let host;
    try { host = new URL(url).hostname.toLowerCase(); }
    catch { return url; }
    const parts = host.split(".").filter(part => part && part !== "www");
    const name = parts.length >= 2 ? parts[parts.length - 2] : (parts[0] || host);
    return LINK_SITE_NAMES[name] || name.charAt(0).toUpperCase() + name.slice(1);
}

// One link button. The text is filled in later by hydrateLinkPreviews.
function linkPreviewButtonHTML(url) {
    return `
        <button type="button" class="sc-detail-link" data-sc-link="${escapeHTML(url)}"
                title="${escapeHTML(url)}">
            <span class="sc-detail-link-text">${escapeHTML(linkSiteName(url))}</span>
        </button>`;
}

// Fills every link button inside `container` with the page title (and image, when the page has one).
function hydrateLinkPreviews(container) {
    if (!container) return;
    container.querySelectorAll(".sc-detail-link[data-sc-link]").forEach(button => {
        const url = button.dataset.scLink;
        fetchLinkPreview(url).then(preview => {
            if (!preview || !button.isConnected) return;

            // The button keeps the site name; the page title only goes in the tooltip.
            if (preview.title) button.title = `${preview.title}\n${url}`;

        });
    });
}

;

/* ---- js/13-new-files.js ---- */
/* =====================================================
   "NEW" SOURCE FILTER: FOLDER SCAN
   Scans the "allVideos" folder that sits next to index.html and
   builds newVideoFiles: video-like objects for every file in
   there whose relative path isn't referenced by any video's
   URL in the videos database. Powers the "New" button
   in the home page's All/Local/New source filter.

   The list comes from GET /api/video-files (js/03-local-api.js). The first time,
   the browser asks you to pick the "allVideos" folder (Chrome or Edge); the choice
   is remembered, and the browser may ask permission again in a later session.
===================================================== */

// Folder holding local video files, relative to index.html.
const VIDEO_FOLDER = "allVideos";

// Lowercases and strips a leading "./" so a folder-scan path and a stored path compare reliably
// regardless of case or exactly how the path was typed into the sheet.
function normalizePathForComparison(path) {
    return normalizeVideoUrl(path).replace(/^\.\//, "").toLowerCase();
}

/* ==================== FOLDER SCAN ==================== */
// Asks for every video file path under "allVideos" (relative to that folder, e.g. "Sub/clip.mp4").
async function fetchVideoFilePaths() {
    try {
        const response = await fetch("/api/video-files");
        if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error || `HTTP ${response.status}`);
        const data = await response.json();
        return data.paths || [];
    } catch (error) {
        console.error("Video folder scan failed:", error);
        alert(`Couldn't scan the "${VIDEO_FOLDER}" folder: ${error.message || error}`);
        return [];
    }
}

/* ==================== SHARED ==================== */
// The set of local video paths already referenced somewhere in the videos database (any of the 5 URL
// columns), normalized for comparison against the folder-scan paths.
function getReferencedLocalVideoPaths() {
    const referenced = new Set();
    videos.forEach(video => {
        ["local", "url2", "url3", "url4", "url5"].forEach(field => {
            const url = video[field];
            if (url && isLocalVideo({ local: url })) referenced.add(normalizePathForComparison(url));
        });
    });
    return referenced;
}

// Scans the "allVideos" folder and rebuilds newVideoFiles with every video file whose path
// (relative to index.html, e.g. "allVideos/clip.mp4") isn't already referenced in the videos database.
// Always returns true so the "New" tab still switches and shows a clear empty state rather
// than silently doing nothing if the scan comes back empty.
async function refreshNewVideoFiles() {
    const paths = await fetchVideoFilePaths();
    const allPaths = paths.map(path => `${VIDEO_FOLDER}/${path}`);
    const referenced = getReferencedLocalVideoPaths();

    newVideoFiles = allPaths
        .filter(path => !referenced.has(normalizePathForComparison(path)))
        .map(path => ({
            id: `new:${path}`,
            title: path.split("/").pop().replace(/\.[^.]+$/, ""),
            femaleStars: "", maleStars: "", studio: "", distributor: "",
            duration: "", views: 0, tags: [], date: "", thumbnail: "",
            local: path, website: "", url1: "", url2: "", url3: "", url4: "", url5: "",
            iafd: "", data18: "", url6: "", url7: "",
            isNewFile: true
        }));

    return true;
}

;

/* ---- js/14-extras.js ---- */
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
    // Paste icon: clears the search box, then adds the clipboard text and searches.
    $("searchPasteBtn")?.addEventListener("click", async () => {
        try {
            const text = await navigator.clipboard.readText();
            search.value = "";          // clear the search box first
            search.value = text;        // then add the pasted text
            search.setSelectionRange(text.length, text.length);
            search.dispatchEvent(new Event("input"));
        } catch {
            showNotice("Could not paste here. Press Ctrl+V in the search box.");
        }
        search.focus();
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

;

/* ---- js/15-pages.js ---- */
/* =====================================================
   DATA PAGES: Tags, Library health
   (tags.html, health.html)
   Each renderXxx() no-ops unless its container is on the
   page, and renderDataPages() is called from
   refreshCurrentView(), so every page re-renders after the
   the database loads, after an edit, and while typing in the
   header search box (searchText).
   Favorites have no page of their own: use the "★ Star" source
   filter on the home page (currentSource = "favorites").
===================================================== */

function renderDataPages() {
    renderTagsBrowsePage();
    renderHealthPage();
}

function initializeDataPages() {
    initializeTagsBrowsePage();

    // Remember which health checks are expanded so re-rendering (after an edit) doesn't collapse them.
    $("healthChecks")?.addEventListener("toggle", e => {
        const id = e.target.dataset?.check;
        if (!id) return;
        if (e.target.open) openHealthChecks.add(id); else openHealthChecks.delete(id);
    }, true);

    // Any element with data-video-id opens that video's details popup; data-edit-id opens the edit form.
    document.addEventListener("click", e => {
        const open = e.target.closest("[data-video-id]");
        if (open) {
            const video = videos.find(item => String(item.id) === open.dataset.videoId);
            if (video) openVideoLinksModal(video);
            return;
        }
        const edit = e.target.closest("[data-edit-id]");
        if (edit) openEditVideoModal(Number(edit.dataset.editId));
    });
}

const searchMatches = (...texts) => {
    const query = searchKey(searchText);
    return !query || texts.join(" ").toLowerCase().includes(query);
};

/* ==================== TAGS DATABASE (add / edit modal) ==================== */
let editingTagId = null;     // id of the tag open in the modal, or null when creating
let modalSubTags = [];       // sub-tags currently shown in the modal's chip editor

function isKnownTag(tag) {
    const key = getTagKey(tag);
    if (masterTags.has(key)) return true;
    return [...masterTagSubTags.values()].some(list => list.some(sub => getTagKey(sub) === key));
}

function getTagStats() {
    const counts = new Map();
    videos.forEach(video => new Set(video.tags.map(getTagKey)).forEach(key => {
        if (key) counts.set(key, (counts.get(key) || 0) + 1);
    }));

    const known = tagDatabase.map((tag, order) => ({
        id: tag.id, key: getTagKey(tag.name), name: tag.name, order,
        description: tag.description || "",
        subTags: (tag.subTags || []).map(name => ({ name, count: counts.get(getTagKey(name)) || 0 })),
        count: counts.get(getTagKey(tag.name)) || 0,
        inDatabase: true
    }));

    // Tags that videos use but the database doesn't know about (neither as a tag nor a sub-tag).
    const orphans = [...counts].filter(([key]) => !isKnownTag(key))
        .map(([key, count], order) => ({ id: "", key, name: getTagDisplayName(key), order, description: "", subTags: [], count, inDatabase: false }));

    return [...known, ...orphans];
}

/* ---------- tag actions (all go through /api/tags, then refresh the page + home tag bar) ---------- */
let tagsStatusTimer = null;
function showTagsStatus(message, isError = false) {
    const box = $("tagsStatus");
    if (!box) return;
    box.textContent = message;
    box.classList.toggle("error", isError);
    box.hidden = false;
    clearTimeout(tagsStatusTimer);
    tagsStatusTimer = setTimeout(() => { box.hidden = true; }, isError ? 8000 : 5000);
}

async function tagsRequest(path, method, body) {
    const response = await fetch(path, {
        method,
        headers: { "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body)
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || `Request failed (HTTP ${response.status})`);
    setTagDatabase(result.tags);
    renderTagsBrowsePage();
    return result;
}

async function deleteTag(id) {
    const tag = tagDatabase.find(item => item.id === id);
    if (!tag) return;
    const used = videos.filter(video => video.tags.some(t => getTagKey(t) === getTagKey(tag.name))).length;
    const extra = tag.subTags?.length ? ` Its ${tag.subTags.length} sub-tag${tag.subTags.length === 1 ? "" : "s"} will be removed too.` : "";
    const usage = used ? ` ${used} video${used === 1 ? " still uses" : "s still use"} it (the videos themselves are not changed).` : "";
    if (getSetting("confirmDelete") === "on" && !confirm(`Delete the tag "${tag.name}"?${extra}${usage}`)) return;
    try {
        await tagsRequest(`${TAGS_API}/${encodeURIComponent(id)}`, "DELETE");
        showTagsStatus(`Deleted "${tag.name}".`);
    } catch (error) {
        showTagsStatus(`Delete failed: ${error.message}`, true);
    }
}

/* ---------- add / edit modal ---------- */
function renderModalSubTags() {
    $("tagSubTagList").innerHTML = modalSubTags.map((name, index) =>
        `<span class="tm-chip tm-chip-edit">${escapeHTML(name)}<button type="button" data-remove-subtag="${index}" aria-label="Remove ${escapeHTML(name)}">×</button></span>`).join("");
}

function addModalSubTags(text) {
    String(text).split(/[,;\n]/).map(cleanString).filter(Boolean).forEach(name => {
        if (!modalSubTags.some(existing => getTagKey(existing) === getTagKey(name))) modalSubTags.push(name);
    });
    renderModalSubTags();
}

let modalIsMain = false;                     // the Main setting shown in the popup header
let modalOnBar = true;                       // whether this tag is shown on the home tag bar

function setModalOnBar(value) {
    modalOnBar = value;
    const button = $("tagBarBtn");
    button.textContent = "Tagsbar";
    button.classList.toggle("is-on", value);
    button.setAttribute("aria-pressed", String(value));
}

function setModalIsMain(value) {
    modalIsMain = value;
    $("tagIsMainBtn").textContent = value ? "Main: Yes" : "Main: No";
    $("tagIsMainBtn").classList.toggle("active", value);
}

function openTagModal(id = null, prefillName = "", isMainDefault = false) {
    const tag = id ? tagDatabase.find(item => item.id === id) : null;
    editingTagId = tag ? tag.id : null;
    setModalIsMain(tag ? tag.isMain === true : isMainDefault);
    setModalOnBar(tag ? !tag.hidden : false);   // existing tags keep their bar setting; a new tag starts off the bar
    $("tagDeleteBtn").hidden = !tag;
    modalSubTags = tag ? [...(tag.subTags || [])] : [];
    const currentName = tag ? tag.name : prefillName;
    const parentTag = tagDatabase.find(item => item.isMain === true && (item.subTags || []).some(sub => getTagKey(sub) === getTagKey(currentName)));
    $("tagMainInput").value = parentTag ? parentTag.name : "";
    $("tagModalTitle").textContent = tag ? "Edit tag" : "New tag";
    $("tagNameInput").value = tag ? tag.name : prefillName;
    // The name comes from the tag (home page): it is shown as text. The name input is only used for a tag with no name yet.
    const named = !!(tag || prefillName);
    $("tagNameDisplay").textContent = tag ? tag.name : prefillName;
    $("tagNameDisplay").hidden = !named;
    $("tagNameLabel").hidden = false;   // the small label always shows, on the same row as the name
    $("tagNameInput").hidden = named;
    $("tagDescInput").value = tag ? (tag.description || "") : "";
    $("tagSubInput").value = "";
    $("tagModalError").hidden = true;
    renderModalSubTags();
    $("tagModal").classList.add("show");
    $("tagNameInput").focus();
}

function closeTagModal() {
    $("tagModal").classList.remove("show");
    editingTagId = null;
}

async function saveTagModal() {
    const mainKey = getTagKey($("tagMainInput").value);
    const mainTag = mainKey ? tagDatabase.find(item => item.isMain === true && getTagKey(item.name) === mainKey) : null;
    if (mainKey && !mainTag) {
        $("tagModalError").textContent = "Choose a main tag from the list (it must be set as a main tag).";
        $("tagModalError").hidden = false;
        return;
    }
    addModalSubTags($("tagSubInput").value);   // include text typed but not yet confirmed with Enter
    $("tagSubInput").value = "";
    const body = { name: $("tagNameInput").value, description: $("tagDescInput").value, subTags: modalSubTags, isMain: modalIsMain, hidden: !modalOnBar };
    const saveButton = $("tagSaveBtn");
    saveButton.disabled = true;
    try {
        const wasEditing = editingTagId;
        await tagsRequest(wasEditing ? `${TAGS_API}/${encodeURIComponent(wasEditing)}` : TAGS_API, wasEditing ? "PUT" : "POST", body);
        // The tag goes under the chosen main tag (and is taken out of any other main tag).
        const savedName = cleanString(body.name);
        const key = getTagKey(savedName);
        await VideoPinUpdate("tags", data => {
            const list = data.tags || [];
            list.forEach(item => { if (Array.isArray(item.subTags)) item.subTags = item.subTags.filter(sub => getTagKey(sub) !== key); });
            const main = mainKey ? list.find(item => item.isMain === true && getTagKey(item.name) === mainKey) : null;
            if (main) main.subTags = [...(main.subTags || []), savedName];
            return data;
        });
        await loadDatabase();
        renderTagsBrowsePage();
        closeTagModal();
        showTagsStatus(wasEditing ? `Saved "${cleanString(body.name)}".` : `Added "${cleanString(body.name)}".`);
    } catch (error) {
        $("tagModalError").textContent = error.message;
        $("tagModalError").hidden = false;
    } finally {
        saveButton.disabled = false;
    }
}

/* ---------- tags bar order modal ---------- */
let orderDraft = [];   // [{id, name, count}] in the order being edited
let dragFrom = -1;

function openOrderModal() {
    const counts = new Map(getTagStats().map(tag => [tag.key, tag.count]));
    orderDraft = tagDatabase.map(tag => ({ id: tag.id, name: tag.name, count: counts.get(getTagKey(tag.name)) || 0, hidden: !!tag.hidden, separatorAfter: isSeparatorAfter(tag) }));
    renderOrderList();
    $("orderModal").classList.add("show");
}

function closeOrderModal() {
    $("orderModal").classList.remove("show");
}

function renderOrderList() {
    // Only the tags that are on the tags bar are listed
    $("orderList").innerHTML = orderDraft.map((tag, index) => tag.hidden ? "" : `
        <li class="tm-order-item${tag.hidden ? " is-hidden" : ""}" draggable="true" data-index="${index}">
            <span class="tm-order-grip" aria-hidden="true">⋮⋮</span>
            <span class="tm-order-pos">${index + 1}</span>
            <span class="tm-order-name">${escapeHTML(tag.name)}</span>
            <span class="tm-count" title="Videos using this tag">${tag.count}</span>
            <button type="button" class="tm-btn tm-order-move" data-move="-1" data-index="${index}" aria-label="Move up"${index === 0 ? " disabled" : ""}>↑</button>
            <button type="button" class="tm-btn tm-order-move" data-move="1" data-index="${index}" aria-label="Move down"${index === orderDraft.length - 1 ? " disabled" : ""}>↓</button>
            <button type="button" class="tm-order-sep${tag.separatorAfter ? " is-on" : ""}" data-sep="${index}" title="Separator after this tag" aria-label="Separator after this tag" aria-pressed="${tag.separatorAfter ? "true" : "false"}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 3v18"/></svg></button>
            <button type="button" class="tm-order-del" data-remove="${index}" title="Remove from the tags bar" aria-label="Remove from the tags bar"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/></svg></button>
        </li>`).join("") || '<li class="panel-empty">No tags yet.</li>';
}

function moveOrderItem(from, to) {
    if (from === to || from < 0 || to < 0 || to >= orderDraft.length) return;
    orderDraft.splice(to, 0, orderDraft.splice(from, 1)[0]);
    renderOrderList();
}

async function saveTagOrder() {
    const button = $("orderSaveBtn");
    button.disabled = true;
    try {
        await tagsRequest(`${TAGS_API}/order`, "PUT", { ids: orderDraft.map(tag => tag.id), hidden: orderDraft.filter(tag => tag.hidden).map(tag => tag.id), separators: orderDraft.filter(tag => tag.separatorAfter).map(tag => tag.id) });
        closeOrderModal();
        VideoPinWaitForSaved(VideoPinVersion()).then(saved => showTagsStatus(saved ? "Tags bar order saved." : "Not saved to the database yet. It will be saved again.", !saved));
    } catch (error) {
        showTagsStatus(`Could not save the order: ${error.message}`, true);
    } finally {
        button.disabled = false;
    }
}

function initializeOrderModal() {
    $("orderTagsBtn").addEventListener("click", openOrderModal);
    $("closeOrderModal").addEventListener("click", closeOrderModal);
    $("orderCancelBtn").addEventListener("click", closeOrderModal);
    $("orderSaveBtn").addEventListener("click", saveTagOrder);
    $("orderModal").addEventListener("mousedown", e => { if (e.target === $("orderModal")) closeOrderModal(); });
    document.addEventListener("keydown", e => { if (e.key === "Escape" && $("orderModal").classList.contains("show")) closeOrderModal(); });

    $("orderSortName").addEventListener("click", () => { orderDraft.sort((a, b) => a.name.localeCompare(b.name)); renderOrderList(); });
    $("orderSortUsed").addEventListener("click", () => { orderDraft.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)); renderOrderList(); });

    const list = $("orderList");
    list.addEventListener("click", e => {
        const sep = e.target.closest("[data-sep]");
        if (sep) { const i = Number(sep.dataset.sep); orderDraft[i].separatorAfter = !orderDraft[i].separatorAfter; renderOrderList(); return; }
        const remove = e.target.closest("[data-remove]");
        if (remove) { orderDraft[Number(remove.dataset.remove)].hidden = true; renderOrderList(); return; }
        const move = e.target.closest("[data-move]");
        if (move) { const i = Number(move.dataset.index); moveOrderItem(i, i + Number(move.dataset.move)); }
    });
    list.addEventListener("dragstart", e => {
        const item = e.target.closest(".tm-order-item");
        if (!item) return;
        dragFrom = Number(item.dataset.index);
        item.classList.add("dragging");
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", String(dragFrom));
    });
    list.addEventListener("dragover", e => {
        const item = e.target.closest(".tm-order-item");
        if (!item || dragFrom < 0) return;
        e.preventDefault();
        list.querySelectorAll(".drop-target").forEach(el => el.classList.remove("drop-target"));
        item.classList.add("drop-target");
    });
    list.addEventListener("drop", e => {
        const item = e.target.closest(".tm-order-item");
        if (!item || dragFrom < 0) return;
        e.preventDefault();
        moveOrderItem(dragFrom, Number(item.dataset.index));
    });
    list.addEventListener("dragend", () => { dragFrom = -1; renderOrderList(); });
}

// Add / edit tag modal: wired on the Tags page (tags.html).
// Every tag the app knows: the tag database plus the tags used by videos.
function allTagNames() {
    const names = new Map();
    masterTags.forEach((display, key) => names.set(key, display));
    videos.forEach(video => (video.tags || []).forEach(tag => {
        const name = getTagDisplayName(tag);
        const key = getTagKey(name);
        if (key && !names.has(key)) names.set(key, name);
    }));
    return [...names.values()].sort((x, y) => x.localeCompare(y, undefined, { sensitivity: "base" }));
}

// The suggestion list under the sub-tag input: all tags, narrowed by what is typed. Picking one adds it as a sub-tag.
function renderSubSuggestions() {
    const box = $("tagSubSuggest");
    if (!box) return;
    const query = $("tagSubInput").value.trim().toLowerCase();
    const chosen = new Set(modalSubTags.map(getTagKey));
    const matches = allTagNames()
        .filter(name => !chosen.has(getTagKey(name)) && (!query || name.toLowerCase().includes(query)))
        .slice(0, 120);
    box.innerHTML = matches.length
        ? matches.map(name => `<button type="button" class="tag-sub-suggest-item" data-sub-name="${escapeHTML(name)}">${escapeHTML(name)}</button>`).join("")
        : `<div class="tag-sub-suggest-empty">No matching tags</div>`;
    // Drawn outside the popup, directly under the sub-tag box (so the popup keeps its size).
    const anchor = $("tagSubInput").closest(".tm-subtag-box") || $("tagSubInput");
    const r = anchor.getBoundingClientRect();
    box.style.left = `${r.left}px`;
    box.style.width = `${r.width}px`;
    box.style.top = `${r.bottom + 6}px`;
    box.style.maxHeight = `${Math.max(90, Math.min(150, innerHeight - r.bottom - 16))}px`;
    box.hidden = false;
}

function hideSubSuggestions() {
    const box = $("tagSubSuggest");
    if (box) box.hidden = true;
}

function initializeTagModal() {
    $("closeTagModal").addEventListener("click", closeTagModal);
    $("tagCancelBtn").addEventListener("click", closeTagModal);
    $("tagSaveBtn").addEventListener("click", saveTagModal);
    $("tagIsMainBtn").addEventListener("click", () => setModalIsMain(!modalIsMain));
    $("tagBarBtn").addEventListener("click", () => setModalOnBar(!modalOnBar));
    $("tagDeleteBtn").addEventListener("click", () => { const id = editingTagId; closeTagModal(); if (id) deleteTag(id); });
    $("tagModal").addEventListener("mousedown", e => { if (e.target === $("tagModal")) closeTagModal(); });
    document.addEventListener("keydown", e => { if (e.key === "Escape" && $("tagModal").classList.contains("show")) closeTagModal(); });
    $("tagNameInput").addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); saveTagModal(); } });

    // Suggestion list under the sub-tag input
    const subGroup = $("tagSubInput").closest(".form-group");
    const suggest = document.createElement("div");
    suggest.id = "tagSubSuggest";
    suggest.className = "tag-sub-suggest";
    suggest.hidden = true;
    document.body.appendChild(suggest);
    suggest.addEventListener("mousedown", e => {   // mousedown keeps the input focused
        const item = e.target.closest("[data-sub-name]");
        if (!item) return;
        e.preventDefault();
        addModalSubTags(item.dataset.subName);
        renderModalSubTags();
        $("tagSubInput").value = "";
        renderSubSuggestions();
    });
    $("tagSubInput").addEventListener("focus", renderSubSuggestions);
    $("tagSubInput").addEventListener("input", renderSubSuggestions);
    $("tagSubInput").addEventListener("blur", () => setTimeout(hideSubSuggestions, 120));
    document.addEventListener("click", e => { if (!e.target.closest(".form-group") || !e.target.closest("#tagSubInput") && !e.target.closest("#tagSubSuggest")) hideSubSuggestions(); });

    const subInput = $("tagSubInput");
    subInput.addEventListener("keydown", e => {
        if (e.key === "Enter" || e.key === ",") {
            e.preventDefault();
            addModalSubTags(subInput.value);
            subInput.value = "";
        } else if (e.key === "Backspace" && !subInput.value && modalSubTags.length) {
            modalSubTags.pop();
            renderModalSubTags();
        }
    });
    subInput.addEventListener("paste", e => {
        const text = e.clipboardData?.getData("text") || "";
        if (/[,;\n]/.test(text)) { e.preventDefault(); addModalSubTags(text); }
    });
    subInput.addEventListener("blur", () => { addModalSubTags(subInput.value); subInput.value = ""; });
    $("tagSubTagList").addEventListener("click", e => {
        const remove = e.target.closest("[data-remove-subtag]");
        if (!remove) return;
        modalSubTags.splice(Number(remove.dataset.removeSubtag), 1);
        renderModalSubTags();
    });
}

/* ==================== LIBRARY HEALTH PAGE ==================== */
const openHealthChecks = new Set();
const HEALTH_LIMIT = 100;   // rows shown per check (the count above is always the full number)

// Each check returns [{ video, note? }, ...]. Add a new check by adding an entry here.
function groupDuplicates(getKey, noteFor) {
    const groups = new Map();
    videos.forEach(video => {
        const key = getKey(video);
        if (!key) return;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(video);
    });
    return [...groups.values()].filter(group => group.length > 1)
        .flatMap(group => group.map(video => ({ video, note: noteFor(group.length - 1) })));
}

const HEALTH_CHECKS = [
    { id: "thumb",    title: "Missing thumbnail",    find: () => videos.filter(v => !v.thumbnail).map(video => ({ video })) },
    { id: "url",      title: "Missing video URL",    find: () => videos.filter(v => !v.local).map(video => ({ video })) },
    { id: "duration", title: "Missing duration",     find: () => videos.filter(v => !v.duration).map(video => ({ video })) },
    { id: "date",     title: "Missing date",         find: () => videos.filter(v => !v.date).map(video => ({ video })) },
    { id: "stars",    title: "No stars listed",      find: () => videos.filter(v => !v.femaleStars && !v.maleStars).map(video => ({ video })) },
    { id: "studio",   title: "Missing studio",       find: () => videos.filter(v => !v.studio).map(video => ({ video })) },
    { id: "tags",     title: "No tags",              find: () => videos.filter(v => !v.tags.length).map(video => ({ video })) },
    { id: "unknown",  title: "Tags not in the tag database", find: () => !masterTags.size ? [] : videos
        .map(video => ({ video, unknown: video.tags.filter(t => !isKnownTag(t)) }))
        .filter(item => item.unknown.length)
        .map(item => ({ video: item.video, note: item.unknown.join(", ") })) },
    { id: "dupTitle", title: "Duplicate titles",     find: () => groupDuplicates(v => v.title.trim().toLowerCase(), n => `${n} other with the same title`) },
    { id: "dupUrl",   title: "Duplicate video URLs", find: () => groupDuplicates(v => v.local, n => `${n} other with the same URL`) }
];

function renderHealthStats() {
    const grid = $("healthStats"), tops = $("healthTops");
    if (!grid || !tops) return;
    const females = countBy(videos, v => v.femaleStars);
    const males = countBy(videos, v => v.maleStars);
    const studios = countBy(videos, v => v.studio);
    const totalSeconds = videos.reduce((sum, v) => sum + durationToSeconds(v.duration), 0);
    const totalViewsK = videos.reduce((sum, v) => sum + (Number(v.views) || 0), 0);
    const tiles = [
        ["Videos", videos.length.toLocaleString()],
        ["Local files", videos.filter(isLocalVideo).length.toLocaleString()],
        ["Favorites", videos.filter(isFavorite).length.toLocaleString()],
        ["Total length", `${Math.round(totalSeconds / 3600).toLocaleString()} h`],
        ["Female stars", females.length.toLocaleString()],
        ["Male stars", males.length.toLocaleString()],
        ["Studios", studios.length.toLocaleString()],
        ["Total views", `${totalViewsK.toLocaleString()} K`]
    ];
    grid.innerHTML = tiles.map(([label, value]) => `<div class="stats-tile"><div class="stats-value">${value}</div><div class="stats-label">${label}</div></div>`).join("");
    const topList = (title, list) => `
        <div class="stats-top">
            <div class="stats-top-title">${title}</div>
            ${list.slice(0, 5).map(item => `<div class="stats-top-row"><span>${escapeHTML(item.name)}</span><span>${item.count}</span></div>`).join("") || '<div class="stats-top-row"><span>No data yet</span></div>'}
        </div>`;
    tops.innerHTML = topList("Top studios", studios) + topList("Top female stars", females);
}

function renderHealthPage() {
    const container = $("healthChecks");
    if (!container) return;
    renderHealthStats();
    if (!videos.length) {
        container.innerHTML = '<div class="panel-empty">No videos loaded yet.</div>';
        return;
    }

    const results = HEALTH_CHECKS.map(check => ({ check, items: check.find() }));
    const flagged = new Set(results.flatMap(r => r.items.map(i => i.video.id)));
    const clean = videos.length - flagged.size;

    if ($("healthSummary")) {
        const percent = Math.round(clean / videos.length * 100);
        $("healthSummary").innerHTML = `
            <div class="stats-tile"><div class="stats-value">${percent}%</div><div class="stats-label">Fully complete</div></div>
            <div class="stats-tile"><div class="stats-value">${clean.toLocaleString()}</div><div class="stats-label">Videos with no issues</div></div>
            <div class="stats-tile"><div class="stats-value">${flagged.size.toLocaleString()}</div><div class="stats-label">Videos to review</div></div>
            <div class="stats-tile"><div class="stats-value">${results.filter(r => r.items.length).length} / ${results.length}</div><div class="stats-label">Checks with issues</div></div>`;
    }

    container.innerHTML = results.map(({ check, items }) => {
        const shown = items.filter(item => searchMatches(item.video.title, item.note || "")).slice(0, HEALTH_LIMIT);
        const rows = shown.map(({ video, note }) => `
            <button type="button" class="health-item" data-edit-id="${escapeHTML(String(video.id))}" title="Edit this video">
                <span class="health-item-title">${escapeHTML(video.title || "(untitled)")}</span>
                ${note ? `<span class="health-item-note">${escapeHTML(note)}</span>` : ""}
            </button>`).join("");
        const more = items.length > HEALTH_LIMIT ? `<div class="panel-empty">Showing the first ${HEALTH_LIMIT} of ${items.length}.</div>` : "";
        return `
            <details class="health-check" data-check="${check.id}"${openHealthChecks.has(check.id) ? " open" : ""}>
                <summary>
                    <span class="health-check-title">${check.title}</span>
                    <span class="health-badge ${items.length ? "warn" : "ok"}">${items.length ? items.length.toLocaleString() : "✓"}</span>
                </summary>
                <div class="health-items">${rows || '<div class="panel-empty">Nothing to fix here.</div>'}${more}</div>
            </details>`;
    }).join("");
}

;

/* ---- js/15b-tags-browse.js ---- */
/* =====================================================
   TAGS PAGE (tags.html)
   Lists every tag used by the videos. The list is built automatically
   from the video database (videos.json), so new tags appear as soon as
   a video uses them. The tag database (Firestore tags collection) only
   decides which tags are main tags and which are sub-tags, and whether
   a tag is "in the database".
   Bars: type (All / Main / Sub-tags) | tag buttons (same as the home tag bar) | count, "Not in database", sort.
   Clicking a tag opens the home page filtered to it (index.html?tag=key);
   a sub-tag opens its main tag with the sub-tag selected (&sub=key).
===================================================== */

let tbType = "all";       // "all" | "main" | "sub"
let tbTag = "all";        // "all", or a tag key picked on the tag bar (shows it and its sub-tags)
let tbSort = "count";     // "count" | "name-asc" | "name-desc"
let tbNotInDb = false;    // true = only tags that are not in the tag database
let tbSelected = null;    // key of the tag picked on a card (null = none)
let tbDetails = false;    // Details view: selected tag on the left, its videos on the right

// One entry per distinct tag used on at least one video.
function getTagBrowseEntries() {
    const mainKeys = new Set(tagDatabase.filter(tag => tag.isMain === true).map(tag => getTagKey(tag.name)));
    // Sub-tag key -> the main tag it belongs to (first one found).
    const parentOf = new Map();
    masterTagSubTags.forEach((subs, parentKey) => {
        subs.forEach(sub => {
            const key = getTagKey(sub);
            if (key && !parentOf.has(key)) parentOf.set(key, parentKey);
        });
    });

    const idByKey = new Map(tagDatabase.map(tag => [getTagKey(tag.name), tag.id]));
    const entries = new Map();
    videos.forEach(video => {
        const seenInVideo = new Set();
        video.tags.forEach(tag => {
            const key = getTagKey(tag);
            if (!key || seenInVideo.has(key)) return;
            seenInVideo.add(key);
            if (!entries.has(key)) {
                entries.set(key, {
                    key,
                    id: idByKey.get(key) || "",
                    name: getTagDisplayName(tag),
                    count: 0,
                    inDb: masterTags.has(key),
                    isMain: mainKeys.has(key),
                    description: masterTagDescriptions.get(key) || "",
                    isSub: parentOf.has(key),
                    parentKey: parentOf.get(key) || "",
                    subTags: masterTagSubTags.get(key) || []
                });
            }
            entries.get(key).count++;
        });
    });
    return [...entries.values()];
}

// Applies the bars (type, tag, not-in-database, search) and the sort.
function getTagBrowseList() {
    const search = searchKey(searchText);
    const byName = (a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" });

    const list = getTagBrowseEntries().filter(entry => {
        if (tbType === "main" && !entry.isMain) return false;
        if (tbType === "sub" && !entry.isSub) return false;
        if (tbTag !== "all" && entry.key !== tbTag && !(entry.isSub && entry.parentKey === tbTag)) return false;
        if (tbNotInDb && entry.inDb) return false;
        if (search && !searchWordsMatch(searchKey(entry.name), search)) return false;
        return true;
    });

    if (tbSort === "name-asc") list.sort(byName);
    else if (tbSort === "name-desc") list.sort((a, b) => byName(b, a));
    else if (tbSort === "order") {
        // Same order as the tag bar in "Tags bar order"; tags not in the tag database go last.
        const position = new Map(tagDatabase.map((tag, index) => [getTagKey(tag.name), index]));
        const place = entry => position.get(entry.key) ?? Infinity;
        list.sort((a, b) => place(a) - place(b) || b.count - a.count || byName(a, b));
    }
    else list.sort((a, b) => b.count - a.count || byName(a, b));
    return list;
}

// Where a tag opens on the home page (a sub-tag opens its main tag with the sub-tag selected).
function tagBrowseHref(entry) {
    // A tag stored in the database opens on its own; a sub-tag that is not stored opens its main tag.
    return !entry.inDb && entry.isSub && entry.parentKey
        ? `index.html?tag=${encodeURIComponent(entry.parentKey)}&sub=${encodeURIComponent(entry.key)}`
        : `index.html?tag=${encodeURIComponent(entry.key)}`;
}

function tagBrowseCardHTML(entry, splitView = false) {
    const parentName = entry.isSub && entry.parentKey ? getTagDisplayName(entry.parentKey) : "";
    const href = tagBrowseHref(entry);
    // A tag can be a main tag and a sub-tag at once, so both labels can show.
    const labels = [];
    if (entry.isMain) labels.push("MAIN TAG");
    if (entry.isSub) labels.push(`SUB-TAG${parentName ? " · " + escapeHTML(parentName) : ""}`);
    const kicker = labels.length ? labels.join(" · ") : "TAG";
    const chips = entry.subTags.length
        ? `<div class="tg-chips">${entry.subTags.map(sub => `<span class="tg-chip">${escapeHTML(getTagDisplayName(sub))}</span>`).join("")}</div>`
        : "";
    const description = entry.description ? `<div class="tg-card-desc">${escapeHTML(entry.description)}</div>` : "";
    const flag = entry.inDb ? "" : `<div class="tg-card-flag"><span>Not in tag database</span></div>`;
    // Edit / Delete work on tags in the tag database.
    // "Main tag" picks the main tag this tag belongs to (on every card). Edit / Delete work on tags in the tag database.
    // Edit opens the Edit tag popup, where the main tag and delete are set (tags in the tag database).
    // Edit (icon) is on every card: tags in the tag database edit in place; the others open the popup with their name.
    const editButton = splitView ? "" : `<button type="button" class="tg-edit-btn" data-tag-id="${escapeHTML(entry.id || "")}" data-tag-name="${escapeHTML(entry.name)}" title="Edit tag" aria-label="Edit tag"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg></button>`;
    const actions = "";   // the Edit button sits in the card's top-right corner

    return `<article class="tg-card${entry.inDb ? "" : " tg-card-missing"}" data-tag-key="${escapeHTML(entry.key)}">
        ${editButton}
        <div class="tg-card-kicker">${kicker}</div>
        <a class="tg-card-name" href="${escapeHTML(href)}" title="${escapeHTML(entry.name)}">${escapeHTML(entry.name)}</a>
        <div class="tg-card-count">${entry.count} ${entry.count === 1 ? "video" : "videos"}</div>
        ${description}
        ${chips}
        ${flag}
        ${actions ? `<div class="tg-card-foot">${actions}</div>` : ""}
    </article>`;
}

function renderTagsBrowsePage() {
    const grid = $("tbGrid");
    if (!grid) return;

    buildTbTagButtons();
    const all = getTagBrowseEntries();
    const list = getTagBrowseList();
    $("tbResultCount").textContent = `${list.length} ${list.length === 1 ? "tag" : "tags"} (${all.length} in total)`;
    $("tbEmpty").style.display = list.length ? "none" : "";
    grid.innerHTML = list.map(entry => tagBrowseCardHTML(entry)).join("");   // only the entry: map would pass the index as the split flag
    // Forget the pick only once the videos have loaded and the tag is really gone
    // (the page renders once before the database arrives, and the link's tag must survive that).
    if (videos.length && tbSelected && !all.some(entry => entry.key === tbSelected)) { tbSelected = null; tbDetails = false; }
    grid.hidden = tbDetails;
    const split = $("tbSplit");
    if (split) split.hidden = !tbDetails;
    if (tbDetails) renderTagsSplit(all);
    syncTagBrowseButtons();
}

function syncTagBrowseButtons() {
    // Only one selector is lit: while the Details view is on, it replaces the type and tag selectors.
    document.querySelectorAll("#tbTypeSwitch [data-type]").forEach(button => {
        button.classList.toggle("active", !tbDetails && button.dataset.type === tbType);
    });
    document.querySelectorAll("#tbTagSection [data-tag]").forEach(button => {
        button.classList.toggle("active", !tbDetails && button.dataset.tag === tbTag);
    });
    // Only one selector is lit: the Details selector shows while the Details view is on.
    const detailsButton = $("tbDetailsModeBtn");
    if (detailsButton) {
        detailsButton.hidden = !tbDetails;
        detailsButton.classList.toggle("active", tbDetails);
        detailsButton.setAttribute("aria-pressed", String(tbDetails));
    }
    const notInDb = $("tbNotInDbBtn");
    if (notInDb) {
        notInDb.classList.toggle("active", tbNotInDb);
        notInDb.setAttribute("aria-pressed", String(tbNotInDb));
    }
}

// Builds the tag bar exactly like the home page (js/06-tags-and-filters.js): All first,
// then every main tag from the tag database, with the same "|" dividers.
function buildTbTagButtons() {
    const container = $("tbTagSection");
    if (!container) return;
    container.innerHTML = "";

    const addButton = (key, text, description) => {
        const button = document.createElement("button");
        button.className = "tag";
        button.dataset.tag = key;
        button.textContent = text;
        if (description) button.title = description;
        container.appendChild(button);
    };
    const addDivider = () => {
        const divider = document.createElement("span");
        divider.className = "tag-separator";
        divider.textContent = "|";
        container.appendChild(divider);
    };

    addButton("all", "All");
    let previousKey = "all";
    masterTags.forEach((displayName, key) => {
        if (hiddenFromBar.has(key)) return;   // removed from the bar in "Tags bar order"
        if (["all", "rel", "in"].includes(previousKey.toLowerCase())) addDivider();
        addButton(key, displayName, masterTagDescriptions.get(key) || "");
        previousKey = key;
    });
}

// Details view: the selected tag's card and links on the left, every video that uses it on the right.
function renderTagsSplit(all) {
    const timer = performance.now();   // temporary: timing shown in the console (F12)
    const left = $("tbSplitLeft");
    const right = $("tbSplitVideos");
    if (!left || !right) return;

    const entry = all.find(item => item.key === tbSelected);
    if (!entry) {
        left.innerHTML = `<div class="sc-split-empty">Select a tag to see its details.</div>`;
        right.innerHTML = "";
        return;
    }

    const splitEdit = entry.id
        ? `<button type="button" class="sc-split-edit-btn" data-tag-split-edit="${escapeHTML(entry.id)}" aria-label="Edit">✎ Edit</button>`
        : "";
    left.innerHTML = `
        <div class="tb-split-card">${tagBrowseCardHTML(entry, true)}${splitEdit}</div>
        <div class="sc-split-links"><a class="sc-detail-link" href="${escapeHTML(tagBrowseHref(entry))}">Show on home page</a></div>`;

    const videoList = sortVideos(videos.filter(video => video.tags.some(tag => getTagKey(tag) === entry.key)));
    if (!videoList.length) {
        right.innerHTML = `<div class="empty-message">No videos for ${escapeHTML(entry.name)}.</div>`;
        return;
    }
    const columnCount = Math.max(1, Math.min(5, Math.floor(right.parentElement.clientWidth / 210)));
    fillVideoGrid(right, videoList, columnCount);
    // The panel may only become visible after this render; place the cards once it is shown.
    requestAnimationFrame(() => { layoutGridCards(right); console.log(`[Tags details] ${videoList.length} videos placed after ${(performance.now() - timer).toFixed(0)} ms`); });
    console.log(`[Tags details] ${videoList.length} video cards built in ${(performance.now() - timer).toFixed(0)} ms`);
}

function initializeTagsBrowsePage() {
    if (!$("tbGrid")) return;

    // Opened from a tag link on the home page (tags.html?tag=key): show that tag in the Details view.
    const openedTag = new URLSearchParams(location.search).get("tag");
    if (openedTag) { tbSelected = getTagKey(openedTag); tbDetails = true; }

    document.querySelectorAll("#tbTypeSwitch [data-type]").forEach(button => {
        button.addEventListener("click", () => { tbType = button.dataset.type; tbDetails = false; renderTagsBrowsePage(); });
    });
    $("tbTagSection").addEventListener("click", e => {
        const button = e.target.closest("[data-tag]");
        if (!button) return;
        tbTag = button.dataset.tag;
        tbDetails = false;
        renderTagsBrowsePage();
    });
    $("tbSplitLeft").addEventListener("click", e => {
        const edit = e.target.closest("[data-tag-split-edit]");
        if (edit) openTagModal(edit.dataset.tagSplitEdit);
    });
    $("tbDetailsModeBtn").addEventListener("click", () => {
        tbDetails = false;     // clicking the selected Details selector deselects it
        tbSelected = null;
        renderTagsBrowsePage();
    });
    $("tbNotInDbBtn").addEventListener("click", () => { tbNotInDb = !tbNotInDb; renderTagsBrowsePage(); });
    $("tbSortSelect").addEventListener("change", e => { tbSort = e.target.value; renderTagsBrowsePage(); });
    initializeOrderModal();   // "Tags bar order" button and modal (js/15-pages.js)
    initializeTagModal();     // add / edit tag modal (js/15-pages.js)

    // Card buttons (Edit / Delete / +) first; otherwise a click on a card picks that tag for the Details view.
    $("tbGridContainer").addEventListener("click", e => {
        const edit = e.target.closest(".tg-edit-btn");
        const del = e.target.closest("[data-tag-delete]");
        if (edit) return openTagModal(edit.dataset.tagId || null, edit.dataset.tagName);
        if (del) return deleteTag(del.dataset.tagDelete);

        const card = e.target.closest("[data-tag-key]");
        if (!card) return;
        if (e.target.closest("#tbSplit")) return;   // the Details view's own card: leave it alone
        if (e.target.closest(".tg-card-name")) e.preventDefault();   // the name picks the tag instead of opening home
        // Picking a card opens its Details view; picking the same card again closes it.
        const key = card.dataset.tagKey;
        tbDetails = !(tbDetails && tbSelected === key);
        tbSelected = key;
        renderTagsBrowsePage();
    });
}

;

/* ---- js/16-settings-page.js ---- */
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

    // Account tab: how many records each database holds.
    if (typeof loadDatabase === "function") loadDatabase().then(renderAccountRecords).catch(() => {});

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
            card.hidden = query ? !show : card.dataset.tab !== activeSettingsTab;
            if (show) anyVisible = true;
        });

        $("settingsNoResults").style.display = anyVisible ? "none" : "";
    });
}

/* ==================== TABS (left) ==================== */
// Shows one tab's sections on the right. A search box entry takes precedence while it has text.
let activeSettingsTab = "appearance";
function showSettingsTab(tab) {
    activeSettingsTab = tab;
    document.querySelectorAll(".sp-nav-link").forEach(link => link.classList.toggle("active", link.dataset.tab === tab));
    if ($("settingsFilter")?.value.trim()) return;
    document.querySelectorAll("#settingsPage .sp-card").forEach(card => { card.hidden = card.dataset.tab !== tab; });
}

function initializeSettingsNav() {
    const links = [...document.querySelectorAll(".sp-nav-link")];
    if (!links.length) return;
    links.forEach(link => link.addEventListener("click", () => {
        const filter = $("settingsFilter");
        if (filter && filter.value) { filter.value = ""; filter.dispatchEvent(new Event("input")); }
        showSettingsTab(link.dataset.tab);
    }));
    const start = location.hash.slice(1);
    showSettingsTab(links.some(link => link.dataset.tab === start) ? start : links[0].dataset.tab);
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
   the others only touch their own database (and also accept a plain database JSON file).
   Merge vs Replace comes from the mode drop-down above the rows. */
function renderAccountRecords() {
    const el = $("accRecords");
    if (!el) return;
    el.textContent = ["videos", "stars", "companies", "tags"]
        .map(key => `${settingsDbCount(key) ?? 0} ${DB_LABELS[key].split(" (")[0].toLowerCase()}`)
        .join(" · ");
}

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

// Runs a Clear or Replace and shows its progress (records written / deleted) while it runs.
async function followProgress(run) {
    const row = $("settingsDbProgressRow"), bar = $("settingsDbProgress");
    const timer = setInterval(async () => {
        try {
            const { task } = await (await fetch("/api/progress")).json();
            if (!task.active) return;
            row.hidden = false;
            bar.max = Math.max(task.total, 1);
            bar.value = task.done;
            showSettingsDbStatus(`${task.label}: ${task.done} of ${task.total} records`);
        } catch { /* keep trying */ }
    }, 200);
    try { return await run(); }
    finally { clearInterval(timer); row.hidden = true; }
}

function showSettingsDbStatus(message, isError = false) {
    const row = $("settingsDbStatusRow"), box = $("settingsDbStatus");
    if (!row || !box) return;
    box.textContent = message;
    box.style.color = isError ? "var(--danger-text)" : "";
    row.hidden = false;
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
                const response = await followProgress(() => fetch("/api/clear-db", { method: "POST", body: JSON.stringify({ only: key }) }));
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
            const summary = await followProgress(() => importDatabaseFile(file, { only: importTarget, mode }));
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

;

/* ---- js/18-sticky-offsets.js ---- */
/* Keeps sticky offsets in step with the real heights of the fixed header and of the
   sticky filter bar + toolbar group, so the table header and the first row of cards
   are never covered by the bars. Sets three CSS variables on <html>:
     --header-real  height of the fixed header
     --bars-top     where the sticky bar group sticks (= header height)
     --bars-bottom  where things stuck below the bar group should stick */
(function () {
    const root = document.documentElement;
    let barsEl = null;
    let observer = null;

    function measure() {
        const header = document.querySelector(".header");
        const headerH = header ? Math.ceil(header.getBoundingClientRect().height) : 47;
        barsEl = document.querySelector(".sticky-bars");
        const barsH = barsEl ? Math.ceil(barsEl.getBoundingClientRect().height) : 0;
        root.style.setProperty("--header-real", headerH + "px");
        root.style.setProperty("--bars-top", headerH + "px");
        root.style.setProperty("--bars-bottom", (headerH + barsH) + "px");
    }

    function watchBars() {
        if (!window.ResizeObserver) return;
        if (observer) observer.disconnect();
        observer = new ResizeObserver(measure);
        const header = document.querySelector(".header");
        if (header) observer.observe(header);
        const bars = document.querySelector(".sticky-bars");
        if (bars) observer.observe(bars);
    }

    function refresh() {
        measure();
        watchBars();
    }

    window.addEventListener("resize", measure);
    window.addEventListener("load", refresh);
    document.addEventListener("DOMContentLoaded", refresh);
    // Bars and tables are injected by scripts after load, so re-measure when the DOM changes.
    const mo = new MutationObserver(() => { measure(); watchBars(); });
    mo.observe(document.body || document.documentElement, { childList: true, subtree: false });
    measure();
})();

;

/* ---- js/18b-sign-in-button.js ---- */
/* Sign-in gate. The owner flag saved on sign-in lets pages decide at once, without waiting for Firebase.
   Firebase then confirms the session: anyone who is not the owner goes to the sign-in page. */
(function () {
    const OWNER_EMAIL = "bigdaddy697199@gmail.com";
    const FLAG = "vp-owner";
    const goLogin = () => {
        const here = (location.pathname.split("/").pop() || "index.html");
        location.replace("login.html?next=" + encodeURIComponent(here));
    };
    if (localStorage.getItem(FLAG) !== "1") { goLogin(); return; }
    VideoPinAuth.onChange(user => {
        if (user && user.email === OWNER_EMAIL) localStorage.setItem(FLAG, "1");
        else { localStorage.removeItem(FLAG); goLogin(); }
    });
})();

;

/* ---- js/18c-clear-empty.js ---- */
/* Clear-empty button on the home toolbar: rewrites every database without its empty fields (owner only). */
(function () {
    function mount() {
        const button = document.getElementById("clearEmptyBtn");
        if (!button) return;
        button.onclick = async () => {
            if (!VideoPinAuth.user()) { alert("Sign in to edit first (bottom right)."); return; }
            if (!confirm("Remove empty fields from every record in the database?")) return;
            try {
                const response = await fetch("/api/clear-empty", { method: "POST" });
                const payload = await response.json().catch(() => ({}));
                if (!response.ok) throw new Error(payload.error || "HTTP " + response.status);
                location.reload();
            } catch (error) {
                alert("Could not clear empty fields: " + error.message);
            }
        };
    }
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mount);
    else mount();
})();

;

/* ---- js/18d-settings-account.js ---- */
/* Account card at the top of the Settings page: who is signed in, with Sign in / Sign out. */
(function () {
    function mount() {
        const card = document.getElementById("sp-account");
        if (!card || !window.VideoPinAuth) return;
        const name = card.querySelector("#spAccountName");
        const button = card.querySelector("#spAccountBtn");
        if (localStorage.getItem("vp-owner") === "1") {
            name.textContent = "Signed in: bigdaddy697199@gmail.com";
            button.textContent = "Sign out";
            $("accEmail").textContent = "bigdaddy697199@gmail.com";
            $("accRole").textContent = "Owner (can add and edit)";
        }
        VideoPinAuth.onChange(user => {
            name.textContent = user ? "Signed in: " + (user.email || "") : "Not signed in";
            $("accEmail").textContent = user ? (user.email || "") : "Not signed in";
            $("accRole").textContent = !user ? "—" : user.email === "bigdaddy697199@gmail.com" ? "Owner (can add and edit)" : "Visitor (read only)";
            button.textContent = user ? "Sign out" : "Sign in";
            button.onclick = () => {
                if (user) VideoPinAuth.signOut();
                else location.href = "login.html?next=settings.html";
            };
        });
    }
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mount);
    else mount();
})();

;

/* ---- js/18e-live-refresh.js ---- */
/* When the background refresh finds newer data than the saved copy, redraw the page with it. */
window.addEventListener("vp-data-updated", () => {
    if (typeof loadDatabase === "function") loadDatabase();
});

;

/* ---- js/17-main.js ---- */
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
    document.querySelectorAll(".nav-link, .sidebar-link[data-page], .bottom-tab[data-page]").forEach(link => {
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
/* ==================== SETTINGS MENU (gear icon) ==================== */
// The gear opens a small menu: account, Settings, light / dark mode and shortcuts.
function initializeSettingsMenu() {
    const button = $("settingsMenuBtn"), menu = $("settingsMenu");
    if (!button || !menu) return;
    const setOpen = open => { menu.hidden = !open; button.setAttribute("aria-expanded", String(open)); };
    const updateTheme = () => { $("menuThemeLabel").textContent = document.documentElement.dataset.theme === "dark" ? "Light mode" : "Dark mode"; };

    button.addEventListener("click", e => { e.stopPropagation(); setOpen(menu.hidden); updateTheme(); });
    document.addEventListener("click", e => { if (!menu.contains(e.target) && e.target !== button) setOpen(false); });
    document.addEventListener("keydown", e => { if (e.key === "Escape") setOpen(false); });

    $("themeToggleBtn").addEventListener("click", () => { setOpen(false); setTimeout(updateTheme); });
    $("menuShortcutsBtn").addEventListener("click", () => { setOpen(false); setExtraModalOpen("shortcutsModal", true); });

    const authBtn = $("menuAuthBtn"), status = $("menuAccountStatus");
    // Show the last known sign-in straight away (saved when the owner signed in); Firebase confirms it a moment later.
    if (localStorage.getItem("vp-owner") === "1") {
        status.textContent = "Signed in: bigdaddy697199@gmail.com";
        authBtn.textContent = "Sign out";
    }
    if (window.VideoPinAuth) VideoPinAuth.onChange(user => {
        status.textContent = user ? "Signed in: " + (user.email || "") : "Not signed in";
        authBtn.textContent = user ? "Sign out" : "Sign in";
    });
    authBtn.addEventListener("click", () => {
        setOpen(false);
        if (VideoPinAuth.user() || localStorage.getItem("vp-owner") === "1") VideoPinAuth.signOut();
        else location.href = "login.html?next=" + encodeURIComponent(location.pathname.split("/").pop() || "index.html");
    });
}

// The tags you marked as main tags. Set once for the owner: tags in the tag database with these names get Main on.
const LISTED_MAIN_TAGS = ["MS", "DD", "BS", "FSO", "WH", "Rel", "CP", "GB", "DP", "SL", "BF", "Black", "Force", "Toys", "D&N", "SD", "Cosplay", "IN", "MSD", "MSF", "MS-in-law", "MSW"];

// One time: move tags that are stored under their ID to their name (the old ID documents are removed).
async function moveTagsToNameKeys() {
    if (localStorage.getItem("vp-tags-by-name") === "1") return;
    await loadDatabase();
    await VideoPinRewriteTags();
    localStorage.setItem("vp-tags-by-name", "1");
}

// One time: remove zero views from the database (they are not kept any more).
async function removeZeroViews() {
    if (localStorage.getItem("vp-zero-views-removed") === "1") return;
    await loadDatabase();
    await VideoPinRewriteVideos();
    localStorage.setItem("vp-zero-views-removed", "1");
}

// One time: remove local paths from the database (URL 8 keeps only web addresses).
async function clearLocalPaths() {
    if (localStorage.getItem("vp-local-cleared") === "1") return;
    await loadDatabase();
    const isWeb = value => /^https?:\/\//i.test(String(value || ""));
    const hasLocal = ((VideoPinData() || {}).videos || {}).videos || [];
    const needsClear = hasLocal.some(video => video.local && !isWeb(video.local));
    if (needsClear) {
        await VideoPinUpdate("videos", data => {
            (data.videos || []).forEach(video => { if (video.local && !isWeb(video.local)) video.local = ""; });
            return data;
        });
        await loadDatabase();
    }
    localStorage.setItem("vp-local-cleared", "1");
}

async function markListedMainTags() {
    await loadDatabase();
    const wanted = new Set(LISTED_MAIN_TAGS.map(getTagKey));
    const needed = tagDatabase.filter(tag => wanted.has(getTagKey(tag.name)) && tag.isMain !== true);
    if (!needed.length) return;
    await VideoPinUpdate("tags", data => {
        (data.tags || []).forEach(tag => { if (wanted.has(getTagKey(tag.name))) tag.isMain = true; });
        return data;
    });
    await loadDatabase();
}

// Add / Edit video: suggestions while typing in a field (Tags, Studio, Distributor).
// Tags are comma-separated (the list follows the text after the last comma); Studio and Distributor are single values.
// The Tags box: chips (drag to reorder, × to remove) and a typing field. The list is kept in tagEditorTags;
// the hidden "newTags" field holds it as a comma list, which is what is saved.
let tagEditorTags = [];
let dragTagIndex = -1;
function setTagEditorTags(list) {
    tagEditorTags = [...new Set((list || []).map(tag => String(tag).trim()).filter(Boolean))];
    renderTagChips();
}
function renderTagChips() {
    const hidden = $("newTags"), box = $("newTagsChips");
    if (!hidden || !box) return;
    hidden.value = tagEditorTags.join(", ");
    box.innerHTML = tagEditorTags.map((tag, index) => `
        <span class="tag-chip" draggable="true" data-chip-index="${index}">
            <span class="tag-chip-name">${escapeHTML(tag)}</span>
            <button type="button" class="tag-chip-x" data-chip="${index}" aria-label="Remove ${escapeHTML(tag)}" title="Remove"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
        </span>`).join("");
}
function addTagChip(text) {
    const tag = String(text).trim();
    if (!tag || tagEditorTags.some(existing => getTagKey(existing) === getTagKey(tag))) return;
    tagEditorTags.push(tag);
    renderTagChips();
}
// Turns the typed text into chip(s): everything typed before a comma, or all of it on Enter / leaving the field.
function commitTagText() {
    const input = $("newTagsText");
    if (!input || !input.value.trim()) return;
    input.value.split(",").map(part => part.trim()).filter(Boolean).forEach(addTagChip);
    input.value = "";
}
function initializeTagEditor() {
    const input = $("newTagsText"), box = $("newTagsChips");
    if (!input || !box) return;
    input.addEventListener("input", () => {
        if (!input.value.includes(",")) return;
        const parts = input.value.split(",");
        const rest = parts.pop();
        parts.map(part => part.trim()).filter(Boolean).forEach(addTagChip);
        input.value = rest.trimStart();
    });
    input.addEventListener("keydown", e => {
        if (e.key === "Enter") { e.preventDefault(); commitTagText(); }
        if (e.key === "Backspace" && !input.value && tagEditorTags.length) { tagEditorTags.pop(); renderTagChips(); }
    });
    input.addEventListener("blur", commitTagText);
    // A suggestion picked from the list becomes a chip.
    document.addEventListener("mousedown", e => {
        if (e.target.closest && e.target.closest(".tag-sub-suggest [data-pick-name]")) setTimeout(commitTagText, 0);
    });
    $("newTagsEditor")?.addEventListener("click", e => { if (!e.target.closest("button")) input.focus(); });
    box.addEventListener("click", e => {
        const remove = e.target.closest("[data-chip]");
        if (!remove) return;
        tagEditorTags.splice(Number(remove.dataset.chip), 1);
        renderTagChips();
    });
    box.addEventListener("dragstart", e => {
        const chip = e.target.closest("[data-chip-index]");
        if (!chip) return;
        dragTagIndex = Number(chip.dataset.chipIndex);
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", String(dragTagIndex));
        chip.classList.add("dragging");
    });
    box.addEventListener("dragover", e => {
        if (dragTagIndex < 0 || !e.target.closest("[data-chip-index]")) return;
        e.preventDefault();
    });
    box.addEventListener("drop", e => {
        const chip = e.target.closest("[data-chip-index]");
        if (dragTagIndex < 0 || !chip) return;
        e.preventDefault();
        const to = Number(chip.dataset.chipIndex);
        const [moved] = tagEditorTags.splice(dragTagIndex, 1);
        tagEditorTags.splice(to, 0, moved);
        dragTagIndex = -1;
        renderTagChips();
    });
    box.addEventListener("dragend", () => { dragTagIndex = -1; renderTagChips(); });
}

function attachFieldSuggest(inputId, candidates, commaSeparated) {
    const input = $(inputId);
    if (!input) return;
    const box = document.createElement("div");
    box.id = `${inputId}Suggest`;
    box.className = "tag-sub-suggest";
    box.hidden = true;
    document.body.appendChild(box);

    const render = () => {
        const parts = commaSeparated ? input.value.split(",") : [input.value];
        const query = parts[parts.length - 1].trim().toLowerCase();
        const used = new Set(parts.slice(0, -1).map(getTagKey).filter(Boolean));
        // Matching ignores spaces and punctuation, so "DadCrush" finds "Dad Crush" (and "dad crush" finds "DadCrush").
        const squash = text => String(text).toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
        const squashed = squash(query);
        const matches = candidates()
            .filter(name => !used.has(getTagKey(name)) && (!query || name.toLowerCase().includes(query) || (squashed && squash(name).includes(squashed))))
            .slice(0, 120);
        box.innerHTML = matches.length
            ? matches.map(name => `<button type="button" class="tag-sub-suggest-item" data-pick-name="${escapeHTML(name)}">${escapeHTML(name)}</button>`).join("")
            : `<div class="tag-sub-suggest-empty">No matching names</div>`;
        const r = input.getBoundingClientRect();
        box.style.left = `${r.left}px`;
        box.style.width = `${r.width}px`;
        box.style.top = `${r.bottom + 6}px`;
        box.style.maxHeight = `${Math.max(90, Math.min(150, innerHeight - r.bottom - 16))}px`;
        box.hidden = false;
    };

    box.addEventListener("mousedown", e => {   // mousedown keeps the input focused
        const item = e.target.closest("[data-pick-name]");
        if (!item) return;
        e.preventDefault();
        if (commaSeparated) {
            const parts = input.value.split(",");
            parts[parts.length - 1] = item.dataset.pickName;
            input.value = parts.map(part => part.trim()).filter(Boolean).join(", ") + ", ";
        } else {
            input.value = item.dataset.pickName;
            box.hidden = true;
        }
        input.focus();
        if (commaSeparated) render();
    });
    input.addEventListener("focus", render);
    input.addEventListener("input", render);
    input.addEventListener("blur", () => setTimeout(() => { box.hidden = true; }, 120));
    input.addEventListener("keydown", e => { if (e.key === "Escape") box.hidden = true; });
    document.addEventListener("click", e => {
        if (!e.target.closest(`#${inputId}`) && !e.target.closest(`#${box.id}`)) box.hidden = true;
    });
}

// Company names from the Stars & Companies databases (studios or distributors).
const companyNames = type => [...(scDetails[type] ? scDetails[type].values() : [])].map(entry => entry.name || "").filter(Boolean);

// Distributor suggestions: if the Studio is linked to a distributor (in the videos) and that distributor is in the
// Companies list, suggest that distributor only; otherwise suggest all distributors.
function distributorSuggestions() {
    const all = companyNames("distributor");
    const studio = getTagKey($("newStudio") ? $("newStudio").value : "");
    if (!studio) return all;
    const linked = new Set(distributorStudioRows().filter(row => row.studios.has(studio)).map(row => getTagKey(row.name)));
    const present = all.filter(name => linked.has(getTagKey(name)));
    return present.length ? present : all;
}

function initializeVideoFieldSuggest() {
    attachFieldSuggest("tagMainInput", () => tagDatabase.filter(tag => tag.isMain === true).map(tag => tag.name), false);
    attachFieldSuggest("newTagsText", allTagNames, false);
    initializeTagEditor();
    attachFieldSuggest("newStudio", () => companyNames("studio"), false);
    attachFieldSuggest("newDistributor", distributorSuggestions, false);
}

function initializeSharedEvents() {
    // When Firebase confirms (or refuses) a save, the list shows the current state (warning icons).
    window.addEventListener("vp-saved", () => { if (typeof refreshCurrentView === "function") refreshCurrentView(); });
    window.addEventListener("vp-save-failed", () => { if (typeof refreshCurrentView === "function") refreshCurrentView(); });
    // On the home page, clicking a star, studio, distributor or tag name in the list fills the search box
    // with that name, so the results show here instead of opening another page.
    document.addEventListener("click", e => {
        const link = e.target.closest(".list-link");
        if (!link || !$("globalSearch") || document.body.dataset.page !== "home") return;
        e.preventDefault();
        const label = link.textContent.trim();
        $("globalSearch").value = label;
        $("globalSearch").dispatchEvent(new Event("input"));   // also shows the clear button
        refreshCurrentView();
    });
    initializeVideoFieldSuggest();
    initializeSettingsMenu();
    if (window.VideoPinAuth) VideoPinAuth.onChange(user => {
        if (user && user.email === "bigdaddy697199@gmail.com") {
            moveTagsToNameKeys().then(markListedMainTags).then(clearLocalPaths).then(removeZeroViews).catch(error => console.error("Tags:", error));
        }
    });
    document.addEventListener("click", e => {
        if (!e.target.closest("#homeTagMenu") && !e.target.closest("#homeTagMoreBtn")) setHomeTagMenuOpen(false);
    });
    document.addEventListener("keydown", e => { if (e.key === "Escape") setHomeTagMenuOpen(false); });
    $("bottomAddBtn")?.addEventListener("click", () => $("sidebarAddBtn")?.click());
    $("bottomMoreBtn")?.addEventListener("click", () => $("settingsMenuBtn")?.click());
    initializeDataPages();
    $("closeAddModal")?.addEventListener("click", closeAddVideoModal);
    $("cancelAddVideo")?.addEventListener("click", closeAddVideoModal);
    $("saveVideo")?.addEventListener("click", saveVideoFromForm);
    // Enter in a field of the Add / Edit video popup saves it (same as the Save button).
    $("addVideoModal")?.addEventListener("keydown", e => {
        if (e.key !== "Enter" || e.isComposing || e.shiftKey) return;
        if (!$("addVideoModal").classList.contains("show")) return;
        if (e.target.tagName !== "INPUT" || e.target.type === "button" || e.target.type === "checkbox" || e.target.id === "newTagsText") return;
        e.preventDefault();
        saveVideoFromForm();
    });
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

