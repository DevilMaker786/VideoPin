/* =====================================================
   CONFIG & GLOBAL STATE
   Constants describing the JSON databases, plus the
   few pieces of shared state every other file reads/writes.
   Load this file FIRST on every page.
===================================================== */

// ---- databases the whole app reads from & writes to ----
const EXPORT_API = "/api/export";                     // GET  ?only=videos|stars|companies|tags (omit for everything)
const IMPORT_API = "/api/import";                     // POST {data, mode: "merge"|"replace", only?}
// Every database is saved as JSON files in the allData/ folder; js/03-local-api.js answers these routes.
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

