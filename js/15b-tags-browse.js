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
    const search = searchText.trim().toLowerCase();
    const byName = (a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" });

    const list = getTagBrowseEntries().filter(entry => {
        if (tbType === "main" && !entry.inDb) return false;
        if (tbType === "sub" && !entry.isSub) return false;
        if (tbTag !== "all" && entry.key !== tbTag && !(entry.isSub && entry.parentKey === tbTag)) return false;
        if (tbNotInDb && entry.inDb) return false;
        if (search && !entry.name.toLowerCase().includes(search)) return false;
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
    if (entry.inDb) labels.push("MAIN TAG");
    if (entry.isSub) labels.push(`SUB-TAG${parentName ? " · " + escapeHTML(parentName) : ""}`);
    const kicker = labels.length ? labels.join(" · ") : "TAG";
    const chips = entry.subTags.length
        ? `<div class="tg-chips">${entry.subTags.map(sub => `<span class="tg-chip">${escapeHTML(getTagDisplayName(sub))}</span>`).join("")}</div>`
        : "";
    const description = entry.description ? `<div class="tg-card-desc">${escapeHTML(entry.description)}</div>` : "";
    // "+" adds a tag that videos use but the tag database does not have yet.
    const flag = entry.inDb ? "" : `<div class="tg-card-flag"><span>Not in tag database</span><button type="button" class="tg-add-btn" data-tag-adopt="${escapeHTML(entry.key)}" title="Add to tag database" aria-label="Add to tag database"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg></button></div>`;
    // Edit / Delete work on tags in the tag database.
    const editButton = splitView ? "" : `<button type="button" class="tm-btn" data-tag-edit="${escapeHTML(entry.id)}">Edit</button>`;
    const actions = entry.id
        ? `${editButton}
           <button type="button" class="tm-btn tm-btn-danger" data-tag-delete="${escapeHTML(entry.id)}">Delete</button>`
        : "";

    return `<article class="tg-card${entry.inDb ? "" : " tg-card-missing"}" data-tag-key="${escapeHTML(entry.key)}">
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
    grid.innerHTML = list.map(tagBrowseCardHTML).join("");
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
        const edit = e.target.closest("[data-tag-edit]");
        const del = e.target.closest("[data-tag-delete]");
        const adopt = e.target.closest("[data-tag-adopt]");
        if (edit) return openTagModal(edit.dataset.tagEdit);
        if (del) return deleteTag(del.dataset.tagDelete);
        if (adopt) return openTagModal(null, getTagDisplayName(adopt.dataset.tagAdopt));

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
