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
