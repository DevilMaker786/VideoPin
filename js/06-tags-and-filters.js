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
    masterTags.forEach((displayName, key) => {
        if (hiddenFromBar.has(key)) return;   // removed from the bar in "Tags bar order"
        addTagSeparator(container, previousKey, key);
        addTagButton(container, key, displayName);
        previousKey = key;
    });

    initializeHomeTagEvents();
    syncHomeTag();
    renderSubTagButtons();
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
    // if (!tagSeparators.has(`${previousKey}|${currentKey}`)) return;
    if (!["all", "rel", "in"].includes(previousKey.toLowerCase())) return;

    const separator = document.createElement("span");
    separator.className = "tag-separator";
    separator.textContent = "|";
    container.appendChild(separator);
}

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
    const search = searchText.trim().toLowerCase();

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
        ].join(" ").toLowerCase();

        return searchableText.includes(search);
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

