/* =====================================================
   GRID VIEW (home page thumbnail grid)
   Renders the video-card grid, builds the right kind of
   preview per URL type (image/video/external/broken), and
   handles hover-to-preview for local video files.
===================================================== */

/* ==================== GRID RESIZE ====================
   Re-render the grid after a window resize, debounced, since
   the number of columns depends on window width. */
let resizeTimer;
window.addEventListener("resize", () => {
    if (currentView !== "grid") return;
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(renderGrid, 100);
});

/* ==================== RENDER ==================== */
// Renders the filtered/sorted video list into masonry-style columns. Pass customList to render an arbitrary order.
function renderGrid(customList = null) {
    detachVideoLinksInline(); // the open details panel may sit inside the grid; move it out first
    try { renderGridCards(customList); }
    finally { restoreVideoLinksInline(); }
}

function renderGridCards(customList = null) {
    const grid = $("videoGrid");
    const emptyMessage = $("emptyMessage");
    if (!grid) return;

    const result = customList ? [...customList] : sortVideos(getFilteredVideos());
    grid.innerHTML = "";

    if (!result.length) {
        if (emptyMessage) emptyMessage.style.display = "block";
        return;
    }
    if (emptyMessage) emptyMessage.style.display = "none";
    fillVideoGrid(grid, result, getGridColumnCount());
}

// Builds the masonry columns inside `grid` and places the cards. Also used by the Stars details view.
function fillVideoGrid(grid, list, columnCount) {
    grid.innerHTML = "";
    grid.style.gridTemplateColumns = `repeat(${columnCount}, minmax(0, 1fr))`;
    const columns = Array.from({ length: columnCount }, () => {
        const column = document.createElement("div");
        column.className = "video-column";
        grid.appendChild(column);
        return column;
    });

    const cards = list.map(video => createVideoCard(video));
    // A card's height depends on its image/video, so re-place cards once each media item has loaded.
    cards.forEach(card => card.querySelectorAll("img, video").forEach(media => {
        const event = media.tagName === "VIDEO" ? "loadedmetadata" : "load";
        media.addEventListener(event, () => scheduleGridLayout(grid));
        media.addEventListener("error", () => scheduleGridLayout(grid));
    }));
    grid._cards = cards;
    grid._columns = columns;
    layoutGridCards(grid);
    setupVideoHover();
}

// Loads arrive one by one, so wait briefly and re-place once instead of re-placing per image.
function scheduleGridLayout(grid) {
    clearTimeout(grid._layoutTimer);
    grid._layoutTimer = setTimeout(() => layoutGridCards(grid), 150);
}

// Places cards left to right, top to bottom, with no fixed rows. Each card goes to the first column
// (from the second onward) whose stack would not end lower than the first column's bottom; if no
// column qualifies, the card goes under the first column.
// Heights are measured in one batch (one browser layout pass), then placement is computed in JS.
function layoutGridCards(grid = $("videoGrid")) {
    if (!grid || !grid._columns || !grid._cards || grid.offsetParent === null) return;
    const columns = grid._columns;
    const cards = grid._cards;
    detachVideoLinksInline();
    try {
        const gap = parseFloat(getComputedStyle(columns[0]).rowGap) || 0;
        const width = columns[0].getBoundingClientRect().width;

        // Measure: put every card in a hidden, column-width box, read all heights once.
        const measure = document.createElement("div");
        measure.style.cssText = `position:absolute;visibility:hidden;left:0;top:0;width:${width}px;`;
        grid.appendChild(measure);
        cards.forEach(card => measure.appendChild(card));
        const heights = cards.map(card => card.offsetHeight);
        measure.remove();

        // Compute placement without touching the DOM.
        const stacks = columns.map(() => []);
        const bottoms = columns.map(() => 0);
        const stackHeight = (i, h) => bottoms[i] + (stacks[i].length ? gap : 0) + h;
        cards.forEach((_, index) => {
            const h = heights[index];
            let target = 0;
            for (let i = 1; i < columns.length; i++) {
                if (stackHeight(i, h) <= bottoms[0]) { target = i; break; }
            }
            bottoms[target] = stackHeight(target, h);
            stacks[target].push(index);
        });

        // Write: append cards in their final columns.
        columns.forEach((column, i) => column.replaceChildren(...stacks[i].map(index => cards[index])));
    }
    finally { restoreVideoLinksInline(); }
}

// Picks how many masonry columns to use based on current viewport width.
function getGridColumnCount() {
    const width = window.innerWidth;
    const preferred = Number(getSetting("columns"));   // Settings > Grid columns ("auto" = NaN)
    if (preferred && width > 700) return preferred;
    if (width <= 500) return 1;
    if (width <= 700) return 2;
    if (width <= 900) return 3;
    if (width <= 1150) return 4;
    return 5;
}

/* One preview renderer per URL type — keeps createVideoCard/createDetailsRow
   simple and makes it obvious where to add a new type later. */
const PREVIEW_BY_TYPE = {
    image: (url, title, duration, thumbnail) => `
        <div class="video-preview">
            <img class="local-image-preview" src="${url}" alt="${title}" loading="lazy">
            ${thumbnail ? `<img class="video-thumbnail-fallback" src="${thumbnail}" alt="${title}" loading="lazy" style="display:none;">` : ""}
            ${thumbnail ? `<div class="thumbnail-error" style="display:none;">Thumbnail unavailable</div>` : ""}
        </div>`,
    video: (url, title, duration, thumbnail) => `
        <div class="video-preview local-video-preview${thumbnail ? " has-thumbnail" : ""}">
            <video preload="metadata" muted playsinline src="${url}" ${duration ? 'data-has-duration="true"' : ""}></video>
            ${thumbnail ? `<img class="video-thumbnail-fallback" src="${thumbnail}" alt="${title}" loading="lazy">` : ""}
            ${thumbnail ? `<div class="thumbnail-error" style="display:none;">Thumbnail unavailable</div>` : ""}
        </div>`,
    external: (url, title, duration, thumbnail) => thumbnail
        ? `
            <img class="external-thumbnail" src="${thumbnail}" alt="${title}" loading="lazy">
            <div class="thumbnail-error" style="display:none;">Thumbnail unavailable</div>
            <span class="external-badge" title="Opens in a new tab">🔗</span>
        `
        : `
            <div class="external-preview">
                <span class="external-icon">🔗</span>
                <span class="external-label">Open link</span>
            </div>
        `,
    broken: (url, title, duration, thumbnail) => thumbnail
        ? `<img class="missing-file-thumbnail" src="${thumbnail}" alt="${title}" loading="lazy"><div class="thumbnail-error" style="display:none;">Thumbnail unavailable</div>`
        : `
            <div class="external-preview broken">
                <span class="external-icon">⚠️</span>
                <span class="external-label">File not found</span>
            </div>
        `
};

// ======== VIDEO CARDS ============================
function createVideoCard(video) {
    const card = document.createElement("article");
    card.className = "video-card";
    card.dataset.videoKey = String(video.id);

    const duration = video.duration || "";
    const url = escapeHTML(video.local);
    const title = escapeHTML(video.title);
    const thumbnail = escapeHTML(video.thumbnail);
    const type = getUrlType(video.local);

    card.innerHTML = `
        ${PREVIEW_BY_TYPE[type](url, title, duration, thumbnail)}
        ${video.isNewFile ? '<div class="new-badge" title="Not yet in the database">🆕 New</div>' : ""}
        <div class="duration-badge"${duration ? "" : ' style="display:none;"'}><span class="card-meta-icon" aria-hidden="true">◷</span><span>${escapeHTML(duration)}</span></div>
        ${video.views ? `<div class="card-views"><span class="card-meta-icon" aria-hidden="true">◉</span><span>${escapeHTML(video.views.toLocaleString())} K</span></div>` : ""}
        ${favButtonHTML(video)}
        <div class="card-overlay">
            <div class="card-title" title="Open video details">${title}</div>
        </div>
    `;

    if (type === "video") {
        const videoElement = card.querySelector("video");
        const thumbnailFallback = card.querySelector(".video-thumbnail-fallback");
        if (videoElement) {
            videoElement.muted = true;
            videoElement.playsInline = true;
            videoElement.preload = "auto";
            videoElement.addEventListener("error", () => {
                videoElement.dataset.previewError = "true";
                if (thumbnailFallback) {
                    videoElement.style.opacity = "0";
                    thumbnailFallback.style.opacity = "1";
                }
            }, { once: true });
            if (thumbnailFallback) {
                videoElement.style.opacity = "0";
                thumbnailFallback.style.opacity = "1";
            } else {
                // Without a thumbnail, keep the local video visible instead of
                // hiding it and leaving a black card before/after hover.
                videoElement.style.opacity = "1";
            }
            if (!duration) {
                loadVideoDuration(videoElement, card.querySelector(".duration-badge"));
            }
        }
    }

    // If a local image/file path is missing, show the stored thumbnail instead.
    if (type === "image" && !/^https?:\/\//i.test(video.local)) {
        const imageElement = card.querySelector(".local-image-preview");
        const thumbnailFallback = card.querySelector(".video-thumbnail-fallback");
        if (imageElement) {
            imageElement.addEventListener("error", () => {
                imageElement.style.display = "none";
                if (thumbnailFallback) thumbnailFallback.style.display = "block";
            }, { once: true });
        }
    }

    // Any thumbnail URL can fail because it is invalid, unavailable, blocked, or no longer exists.
    // Replace the broken image with a clear message instead of showing the browser broken-image icon.
    card.querySelectorAll("img").forEach(img => {
        const isThumbnail = img.classList.contains("video-thumbnail-fallback") ||
            img.classList.contains("external-thumbnail") ||
            img.classList.contains("missing-file-thumbnail");
        if (!isThumbnail) return;
        img.addEventListener("error", () => {
            img.style.display = "none";
            const error = img.parentElement?.querySelector(".thumbnail-error");
            if (error) error.style.display = "flex";
            const preview = img.closest(".local-video-preview");
            if (preview) preview.classList.remove("has-thumbnail");
        }, { once: true });
    });

    // Clicking the card itself opens the playable destination in a new tab.
    // The title is handled separately below so it can open the details popup.
    card.addEventListener("click", () => openVideoFromCard(video));

    card.querySelector(".card-title")?.addEventListener("click", e => {
        e.stopPropagation();
        openVideo(video);
    });

    return card;
}

function setupVideoHover() {
    if (getSetting("hoverPreview") === "off") return;   // Settings > Playback > Hover preview
    document.querySelectorAll(".video-card").forEach(card => {
        const video = card.querySelector("video");
        if (!video) return;

        const thumbnail = card.querySelector(".video-thumbnail-fallback");
        const showPreview = () => {
            if (video.dataset.previewError === "true") return;
            video.style.opacity = "1";
            if (thumbnail) thumbnail.style.opacity = "0";
            video.play().catch(() => {});
        };
        const hidePreview = () => {
            video.pause();
            try { video.currentTime = 0; } catch (e) {}
            if (thumbnail) {
                video.style.opacity = "0";
                thumbnail.style.opacity = "1";
            } else {
                video.style.opacity = "1";
            }
        };
        card.addEventListener("mouseenter", showPreview);
        card.addEventListener("mouseleave", hidePreview);
    });
}

