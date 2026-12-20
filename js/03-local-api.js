/* =====================================================
   LOCAL API (replaces server.js, so index.html runs straight from disk)
   Every database is a JSON file in the allData/ folder. A page opened from disk can't
   write files by itself, so the first time the app asks you to pick that folder
   (Chrome or Edge); the choice is remembered and the browser may ask you to allow
   access again in a later session. The rest of the app still calls fetch("/api/...")
   exactly as before; this file answers those calls and passes every other request
   to the real fetch().

   Files in allData/:
     videos.json   { nextId, videos: [...] }
     stars.json    { items: [...] }   female and male stars together; each entry has "gender"
     companies.json   { items: [...] }   studios and distributors together; each entry has "roles"
     tags.json     { tags: [...] }
     backups/<time>/   copies made automatically before a "Replace" import

   Routes: GET /api/videos, POST /api/videos, PUT|DELETE /api/videos/:id
           GET|PUT|DELETE /api/sc          GET|POST /api/tags, PUT /api/tags/order,
           PUT|DELETE /api/tags/:id        GET /api/export[?only=], POST /api/import
           GET /api/video-files   (folder scan)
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
    const genderOf = type => (STAR_TYPES.includes(type) ? type : undefined);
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
    const VIDEO_LINK_ORDER = ["thumbnail", "local", "iafd", "data18", "website", "url1", "url2", "url3", "url4", "url5", "url6", "url7"];
    const VIDEO_EXT = /\.(mp4|mkv|avi|mov|wmv|webm|m4v|flv|mpg|mpeg|ogv)$/i;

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
    const fetchReal = (...a) => realFetch(...a);

    /* ---------- server mode: server.js writes the files, no browser permission needed ---------- */
    // Mimics the small part of the folder-handle API used below, but talks to server.js.
    const notFound = () => Object.assign(new Error("not found"), { name: "NotFoundError" });
    function serverDir(prefix) {
        const url = name => `/__vp/data/${prefix}${encodeURIComponent(name)}`;
        return {
            name: "data",
            async getFileHandle(name, opts = {}) {
                if (!opts.create) {
                    const r = await fetchReal(url(name));
                    if (r.status === 404) throw notFound();
                    if (!r.ok) throw fail(`Could not read ${name}.`, 500);
                    const text = await r.text();
                    return { async getFile() { return { async text() { return text; } }; } };
                }
                return {
                    async createWritable() {
                        let text = "";
                        return {
                            async write(chunk) { text += chunk; },
                            async close() {
                                const r = await fetchReal(url(name), { method: "PUT", body: text });
                                if (!r.ok) throw fail(`Could not save ${name}.`, 500);
                            }
                        };
                    }
                };
            },
            async getDirectoryHandle(sub) { return serverDir(`${prefix}${encodeURIComponent(sub)}/`); }
        };
    }
    let serverMode = null;
    async function detectServer() {
        if (serverMode !== null) return serverMode;
        if (!/^https?:$/.test(location.protocol)) return (serverMode = false);
        for (let i = 0; i < 8; i++) {                       // the server may still be starting: retry briefly
            try { if ((await fetchReal("/__vp/ping")).ok) return (serverMode = true); } catch { /* retry */ }
            await new Promise(r => setTimeout(r, 400));
        }
        return (serverMode = false);
    }

    /* ---------- remembered folder handles (IndexedDB) ---------- */
    let idbPromise = null;
    const openIdb = () => idbPromise || (idbPromise = new Promise((resolve, reject) => {
        const request = indexedDB.open("videopin", 1);
        request.onupgradeneeded = () => request.result.createObjectStore("kv");
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    }));
    async function kv(mode, run) {
        const db = await openIdb();
        return new Promise((resolve, reject) => {
            const tx = db.transaction("kv", mode);
            const request = run(tx.objectStore("kv"));
            tx.oncomplete = () => resolve(request && request.result);
            tx.onerror = tx.onabort = () => reject(tx.error);
        });
    }
    const kvGet = k => kv("readonly", s => s.get(k));
    const kvSet = (k, v) => kv("readwrite", s => s.put(v, k));

    /* ---------- the data folder ---------- */
    let dataDir = null;
    let connecting = null;

    // Full-page prompt: picking a folder / granting access needs a click.
    function askForFolder(remembered) {
        return new Promise((resolve, reject) => {
            const box = document.createElement("div");
            box.style.cssText = "position:fixed;inset:0;z-index:5000;display:flex;align-items:center;justify-content:center;" +
                "padding:20px;background:var(--bg,#0f1216);color:var(--text,#dfe3ea);font-family:var(--font,system-ui,sans-serif)";
            box.innerHTML = '<div style="max-width:440px;text-align:center;line-height:1.5">' +
                '<h2 style="margin:0 0 10px;color:var(--text-strong,#fff)">Connect your allData folder</h2>' +
                '<p style="margin:0 0 18px;color:var(--text-2,#b3bac6)" data-msg></p>' +
                '<button type="button" style="padding:10px 22px;border:0;border-radius:6px;cursor:pointer;font-size:15px;' +
                'background:var(--accent-strong,#e60023);color:#fff" data-btn></button>' +
                '<p style="margin:14px 0 0;color:var(--danger-text,#ff9aa2)" data-err></p></div>';
            const msg = box.querySelector("[data-msg]"), btn = box.querySelector("[data-btn]"), err = box.querySelector("[data-err]");
            if (!window.showDirectoryPicker) {
                msg.textContent = "VideoPin saves its data as files in a folder, which needs Chrome or Edge. Please open this page in one of them.";
                btn.remove();
                document.body.appendChild(box);
                return reject(fail("Saving to a folder needs Chrome or Edge.", 501));
            }
            msg.textContent = remembered
                ? `Allow VideoPin to use the "${remembered.name}" folder to read and save your data.`
                : 'Choose the "allData" folder next to index.html. Your databases are saved there as JSON files.';
            btn.textContent = remembered ? "Allow access" : "Choose allData folder";
            btn.onclick = async () => {
                err.textContent = "";
                try {
                    let handle = remembered;
                    if (handle && (await handle.requestPermission({ mode: "readwrite" })) !== "granted") handle = null;
                    if (!handle) {
                        handle = await window.showDirectoryPicker({ id: "videopin-data", mode: "readwrite" });
                        await kvSet("folder-data", handle);
                    }
                    box.remove();
                    resolve(handle);
                } catch (error) {
                    if (error.name !== "AbortError") err.textContent = error.message;
                    remembered = null;
                    btn.textContent = "Choose allData folder";
                }
            };
            document.body.appendChild(box);
        });
    }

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

    // Each database file is a Firestore collection; each record is its own document. Videos are keyed by
    // their title, stars and companies by their name, tags by their ID. Order is kept in a "position" field.
    // The videos collection also has a "_meta" document (nextId). The numeric video id stays inside each document.
    const META_DOC = "_meta";
    const COLLECTION_SPEC = {
        "videos.json":    { coll: "videos",    list: "videos", key: v => encodeURIComponent(String(v.title ?? "").trim()) || String(v.id ?? "") },
        "stars.json":     { coll: "stars",     list: "items",  key: s => encodeURIComponent(String(s.name ?? "").trim()) },
        "companies.json": { coll: "companies", list: "items",  key: c => encodeURIComponent(String(c.name ?? "").trim()) },
        "tags.json":      { coll: "tags",      list: "tags",   key: t => encodeURIComponent(String(t.id ?? t.name ?? "").trim()) }
    };

    // Builds the same JSON shape the app already uses, from the documents of one collection.
    function collectionToJson(spec, snap) {
        const rows = [];
        let nextId = 1;
        snap.docs.forEach(d => {
            const data = d.data();
            if (d.id === META_DOC) { nextId = data.nextId || 1; return; }
            const { position = 0, ...item } = data;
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
        for (const [k, v] of Object.entries(item)) if (!isEmptyValue(v)) out[k] = JSON.parse(JSON.stringify(v));
        return out;
    }

    // Saves a whole database file as documents: changed records are written, removed records are deleted.
    async function writeCollection(spec, coll, value) {
        const list = Array.isArray(value[spec.list]) ? value[spec.list] : [];
        const keep = new Map();
        list.forEach((item, position) => {
            let id = spec.key(item);
            if (!id) throw fail(`A ${spec.coll} record has no name or ID, so it cannot be saved.`, 500);
            // Two records with the same name (or a name that clashes with _meta) get an extra suffix.
            if (keep.has(id) || id === META_DOC) id = `${id}_${item.id ?? position}`;
            keep.set(id, { ...withoutEmpty(item), position });
        });
        if (spec.list === "videos") keep.set(META_DOC, { nextId: value.nextId || 1 });

        const existing = await coll.get();
        const ops = [];
        existing.docs.forEach(d => { if (!keep.has(d.id)) ops.push({ del: true, ref: d.ref }); });
        keep.forEach((data, id) => ops.push({ del: false, ref: coll.doc(id), data }));
        for (let i = 0; i < ops.length; i += 400) {          // Firestore allows up to 500 writes per batch
            const batch = fbDb.batch();
            ops.slice(i, i + 400).forEach(op => op.del ? batch.delete(op.ref) : batch.set(op.ref, op.data));
            await batch.commit();
        }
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
                                if (!isOwnerSignedIn()) throw fail("Sign in with the owner Google account to save changes.", 403);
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
        if (dataDir) return Promise.resolve(dataDir);
        return Promise.resolve(dataDir = firestoreDir(""));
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
        if (!changed.size || dir.readOnly) return;   // the read-only online copy is never rewritten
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
    const CACHE_KEY = "videopin-cache-v1";
    function readCache() {
        try { return JSON.parse(localStorage.getItem(CACHE_KEY) || "null"); } catch { return null; }
    }
    function writeCache(value) {
        try { localStorage.setItem(CACHE_KEY, JSON.stringify(value)); } catch { /* full or blocked: just skip the copy */ }
    }
    let refreshing = null;
    // Fetches the latest data; if it differs from what the page shows, the page is told to redraw.
    let dataVersion = 0;   // goes up on every save to Firebase
    function refreshInBackground() {
        if (refreshing) return refreshing;
        const startVersion = dataVersion;
        return refreshing = fetchFromServer().then(fresh => {
            // A save happened while this was reading: its result may be older than what was just saved, so drop it.
            if (startVersion !== dataVersion) return;
            writeCache(fresh);
            if (JSON.stringify(fresh) !== JSON.stringify(data)) {
                data = fresh;
                window.dispatchEvent(new Event("vp-data-updated"));
            }
        }).catch(error => console.error("Background refresh failed:", error))
          .finally(() => { refreshing = null; });
    }
    function load() {
        if (data) return Promise.resolve(data);
        if (loading) return loading;
        const cached = readCache();
        if (cached && KEYS.every(k => cached[k])) {
            data = cached;                    // instant: the page opens from the saved copy
            refreshInBackground();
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
    async function update(name, change) {
        const copy = structuredClone(data[name]);
        const result = change(copy);
        const next = result === undefined ? copy : result;
        await writeJsonFile(await getDataFolder(), FILES[name], next);
        data[name] = next;
        writeCache(data);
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
                saved = cleanStar(d.items[index].name, values, type);
                if (favorite) saved.favorite = true;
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
            created = { id: uuid(), name, description: cleanText(input.description), subTags: cleanSubTags(input.subTags) };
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
    async function reorderTags(ids, hidden) {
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

    /* ---------- folder scan (replaces the server's "videos" listing) ---------- */
    // Asks once for the folder (Chrome/Edge); the choice is remembered, the browser may re-ask permission.
    async function listFolder(kind, extension) {
        if (serverMode) {
            const r = await fetchReal(`/api/${kind}-files`);
            return (await r.json()).paths || [];
        }
        if (!window.showDirectoryPicker) throw fail("Scanning a folder needs Chrome or Edge.", 501);
        let handle = await kvGet(`folder-${kind}`);
        if (handle) {
            try {
                let permission = await handle.queryPermission({ mode: "read" });
                if (permission !== "granted") permission = await handle.requestPermission({ mode: "read" });
                if (permission !== "granted") handle = null;
            } catch { handle = null; }
        }
        if (!handle) {
            try { handle = await window.showDirectoryPicker({ id: `videopin-${kind}`, mode: "read" }); }
            catch { throw fail(`No "allVideos" folder was chosen.`); }
            await kvSet(`folder-${kind}`, handle);
        }
        const paths = [];
        async function walk(dir, prefix) {
            for await (const [name, entry] of dir.entries()) {
                const path = prefix ? `${prefix}/${name}` : name;
                if (entry.kind === "directory") await walk(entry, path);
                else if (extension.test(name)) paths.push(path);
            }
        }
        await walk(handle, "");
        return paths;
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
        if (method === "POST" && path === "/api/import") return { ok: true, ...(await importData(body.data, { mode: body.mode, only: body.only || undefined })) };

        if (method === "GET" && path === "/api/video-files") return { ok: true, folder: "allVideos", paths: [] };

        if (path === "/api/clear-db" && method === "POST") {
            if (!KEYS.includes(body.only)) throw fail("Unknown database.", 400);
            const remaining = await clearDatabase(body.only);
            return { ok: true, remaining };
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
        if (path === "/api/tags/order" && method === "PUT") { await reorderTags(body.ids, body.hidden); return { ok: true, tags: data.tags.tags }; }
        if ((match = path.match(/^\/api\/tags\/([\w-]+)$/))) {
            if (method === "PUT") { const tag = await editTag(match[1], body); return { ok: true, tag, tags: data.tags.tags }; }
            if (method === "DELETE") { const tag = await removeTag(match[1]); return { ok: true, tag, tags: data.tags.tags }; }
        }
        throw fail("Not found", 404);
    }

    // Used by Settings > Data & backup: show which folder is in use, or choose a different one.
    // Sign-in for the owner's edits (used by the sign-in button, js/18b-sign-in-button.js).
    window.VideoPinAuth = {
        user() { return fbAuth ? fbAuth.currentUser : null; },
        async signIn() { await firebaseLoaded; firebaseReady(); return fbAuth.signInWithPopup(new firebase.auth.GoogleAuthProvider()); },
        async signOut() { await firebaseLoaded; firebaseReady(); return fbAuth.signOut(); },
        onChange(fn) { firebaseLoaded.then(() => { firebaseReady(); fbAuth.onAuthStateChanged(fn); }); }
    };

    window.VideoPinFolder = {
        async name() {
            if (serverMode) return "allData (saved directly by the VideoPin server)";
            try { const h = dataDir || await kvGet("folder-data"); return h ? h.name : ""; } catch { return ""; }
        },
        async choose() {
            throw fail("Data is stored in Firebase now; there is no folder to choose.", 400);
            if (serverMode) throw fail("The VideoPin server saves directly into the allData folder next to server.js.", 400);
            if (!window.showDirectoryPicker) throw fail("Choosing a folder needs Chrome or Edge.", 501);
            const handle = await window.showDirectoryPicker({ id: "videopin-data", mode: "readwrite" });   // AbortError if cancelled
            await kvSet("folder-data", handle);
            dataDir = handle;
            data = null;          // forget everything read from the old folder; the next call reloads from the new one
            loading = null;
            return handle.name;
        }
    };

    window.fetch = async function (input, init = {}) {
        const raw = typeof input === "string" ? input : (input && input.url) || "";
        if (!raw.startsWith("/api/")) return realFetch(input, init);

        const json = (status, payload) => new Response(JSON.stringify(payload), { status, headers: { "Content-Type": "application/json" } });
        try {
            await detectServer();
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
