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
    const inHeader = currentView === "list";
    modal.querySelector(".video-links-header-edit")?.remove();
    modal.querySelector(".video-link-fav-btn")?.remove();

    const createLinkButton = (field, label) => {
        const url = video[field] || "";
        return url ? `<button class="video-link-btn link-button" data-field="${field}" type="button">${escapeHTML(label)}</button>` : "";
    };

    links.innerHTML = `
        <div class="video-links-grid">
            <div class="video-links-actions-column">
                <div class="video-link-group video-link-url1-group">
                    <div class="video-link-group-label">URL 1</div>
                    <div class="video-link-group-buttons">
                        ${video.local ? `<button class="video-link-btn preview-link" type="button">▶ Watch video on Web</button>` : ""}
                        ${video.local ? `<button class="video-link-btn open-link" type="button">↗ Open Single video in Player</button>` : ""}
                    </div>
                </div>
                <div class="video-link-group">
                    <div class="video-link-group-label">Links</div>
                    <div class="video-link-group-buttons link-button-grid">
                        ${createLinkButton("url2", "URL 2")}
                        ${createLinkButton("url3", "URL 3")}
                        ${createLinkButton("url4", "URL 4")}
                        ${createLinkButton("url5", "URL 5")}
                    </div>
                </div>
                <div class="video-link-group">
                    <div class="video-link-group-label">More Links</div>
                    <div class="video-link-group-buttons link-button-grid">
                        ${createLinkButton("iafd", "IAFD")}
                        ${createLinkButton("data18", "DATA 18")}
                        ${createLinkButton("url6", "INTRO")}
                        ${createLinkButton("url7", "Others")}
                    </div>
                </div>
                ${inHeader ? "" : `
                <div class="video-link-edit-row">
                    <button class="video-link-edit-btn" type="button">✎ Edit Video</button>
                </div>`}
            </div>
            <aside class="video-links-details">
                <div class="video-links-details-heading">Video Details</div>
                ${video.duration || video.views ? `
                    <div class="video-links-meta">
                        ${video.duration ? `<span>⏱️ ${escapeHTML(video.duration)}</span>` : ""}
                        ${video.views ? `<span>👁️ ${video.views.toLocaleString()} K Views</span>` : ""}
                    </div>
                ` : ""}
                <div class="video-links-info">
                    ${video.femaleStars ? `<div class="video-links-info-row"><span>♀️</span><span>${escapeHTML(video.femaleStars)}</span></div>` : ""}
                    ${video.maleStars ? `<div class="video-links-info-row"><span>♂️</span><span>${escapeHTML(video.maleStars)}</span></div>` : ""}
                    ${video.studio ? `<div class="video-links-info-row"><span>🎙️</span><span>${escapeHTML(video.studio)}</span></div>` : ""}
                    ${video.distributor ? `<div class="video-links-info-row"><span>🤝</span><span>${escapeHTML(video.distributor)}</span></div>` : ""}
                </div>
                ${getDisplayTags(video).length ? `
                    <div class="video-links-tags">
                        ${getDisplayTags(video).map(tag => `<span class="modal-tag">${escapeHTML(tag)}</span>`).join("")}
                    </div>
                ` : ""}
            </aside>
        </div>
    `;

    links.querySelector(".preview-link")?.addEventListener("click", e => {
        e.stopPropagation();
        previewVideoLink(video, video.local);
    });
    links.querySelector(".open-link")?.addEventListener("click", e => {
        e.stopPropagation();
        openVideoLink(video.local);
    });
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
            const on = video.favorite === true;
            const label = on ? "Remove from favorites" : "Add to favorites";
            favButton.textContent = on ? "★" : "☆";
            favButton.classList.toggle("is-on", on);
            favButton.setAttribute("aria-pressed", String(on));
            favButton.setAttribute("aria-label", label);
            favButton.title = label;
        };
        paintFavorite();
        favButton?.addEventListener("click", async e => {
            e.stopPropagation();
            const previous = video.favorite === true;
            video.favorite = !previous;
            paintFavorite();
            try {
                await saveVideoRecord(video, video.favorite ? "Added to favorites." : "Removed from favorites.");
            } catch (error) {
                video.favorite = previous;
                paintFavorite();
                alert(`Could not save favorite: ${error.message}`);
            }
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

    if (currentView === "list" && placeVideoLinksInline()) {
        modal.classList.remove("show");
        return;
    }
    if (allowPopup || alreadyPopup) {
        modal.classList.add("show");
    } else {
        closeVideoLinksModal();
    }
}

// Places the panel right after its row in the list. Returns false if that row isn't rendered.
function placeVideoLinksInline() {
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

