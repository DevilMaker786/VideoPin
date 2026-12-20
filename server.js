/* VideoPin local server - no packages to install, only Node.js.
   Serves the app and saves your databases straight into the allData/ folder,
   so the browser never asks for folder permissions.
   Start it with start.bat (or: node server.js) and open http://localhost:3000 */
const http = require("http");
const fs = require("fs");
const path = require("path");
const { exec } = require("child_process");

const ROOT = __dirname;                       // the folder that holds server.js and index.html
const DATA = path.join(ROOT, "allData");     // where every database (.json) file is kept
const PORT = Number(process.env.PORT) || 3000;
const VIDEO_EXT = /\.(mp4|mkv|avi|mov|wmv|webm|m4v|flv|mpg|mpeg|ogv)$/i;
const MIME = {
    ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
    ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif", ".bmp": "image/bmp", ".ico": "image/x-icon",
    ".mp4": "video/mp4", ".m4v": "video/mp4", ".webm": "video/webm", ".ogv": "video/ogg", ".mov": "video/quicktime",
    ".mkv": "video/x-matroska", ".avi": "video/x-msvideo", ".txt": "text/plain; charset=utf-8"
};

// Older versions used data/ and videos/: rename them to the new names once.
// (Existing folders are left alone if the new names already contain files.)
for (const [oldName, newName] of [["data", "allData"], ["videos", "allVideos"]]) {
    const from = path.join(ROOT, oldName), to = path.join(ROOT, newName);
    try {
        if (!fs.existsSync(from)) continue;
        if (fs.existsSync(to)) { if (fs.readdirSync(to).length) continue; fs.rmdirSync(to); }   // an empty new folder is replaced
        fs.renameSync(from, to);
        console.log(`Renamed folder ${oldName}/ to ${newName}/`);
    } catch (e) { console.error(`Could not rename ${oldName}/ to ${newName}/ (${e.message}). Close anything using it and restart.`); }
}
for (const dir of [DATA, path.join(ROOT, "allVideos")]) fs.mkdirSync(dir, { recursive: true });

// Database files and the empty content used when one is missing.
// A file that already exists (your own data) is never overwritten.
const DB_DEFAULTS = {
    "videos.json": { nextId: 1, videos: [] },
    "stars.json": { items: [] },            // female and male stars together (each entry has "gender")
    "companies.json": { items: [] },        // studios and distributors together (each entry has "roles")
    "tags.json": { tags: [] }
};

// Older versions kept female and male stars in two files. If stars.json does not exist yet,
// they are combined into it (each entry tagged with its gender). The old files are moved to
// allData/backups/ afterwards, so nothing is lost.
function migrateStarFiles() {
    const starsFile = path.join(DATA, "stars.json");
    if (fs.existsSync(starsFile)) return;

    const old = [["female-stars.json", "female"], ["male-stars.json", "male"]]
        .filter(([name]) => fs.existsSync(path.join(DATA, name)));
    if (!old.length) return;

    const items = [];
    for (const [name, gender] of old) {
        let list = [];
        try {
            const parsed = JSON.parse(fs.readFileSync(path.join(DATA, name), "utf8"));
            list = Array.isArray(parsed.items) ? parsed.items : [];
        } catch (e) {
            console.error(`Could not read allData/${name} (${e.message}). It was left as it is.`);
            return;
        }
        list.forEach(item => items.push({ ...renameLegacyLinkKeys(item), gender }));
    }

    fs.writeFileSync(starsFile, JSON.stringify({ items }, null, 2));
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const backup = path.join(DATA, "backups", `before-stars-merge-${stamp}`);
    fs.mkdirSync(backup, { recursive: true });
    for (const [name] of old) fs.renameSync(path.join(DATA, name), path.join(backup, name));
    console.log(`Combined female and male stars into allData/stars.json (${items.length} entries). Old files moved to ${path.relative(ROOT, backup)}.`);
}

// Older versions kept studios and distributors in two files. If companies.json does not exist yet,
// they are combined into it. A name that is both a studio and a distributor becomes one entry with
// both roles; its IAFD and DATA 18 links are kept separately for each role (IAFD-Studios, IAFD-Distributors,
// DATA 18-Studios, DATA 18-Distributors). The old files are moved to allData/backups/.
function migrateCompanyFiles() {
    const companiesFile = path.join(DATA, "companies.json");
    if (fs.existsSync(companiesFile)) return;

    const SHARED = ["Thumbnails", "Website", "URL 1", "URL 2", "URL 3", "URL 4", "URL 5", "URL 6", "URL 7", "URL 8", "URL 9", "URL 10"];
    const LINK = { studio: { IAFD: "IAFD-Studios", "DATA 18": "DATA 18-Studios" },
                   distributor: { IAFD: "IAFD-Distributors", "DATA 18": "DATA 18-Distributors" } };
    const old = [["studios.json", "studio"], ["distributors.json", "distributor"]]
        .filter(([name]) => fs.existsSync(path.join(DATA, name)));
    if (!old.length) return;

    const byName = new Map();
    for (const [name, role] of old) {
        let list = [];
        try {
            const parsed = JSON.parse(fs.readFileSync(path.join(DATA, name), "utf8"));
            list = Array.isArray(parsed.items) ? parsed.items : [];
        } catch (e) {
            console.error(`Could not read allData/${name} (${e.message}). It was left as it is.`);
            return;
        }
        list.forEach(renameLegacyLinkKeys);
        for (const item of list) {
            const k = String(item.name || "").trim().toLowerCase();
            if (!k) continue;
            if (!byName.has(k)) {
                const rec = { name: String(item.name).trim(), roles: [] };
                COMPANY_LINK_ORDER.forEach(c => { rec[c] = ""; });
                byName.set(k, rec);
            }
            const rec = byName.get(k);
            if (!rec.roles.includes(role)) rec.roles.push(role);
            SHARED.forEach(c => { if (!rec[c] && item[c]) rec[c] = String(item[c]).trim(); });
            rec[LINK[role].IAFD] = String(item.IAFD || "").trim();
            rec[LINK[role]["DATA 18"]] = String(item["DATA 18"] || "").trim();
        }
    }

    const items = [...byName.values()];
    fs.writeFileSync(companiesFile, JSON.stringify({ items }, null, 2));
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const backup = path.join(DATA, "backups", `before-companies-merge-${stamp}`);
    fs.mkdirSync(backup, { recursive: true });
    for (const [name] of old) fs.renameSync(path.join(DATA, name), path.join(backup, name));
    console.log(`Combined studios and distributors into allData/companies.json (${items.length} entries). Old files moved to ${path.relative(ROOT, backup)}.`);
}

// Creates any missing database file in allData/ with its empty content.
// The tag database was called TagsManage.json. If tags.json does not exist yet, the old
// file is renamed to it, so existing tags are kept.
function migrateTagsFile() {
    const oldFile = path.join(DATA, "TagsManage.json"), newFile = path.join(DATA, "tags.json");
    if (fs.existsSync(newFile) || !fs.existsSync(oldFile)) return;
    try {
        fs.renameSync(oldFile, newFile);
        console.log("Renamed allData/TagsManage.json to allData/tags.json");
    } catch (e) { console.error(`Could not rename allData/TagsManage.json (${e.message}).`); }
}

// Link columns in the order they are shown and stored: Thumbnail, Website, IAFD, DATA 18, URL 1-10.
// Companies keep IAFD and DATA 18 separately for each role.
const URL_LINK_COLUMNS = ["URL 1", "URL 2", "URL 3", "URL 4", "URL 5", "URL 6", "URL 7", "URL 8", "URL 9", "URL 10"];
const STAR_LINK_ORDER = ["Thumbnails", "Website", "IAFD", "DATA 18", ...URL_LINK_COLUMNS];
const COMPANY_LINK_ORDER = ["Thumbnails", "Website", "IAFD-Studios", "IAFD-Distributors",
                            "DATA 18-Studios", "DATA 18-Distributors", ...URL_LINK_COLUMNS];

// The link columns XV and PH are now called URL 9 and URL 10. A record that still has the old
// names gets its values moved to the new columns (an existing new value is kept).
const LEGACY_LINK_KEYS = { "XV": "URL 9", "PH": "URL 10" };
function renameLegacyLinkKeys(item) {
    if (!item || typeof item !== "object") return item;
    for (const [oldKey, newKey] of Object.entries(LEGACY_LINK_KEYS)) {
        if (!(oldKey in item)) continue;
        if (!item[newKey] && item[oldKey]) item[newKey] = item[oldKey];
        delete item[oldKey];
    }
    return item;
}

// Rebuilds a record: its other fields (gender, name, ...) come first, then every link column in
// the given order (a missing link is stored as an empty value).
function orderLinkColumns(item, order) {
    if (!item || typeof item !== "object") return item;
    const out = {};
    for (const k of Object.keys(item)) if (!order.includes(k)) out[k] = item[k];
    for (const k of order) out[k] = item[k] ?? "";
    return out;
}

// Once per file: renames XV/PH to URL 9/URL 10 and puts every link column in order. If the file
// already matches, nothing is written. The original is copied to allData/backups/ first.
function migrateLinkColumnNames() {
    for (const [name, order] of [["stars.json", STAR_LINK_ORDER], ["companies.json", COMPANY_LINK_ORDER]]) {
        const file = path.join(DATA, name);
        if (!fs.existsSync(file)) continue;
        let db;
        try { db = JSON.parse(fs.readFileSync(file, "utf8")); }
        catch (e) { console.error(`Could not read allData/${name} (${e.message}). It was left as it is.`); continue; }
        if (!db || !Array.isArray(db.items)) continue;

        const before = JSON.stringify(db);
        db.items = db.items.map(item => orderLinkColumns(renameLegacyLinkKeys(item), order));
        if (JSON.stringify(db) === before) continue;

        const stamp = new Date().toISOString().replace(/[:.]/g, "-");
        const backup = path.join(DATA, "backups", `before-column-order-${stamp}`);
        fs.mkdirSync(backup, { recursive: true });
        fs.copyFileSync(file, path.join(backup, name));
        fs.writeFileSync(file, JSON.stringify(db, null, 2));
        console.log(`Updated allData/${name}: link columns in order (XV/PH moved to URL 9/URL 10). Original kept in ${path.relative(ROOT, backup)}.`);
    }
}

// Older video field names and their new names (url = URL 1 is the local file, intro = URL 6, others = URL 7).
// A video keeps its value under the new name; an existing new value is kept. Returns the video.
const VIDEO_KEY_RENAMES = { url: "local", intro: "url6", others: "url7" };
const VIDEO_LINK_ORDER = ["thumbnail", "local", "iafd", "data18", "website", "url1", "url2", "url3", "url4", "url5", "url6", "url7"];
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

// Renames url, intro and others in videos.json once. The original is copied to allData/backups/ first.
function migrateVideoUrlKey() {
    const file = path.join(DATA, "videos.json");
    if (!fs.existsSync(file)) return;
    let db;
    try { db = JSON.parse(fs.readFileSync(file, "utf8")); }
    catch (e) { console.error(`Could not read allData/videos.json (${e.message}). It was left as it is.`); return; }
    if (!db || !Array.isArray(db.videos)) return;

    const before = JSON.stringify(db);
    db.videos = db.videos.map(v => orderLinkColumns(renameLegacyVideoKeys(v), VIDEO_LINK_ORDER));
    if (JSON.stringify(db) === before) return;

    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const backup = path.join(DATA, "backups", `before-video-keys-${stamp}`);
    fs.mkdirSync(backup, { recursive: true });
    fs.copyFileSync(file, path.join(backup, "videos.json"));
    fs.writeFileSync(file, JSON.stringify(db, null, 2));
    console.log(`Updated video fields in allData/videos.json (renamed and in order). Original kept in ${path.relative(ROOT, backup)}.`);
}

function ensureDatabases() {
    migrateStarFiles();
    migrateTagsFile();
    migrateCompanyFiles();
    migrateLinkColumnNames();
    migrateVideoUrlKey();
    for (const [name, content] of Object.entries(DB_DEFAULTS)) {
        const file = path.join(DATA, name);
        if (fs.existsSync(file)) continue;
        fs.writeFileSync(file, JSON.stringify(content, null, 2));
        console.log(`Created missing database file: allData/${name}`);
    }
}
ensureDatabases();

function openBrowser(url) {
    if (process.env.NO_OPEN) return;
    const cmd = process.platform === "win32" ? `start "" "${url}"` : process.platform === "darwin" ? `open "${url}"` : `xdg-open "${url}"`;
    exec(cmd, () => {});
}

const send = (res, status, body, type = "application/json; charset=utf-8") => {
    res.writeHead(status, { "Content-Type": type, "Cache-Control": "no-store" });
    res.end(body);
};
const sendJson = (res, status, obj) => send(res, status, JSON.stringify(obj));

// Only allData/<name>.json or allData/backups/<time>/<name>.json can be read or written through the API.
// Returns the full file path, or null if the requested name is not allowed.
function dataPath(rel) {
    const parts = rel.split("/").filter(Boolean);
    if (!parts.length || parts.length > 3) return null;
    if (!parts.every(p => /^[\w.-]+$/.test(p) && p !== "." && p !== "..")) return null;
    if (!/\.json$/i.test(parts[parts.length - 1])) return null;
    if (parts.length > 1 && parts[0] !== "backups") return null;
    return path.join(DATA, ...parts);
}

function readBody(req) {
    return new Promise((resolve, reject) => {
        const chunks = [];
        req.on("data", c => chunks.push(c));
        req.on("end", () => resolve(Buffer.concat(chunks)));
        req.on("error", reject);
    });
}

// Lists files under a folder (e.g. allVideos) whose names match the extension, including subfolders.
function scan(folder, extension) {
    const base = path.join(ROOT, folder);
    const out = [];
    (function walk(dir, prefix) {
        let entries = [];
        try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
        for (const e of entries) {
            const rel = prefix ? `${prefix}/${e.name}` : e.name;
            if (e.isDirectory()) walk(path.join(dir, e.name), rel);
            else if (extension.test(e.name)) out.push(rel);
        }
    })(base, "");
    return out;
}

// Serves the app's own files (html, js, css, images, videos). Blocks any path outside the app folder.
function serveStatic(req, res, pathname) {
    let rel;
    try { rel = decodeURIComponent(pathname); } catch { return send(res, 400, "Bad request", "text/plain"); }
    if (rel === "/") rel = "/index.html";
    const file = path.join(ROOT, rel);
    if (file !== ROOT && !file.startsWith(ROOT + path.sep)) return send(res, 403, "Forbidden", "text/plain");
    fs.stat(file, (err, stat) => {
        if (err || !stat.isFile()) return send(res, 404, "Not found", "text/plain");
        const type = MIME[path.extname(file).toLowerCase()] || "application/octet-stream";
        const etag = `"${stat.size}-${Math.floor(stat.mtimeMs)}"`;
        if (!rel.startsWith("/allData/") && req.headers["if-none-match"] === etag) { res.writeHead(304, { ETag: etag }); return res.end(); }
        const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || "");
        if (range) {                                   // video seeking
            let start = range[1] ? Number(range[1]) : 0;
            let end = range[2] ? Number(range[2]) : stat.size - 1;
            if (!range[1] && range[2]) { start = Math.max(0, stat.size - Number(range[2])); end = stat.size - 1; }
            end = Math.min(end, stat.size - 1);
            if (start > end || start >= stat.size) { res.writeHead(416, { "Content-Range": `bytes */${stat.size}` }); return res.end(); }
            res.writeHead(206, { "Content-Type": type, "Accept-Ranges": "bytes", "Content-Length": end - start + 1,
                "Content-Range": `bytes ${start}-${end}/${stat.size}` });
            return fs.createReadStream(file, { start, end }).pipe(res);
        }
        res.writeHead(200, { "Content-Type": type, "Content-Length": stat.size, "Accept-Ranges": "bytes", ETag: etag,
            "Cache-Control": rel.startsWith("/allData/") ? "no-store" : "no-cache" });
        fs.createReadStream(file).pipe(res);
    });
}

// Link preview for the details panel: fetches a page's own title and image, so each link button
// can show the page's name (e.g. "Alex Blake") instead of a column label. Only http(s) links are allowed.
const linkPreviewCache = new Map();          // url -> { title, image, url } (successful fetches only)

function decodeHTMLEntities(text) {
    const named = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " " };
    return String(text || "")
        .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
        .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
        .replace(/&([a-z]+);/gi, (m, n) => named[n.toLowerCase()] ?? m);
}

// Reads the <meta> tags of a page into a map keyed by property/name (lower case).
function readMetaTags(html) {
    const meta = {};
    for (const tag of html.match(/<meta\b[^>]*>/gi) || []) {
        const key = /(?:property|name)\s*=\s*["']([^"']+)["']/i.exec(tag);
        const value = /content\s*=\s*["']([^"']*)["']/i.exec(tag);
        if (key && value) meta[key[1].toLowerCase()] = decodeHTMLEntities(value[1]).trim();
    }
    return meta;
}

// "Alex Blake - IAFD" -> "Alex Blake": drops a short site name at the end of the title.
function cleanPageTitle(title) {
    const parts = String(title || "").split(/\s+[|\-–—]\s+/).map(s => s.trim()).filter(Boolean);
    if (parts.length >= 2 && parts[parts.length - 1].length <= 20) parts.pop();
    return parts.join(" - ").replace(/\s+/g, " ").trim();
}

async function fetchLinkPreview(target) {
    if (linkPreviewCache.has(target)) return linkPreviewCache.get(target);

    const response = await fetch(target, {
        redirect: "follow",
        signal: AbortSignal.timeout(8000),
        headers: {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
            "Accept": "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8",
            "Accept-Language": "en-US,en;q=0.9"
        }
    });
    if (!response.ok) throw new Error(`Page answered ${response.status}`);

    const html = (await response.text()).slice(0, 400000);   // the head of the page is all we need
    const meta = readMetaTags(html);
    const pageTitle = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1];
    const title = cleanPageTitle(decodeHTMLEntities(meta["og:title"] || meta["twitter:title"] || pageTitle || ""));

    let image = meta["og:image"] || meta["og:image:url"] || meta["twitter:image"] || "";
    if (image) {
        try { image = new URL(image, response.url || target).href; } catch { image = ""; }
    }

    const preview = { ok: true, url: target, title, image };
    if (title || image) linkPreviewCache.set(target, preview);
    return preview;
}

// Main request handler: routes API calls and static files.
http.createServer(async (req, res) => {
    try {
        const url = new URL(req.url, "http://localhost");
        const p = url.pathname;

        // Health check used by the app to confirm this server is running.
        if (p === "/__vp/ping") return sendJson(res, 200, { ok: true, app: "VideoPin" });

        // Read (GET) or save (PUT) one database file in allData/.
        if (p.startsWith("/__vp/data/")) {
            const file = dataPath(decodeURIComponent(p.slice("/__vp/data/".length)));
            if (!file) return sendJson(res, 400, { error: "Invalid data file name." });
            if (req.method === "GET") {
                if (!fs.existsSync(file)) return sendJson(res, 404, { error: "Not found" });
                return send(res, 200, fs.readFileSync(file));
            }
            if (req.method === "PUT") {
                const body = await readBody(req);
                fs.mkdirSync(path.dirname(file), { recursive: true });
                const tmp = file + ".tmp";
                fs.writeFileSync(tmp, body);           // write a temporary copy first...
                fs.renameSync(tmp, file);              // ...then swap it in, so a crash never leaves a half-written file
                return sendJson(res, 200, { ok: true });
            }
            return sendJson(res, 405, { error: "Method not allowed" });
        }

        // Link preview for the details panel: GET /__vp/link-preview?url=https://...
        if (req.method === "GET" && p === "/__vp/link-preview") {
            const target = url.searchParams.get("url") || "";
            let parsed;
            try { parsed = new URL(target); } catch { return sendJson(res, 400, { ok: false, error: "Invalid link." }); }
            if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return sendJson(res, 400, { ok: false, error: "Only web links." });
            try {
                return sendJson(res, 200, await fetchLinkPreview(parsed.href));
            } catch (error) {
                return sendJson(res, 502, { ok: false, error: error.message || "Could not read the page." });
            }
        }

        // Lists the video files in allVideos/ (used by the "New" filter on the home page).
        if (req.method === "GET" && p === "/api/video-files") return sendJson(res, 200, { ok: true, folder: "allVideos", paths: scan("allVideos", VIDEO_EXT) });

        // Everything else that is a GET/HEAD request is a normal file from the app folder.
        if (req.method === "GET" || req.method === "HEAD") return serveStatic(req, res, p);
        sendJson(res, 405, { error: "Method not allowed" });
    } catch (error) {
        console.error(error);
        sendJson(res, 500, { error: error.message || "Server error" });
    }
}).on("error", e => {
    if (e.code === "EADDRINUSE") {
        console.log(`VideoPin is already running on port ${PORT} - opening it.`);
        openBrowser(`http://localhost:${PORT}`);
        setTimeout(() => process.exit(0), 500);
        return;
    }
    console.error(e.message);
    process.exit(1);
}).listen(PORT, "127.0.0.1", () => {
    console.log(`VideoPin is running:  http://localhost:${PORT}`);
    console.log(`Databases are saved in: ${DATA}`);
    openBrowser(`http://localhost:${PORT}`);
});
