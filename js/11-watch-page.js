/* =====================================================
   WATCH PAGE (watch.html)
   Dedicated player + details page for local PC videos that
   can't be safely embedded as an inline preview. Reads the
   video to play from the "?src=" URL parameter.
===================================================== */

// Runs only on watch.html: reads "?src=" from the URL, finds the matching video, and renders it (or a not-found message).
function initializeWatchPage() {
    const page = $("watchPage");
    if (!page) return;

    const params = new URLSearchParams(window.location.search);
    const src = params.get("src");
    const video = videos.find(item => item.local === src);

    if (!video || !isLocalVideo(video)) {
        showWatchNotFound();
        return;
    }

    renderWatchPage(video);
}

// Fills in the player, title, meta info, and description for the video being watched.
function renderWatchPage(video) {
    const player = $("watchPlayer");

    if (player) {
        player.src = video.local;
        player.loop = getSetting("loop") === "on";                      // Settings > Playback
        player.defaultPlaybackRate = player.playbackRate = Number(getSetting("speed")) || 1;
        if (getSetting("autoplay") !== "off") player.play().catch(() => {});
    }

    if ($("watchTitle")) $("watchTitle").textContent = video.title;

    if ($("watchMeta")) {
        $("watchMeta").innerHTML = `
            ${video.duration ? `<span class="watch-meta-item">⏱️ ${escapeHTML(video.duration)}</span>` : ""}
            ${video.views ? `<span class="watch-meta-item">👁️ ${video.views.toLocaleString()} K Views</span>` : ""}
        `;
    }

    if ($("watchDescription")) {
        $("watchDescription").innerHTML = `
            ${video.femaleStars ? `
                <div class="watch-info-row">
                    <span class="watch-info-icon">♀️</span>
                    <span>${escapeHTML(video.femaleStars)}</span>
                </div>
            ` : ""}

            ${video.maleStars ? `
                <div class="watch-info-row">
                    <span class="watch-info-icon">♂️</span>
                    <span>${escapeHTML(video.maleStars)}</span>
                </div>
            ` : ""}

            ${video.studio ? `
                <div class="watch-info-row">
                    <span class="watch-info-icon">🎙️</span>
                    <span>${escapeHTML(video.studio)}</span>
                </div>
            ` : ""}

            ${video.distributor ? `
                <div class="watch-info-row">
                    <span class="watch-info-icon">🤝</span>
                    <span>${escapeHTML(video.distributor)}</span>
                </div>
            ` : ""}
        `;
    }

    if ($("watchTags")) {
        $("watchTags").innerHTML = getDisplayTags(video)
            .map(tag => `<span class="modal-tag">${escapeHTML(tag)}</span>`)
            .join("");
    }

    document.title = video.title ? `${video.title} · VideoPin` : "VideoPin";
}

// Shown when the "src" URL param doesn't match any known local video.
function showWatchNotFound() {
    const page = $("watchPage");
    if (!page) return;

    page.innerHTML = `<div class="empty-message watch-not-found">Video not found.</div>`;
}

