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

