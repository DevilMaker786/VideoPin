/* =====================================================
   ADD / EDIT VIDEO
   Opens/closes and fills the Add/Edit form modal, and
   saves (add, edit) or deletes a video, updating both the
   in-memory `videos` array and the database.
===================================================== */

/* ==================== OPEN / CLOSE MODAL ==================== */
// IDs of every input field in the Add/Edit form — used to clear the form in one loop.
const VIDEO_FORM_FIELDS = [
    "newFemaleStars", "newMaleStars", "newTitle", "newStudio", "newDistributor",
    "newDate", "newDuration", "newViews", "newTags", "newThumbnail",
    "newVideoUrl", "newWebsite", "newUrl1", "newVideoUrl2", "newVideoUrl3", "newVideoUrl4", "newVideoUrl5",
    "newIafd", "newData18", "newUrl6", "newUrl7"
];

/* ==================== THUMBNAIL PREVIEW + FIT / FILL ====================
   The preview box and Fit / Fill buttons match the stars/companies edit pane. The choice is stored
   per video in this browser (same storage as the stars pane, under type "video"). A new video has no
   id yet, so its choice is held here and saved once the video is added. */
let pendingVideoThumbFit = "crop";

// The Fit / Fill choice for the video being edited, or the pending one while adding.
function getVideoThumbFitForForm() {
    return editingVideoId !== null ? getThumbFit("video", editingVideoId) : pendingVideoThumbFit;
}

// Shows the thumbnail URL in the preview box (blank, loading, loaded, or unavailable).
function updateVideoThumbPreview(value) {
    const img = $("vidThumbImg");
    const text = $("vidThumbText");
    if (!img || !text) return;

    const url = normalizeVideoUrl(String(value || "").trim());
    img.style.display = "none";
    text.style.display = "";

    if (!url) {
        img.removeAttribute("src");
        text.textContent = "No thumbnail";
        return;
    }

    text.textContent = "Loading…";
    img.onload = () => { img.style.display = "block"; text.style.display = "none"; };
    img.onerror = () => { img.style.display = "none"; text.textContent = "Thumbnail unavailable"; };
    img.src = url;
}

// Sets the preview's fit and highlights the matching button.
function applyVideoThumbFit(mode) {
    $("vidThumbPreview")?.setAttribute("data-fit", mode);
    document.querySelectorAll("[data-vid-fit]").forEach(button =>
        button.classList.toggle("selected", button.dataset.vidFit === mode));
}

// Fit and Fill: clicking the active one turns it off (back to crop), as in the stars pane.
function handleVideoFitClick(mode) {
    const next = getVideoThumbFitForForm() === mode ? "crop" : mode;
    if (editingVideoId !== null) setThumbFit("video", editingVideoId, next);
    else pendingVideoThumbFit = next;
    applyVideoThumbFit(next);
}

// Wires the Thumbnail field (typing and paste) and the Fit / Fill buttons. Called once at startup.
function initializeVideoThumbPreview() {
    $("newThumbnail")?.addEventListener("input", e => updateVideoThumbPreview(e.target.value));
    $("addVideoModal")?.addEventListener("click", e => {
        const button = e.target.closest("[data-vid-fit]");
        if (button) handleVideoFitClick(button.dataset.vidFit);
    });
}

// Opens the modal in "Add" mode: blank form, no delete button.
function openAddVideoModal() {
    editingVideoId = null;
    clearVideoForm();

    $("addModalTitle").textContent = "Add Video";
    $("saveVideo").textContent = "Add Video";
    $("deleteEditVideo").style.display = "none";
    pendingVideoThumbFit = "crop";
    updateVideoThumbPreview("");
    applyVideoThumbFit("crop");
    $("addVideoModal").classList.add("show");

    setTimeout(() => { $("newTitle")?.focus(); }, 50);
}

// Opens the modal in "Edit" mode: pre-fills every field from the matching video. Also handles a
// "New" folder-scan card (not yet in `videos` — see js/13-new-files.js), opening it as a prefilled Add instead.
function openEditVideoModal(id) {
    let video = videos.find(item => item.id == id);
    const isNewFile = !video;
    if (isNewFile) video = newVideoFiles.find(item => item.id == id);
    if (!video) return;

    editingVideoId = isNewFile ? null : video.id;

    $("newFemaleStars").value = video.femaleStars;
    $("newMaleStars").value = video.maleStars;
    $("newTitle").value = video.title;
    $("newStudio").value = video.studio;
    $("newDistributor").value = video.distributor;
    $("newDuration").value = video.duration;
    $("newViews").value = video.views;
    $("newTags").value = video.tags.join(", ");
    $("newDate").value = video.date;
    $("newThumbnail").value = video.thumbnail;
    $("newVideoUrl").value = video.local;
    $("newWebsite").value = video.website || "";
    $("newUrl1").value = video.url1 || "";
    $("newVideoUrl2").value = video.url2;
    $("newVideoUrl3").value = video.url3;
    $("newVideoUrl4").value = video.url4;
    $("newVideoUrl5").value = video.url5;
    $("newIafd").value = video.iafd;
    $("newData18").value = video.data18;
    $("newUrl6").value = video.url6;
    $("newUrl7").value = video.url7;

    $("addModalTitle").textContent = isNewFile ? "Add Video" : "Edit Video";
    $("saveVideo").textContent = isNewFile ? "Add Video" : "Save Changes";
    $("deleteEditVideo").style.display = isNewFile ? "none" : "block";

    // A folder-scan card has no id yet, so its Fit / Fill choice starts at crop and is saved on Add.
    if (isNewFile) pendingVideoThumbFit = "crop";
    updateVideoThumbPreview(video.thumbnail);
    applyVideoThumbFit(getVideoThumbFitForForm());

    $("addVideoModal").classList.add("show");
}

// Hides the modal and clears the "currently editing" flag.
function closeAddVideoModal() {
    $("addVideoModal")?.classList.remove("show");
    editingVideoId = null;
}

// Empties every form field (Views defaults back to 0).
function clearVideoForm() {
    VIDEO_FORM_FIELDS.forEach(id => {
        if ($(id)) $(id).value = "";
    });
    $("newViews").value = "0";
}

/* ==================== SAVE / DELETE ==================== */
// Reads the form, validates the title, then either updates the video being edited or adds a new one.
async function saveVideoFromForm() {
    const getValue = id => $(id)?.value.trim() || "";

    const title = getValue("newTitle");
    const url = normalizeVideoUrl(getValue("newVideoUrl"));

    if (!title) {
        alert("Please enter a video title.");
        $("newTitle")?.focus();
        return;
    }

    const videoData = {
        femaleStars: getValue("newFemaleStars"),
        maleStars: getValue("newMaleStars"),
        title,
        studio: getValue("newStudio"),
        distributor: getValue("newDistributor"),
        duration: getValue("newDuration"),
        views: parseNumber($("newViews").value),
        tags: parseTags($("newTags").value),
        date: normalizeDate($("newDate").value),
        thumbnail: normalizeVideoUrl(getValue("newThumbnail")),
        local: url,
        iafd: normalizeVideoUrl(getValue("newIafd")),
        data18: normalizeVideoUrl(getValue("newData18")),
        website: normalizeVideoUrl(getValue("newWebsite")),
        url1: normalizeVideoUrl(getValue("newUrl1")),
        url2: normalizeVideoUrl(getValue("newVideoUrl2")),
        url3: normalizeVideoUrl(getValue("newVideoUrl3")),
        url4: normalizeVideoUrl(getValue("newVideoUrl4")),
        url5: normalizeVideoUrl(getValue("newVideoUrl5")),
        url6: normalizeVideoUrl(getValue("newUrl6")),
        url7: normalizeVideoUrl(getValue("newUrl7"))
    };

    /* ===== EDIT EXISTING VIDEO ==================== */
    if (editingVideoId !== null) {
        const index = videos.findIndex(video => video.id == editingVideoId);
        if (index !== -1) videos[index] = { ...videos[index], ...videoData };

        try {
            await saveVideoRecord(videos[index], "Video updated successfully.");
            closeAddVideoModal();
            await loadDatabase();
        } catch (error) {
            console.error("Video update failed:", error);
            alert(`Save failed: ${error.message}`);
        }
        return;
    }

    /* ===== ADD NEW VIDEO ==================== */
    const newVideo = { id: getNextVideoId(), ...videoData };

    try {
        await addVideoRecord(newVideo);
        videos.unshift(newVideo);
        if (pendingVideoThumbFit !== "crop") setThumbFit("video", newVideo.id, pendingVideoThumbFit);
        // If this came from the "New" folder-scan filter, drop it from that list now that it's catalogued.
        if (url) newVideoFiles = newVideoFiles.filter(file => normalizePathForComparison(file.local) !== normalizePathForComparison(url));
        closeAddVideoModal();
        await loadDatabase();
    } catch (error) {
        console.error("Video add failed:", error);
        alert(`Save failed: ${error.message}`);
    }
}

// Picks the next free integer ID (highest existing ID + 1, or 1 if the list is empty).
function getNextVideoId() {
    const ids = videos.map(video => Number(video.id)).filter(Number.isFinite);
    return ids.length ? Math.max(...ids) + 1 : 1;
}

/* ===== DELETE VIDEO ======================= */
// Confirms with the user, then removes the video from `videos` and refreshes everything.
async function deleteVideo(id) {
    const video = videos.find(item => item.id == id);
    if (!video) return;
    if (getSetting("confirmDelete") === "on" && !confirm(`Delete "${video.title}"?`)) return;

    try {
        await deleteVideoRecord(video);
        videos = videos.filter(item => item.id != id);
        closeAddVideoModal();
        await loadDatabase();
    } catch (error) {
        console.error("Video delete failed:", error);
        alert(`Delete failed: ${error.message}`);
    }
}

