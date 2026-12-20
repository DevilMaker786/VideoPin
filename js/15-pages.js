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
    const query = searchText.trim().toLowerCase();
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

function openTagModal(id = null, prefillName = "") {
    const tag = id ? tagDatabase.find(item => item.id === id) : null;
    editingTagId = tag ? tag.id : null;
    modalSubTags = tag ? [...(tag.subTags || [])] : [];
    $("tagModalTitle").textContent = tag ? "Edit tag" : "New tag";
    $("tagNameInput").value = tag ? tag.name : prefillName;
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
    addModalSubTags($("tagSubInput").value);   // include text typed but not yet confirmed with Enter
    $("tagSubInput").value = "";
    const body = { name: $("tagNameInput").value, description: $("tagDescInput").value, subTags: modalSubTags };
    const saveButton = $("tagSaveBtn");
    saveButton.disabled = true;
    try {
        const wasEditing = editingTagId;
        await tagsRequest(wasEditing ? `${TAGS_API}/${encodeURIComponent(wasEditing)}` : TAGS_API, wasEditing ? "PUT" : "POST", body);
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
    orderDraft = tagDatabase.map(tag => ({ id: tag.id, name: tag.name, count: counts.get(getTagKey(tag.name)) || 0, hidden: !!tag.hidden }));
    renderOrderList();
    $("orderModal").classList.add("show");
}

function closeOrderModal() {
    $("orderModal").classList.remove("show");
}

function renderOrderList() {
    $("orderList").innerHTML = orderDraft.map((tag, index) => `
        <li class="tm-order-item${tag.hidden ? " is-hidden" : ""}" draggable="true" data-index="${index}">
            <span class="tm-order-grip" aria-hidden="true">⋮⋮</span>
            <span class="tm-order-pos">${index + 1}</span>
            <span class="tm-order-name">${escapeHTML(tag.name)}</span>
            <span class="tm-count" title="Videos using this tag">${tag.count}</span>
            <label class="tm-order-hide" title="Tick to remove this tag from the home tag bar (it stays in the database)"><input type="checkbox" data-hide="${index}"${tag.hidden ? " checked" : ""}> Remove from bar</label>
            <button type="button" class="tm-btn tm-order-move" data-move="-1" data-index="${index}" aria-label="Move up"${index === 0 ? " disabled" : ""}>↑</button>
            <button type="button" class="tm-btn tm-order-move" data-move="1" data-index="${index}" aria-label="Move down"${index === orderDraft.length - 1 ? " disabled" : ""}>↓</button>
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
        await tagsRequest(`${TAGS_API}/order`, "PUT", { ids: orderDraft.map(tag => tag.id), hidden: orderDraft.filter(tag => tag.hidden).map(tag => tag.id) });
        closeOrderModal();
        showTagsStatus("Tags bar order saved.");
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
    list.addEventListener("change", e => {
        const box = e.target.closest("[data-hide]");
        if (!box) return;
        orderDraft[Number(box.dataset.hide)].hidden = box.checked;
        renderOrderList();
    });
    list.addEventListener("click", e => {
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
function initializeTagModal() {
    $("closeTagModal").addEventListener("click", closeTagModal);
    $("tagCancelBtn").addEventListener("click", closeTagModal);
    $("tagSaveBtn").addEventListener("click", saveTagModal);
    $("tagModal").addEventListener("mousedown", e => { if (e.target === $("tagModal")) closeTagModal(); });
    document.addEventListener("keydown", e => { if (e.key === "Escape" && $("tagModal").classList.contains("show")) closeTagModal(); });
    $("tagNameInput").addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); saveTagModal(); } });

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
