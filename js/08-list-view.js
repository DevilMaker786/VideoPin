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
        title: `<div class="list-title open-list-title">${video.isNewFile ? '<span class="new-badge-inline">NEW</span>' : ""}<strong>${escapeHTML(video.title)}</strong></div>`,
        femaleStars: `<div class="list-female-stars">${video.femaleStars ? `<span class="list-icon">♀️</span><span class="list-column-text">${listNameLinksHTML(parseTags(video.femaleStars), "star", "female")}</span>` : ""}</div>`,
        maleStars: `<div class="list-male-stars">${video.maleStars ? `<span class="list-icon">♂️</span><span class="list-column-text">${listNameLinksHTML(parseTags(video.maleStars), "star", "male")}</span>` : ""}</div>`,
        studio: `<div class="list-studio">${video.studio ? `<span class="list-icon">🎙️</span><span class="list-column-text">${listNameLinksHTML(parseTags(video.studio), "company", "studio")}</span>` : ""}</div>`,
        distributor: `<div class="list-distributor">${video.distributor ? `<span class="list-icon">🤝</span><span class="list-column-text">${listNameLinksHTML(parseTags(video.distributor), "company", "distributor")}</span>` : ""}</div>`,
        tags: `<div class="list-tags">${listNameLinksHTML(video.tags || [], "tag")}</div>`,
        date: `<div class="list-date">${escapeHTML(formatDate(video.date))}</div>`,
        duration: `<div class="list-duration">${escapeHTML(duration)}</div>`,
        views: `<div class="list-views">${escapeHTML(video.views.toLocaleString())}</div>`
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

