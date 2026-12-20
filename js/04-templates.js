/* =====================================================
   HTML TEMPLATES
   The shared header (with the save notice) and the Add/Edit video modal, injected
   into every page by loadSharedHeader() / loadAddEditVideoModal() in js/17-main.js.
   They live here (not in separate .html files) because pages opened straight from
   disk (file://) are not allowed to fetch() other files.
===================================================== */
/* The VideoPin logo mark. Used by the header logo AND the browser-tab icon (applySiteFavicon),
   so both always show the same image. Change it here only. */
const LOGO_MARK_INNER = `<path class="pin" d="M16 2.8C9.4 2.8 4.1 8 4.1 14.4c0 8 9.3 14.1 11.1 15.2.5.3 1.1.3 1.6 0 1.8-1.1 11.1-7.2 11.1-15.2C27.9 8 22.6 2.8 16 2.8Z"/><circle class="logo-core" cx="16" cy="14.1" r="7.2"/><path class="play" d="M13.8 10.2v7.8l6.1-3.9-6.1-3.9Z"/>`;

const TEMPLATES = {
header: `<header class="header">
    <!-- ==================== LOGO ============================== -->
    <a href="index.html" class="logo" aria-label="VideoPin home">
        <svg class="logo-mark" viewBox="0 0 32 32" aria-hidden="true">${LOGO_MARK_INNER}</svg>
        <span class="logo-wordmark"><span class="logo-video">Video</span><span class="logo-pin-text">Pin</span></span>
    </a>

    <!-- ==================== NAV LINKS ========================== -->
    <nav class="nav-links">
        <a href="index.html" class="nav-link" data-page="home">Home</a>
        <a href="stars.html" class="nav-link" data-page="stars">Stars</a>
        <a href="companies.html" class="nav-link" data-page="companies">Companies</a>
        <a href="tags.html" class="nav-link" data-page="tags">Tags</a>
    </nav>

    <!-- ==================== SEARCH ============================ -->
    <div class="search-container">
        <span class="search-icon">🔍</span>
        <input type="text" id="globalSearch" placeholder="Search videos, stars, studio, tags..." autocomplete="off">
        <button id="clearSearchBtn" class="search-clear" type="button" hidden aria-label="Clear search" title="Clear search">×</button>
    </div>

    <!-- ==================== ICON LINKS (Tags, Settings) ========= -->
    <nav class="header-icons">
        <button id="sidebarAddBtn" class="header-icon-link" type="button" title="Add video" aria-label="Add video"><svg class="header-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M12 8v8M8 12h8"/></svg></button>
        <a href="health.html" class="nav-link header-icon-link" data-page="health" title="Library Health" aria-label="Library Health"><svg class="header-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 12h-4l-3 9L9 3l-3 9H2"/></svg></a>
        <button id="themeToggleBtn" class="theme-toggle header-icon-link" type="button" title="Switch dark / light mode" aria-label="Switch dark or light mode"><svg class="icon-sun" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/></svg><svg class="icon-moon" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg></button>
        <a href="settings.html" id="sidebarSettingsBtn" class="nav-link header-icon-link" data-page="settings" title="Settings" aria-label="Settings"><svg class="header-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg></a>
    </nav>

</header>

<!-- ==================== KEYBOARD SHORTCUTS POPUP ==================== -->
<div id="shortcutsModal" class="modal settings-modal">
    <div class="add-modal-content settings-modal-content">
        <div class="add-modal-header">
            <h2>Keyboard shortcuts</h2>
            <button class="modal-close" type="button" data-close-modal aria-label="Close">×</button>
        </div>
        <div id="shortcutsList" class="shortcuts-list"></div>
    </div>
</div>

    <!-- Save / error notice (shown by showNotice()) -->
    <div id="notice" class="app-notice" style="display:none;">
        <div class="app-notice-content">
            <div>
                <strong>Database</strong>
                <span id="noticeMessage">Changes are saved to the allData folder.</span>
            </div>
            <div class="app-notice-actions">
                <button id="closeNotice" class="close-notice-btn">×</button>
            </div>
        </div>
    </div>
`,

addEditVideoModal: `
<div id="addVideoModal" class="modal">
    <div class="modal-content add-modal-content">

        <!-- ==================== MODAL HEADER ==================== -->
        <div class="add-modal-header">
            <div>
                <div class="add-modal-kicker">VIDEOPIN DATABASE</div>
                <h2 id="addModalTitle">Add Video</h2>
            </div>
            <button id="closeAddModal" class="modal-close" type="button">×</button>
        </div>

        <!-- ==================== MODAL BODY ==================== -->
        <div class="add-modal-body">

            <!-- ==================== BASIC DETAILS ==================== -->
            <section class="form-section">
                <div class="form-grid">
                    <div class="form-group">
                        <label for="newFemaleStars">Female Stars</label>
                        <div class="form-input-row">
                            <input type="text" id="newFemaleStars" autocomplete="off">
                            <button type="button" class="paste-btn" data-paste-target="newFemaleStars" title="Paste from clipboard">📋</button>
                        </div>
                    </div>
                    <div class="form-group">
                        <label for="newMaleStars">Male Stars</label>
                        <div class="form-input-row">
                            <input type="text" id="newMaleStars" autocomplete="off">
                            <button type="button" class="paste-btn" data-paste-target="newMaleStars" title="Paste from clipboard">📋</button>
                        </div>
                    </div>
                </div>
                <div class="form-grid four-column-grid">
                    <div class="form-group span-3">
                        <label for="newTitle">Movie / Video Title <span>*</span></label>
                        <div class="form-input-row">
                            <input type="text" id="newTitle" autocomplete="off" required>
                            <button type="button" class="paste-btn" data-paste-target="newTitle" title="Paste from clipboard">📋</button>
                        </div>
                    </div>
                    <div class="form-group">
                        <label for="newDate">Date</label>
                        <div class="form-input-row">
                            <input type="date" id="newDate">
                        </div>
                    </div>
                </div>
                <div class="form-grid four-column-grid">
                    <div class="form-group">
                        <label for="newStudio">Studio</label>
                        <div class="form-input-row">
                            <input type="text" id="newStudio" autocomplete="off">
                            <button type="button" class="paste-btn" data-paste-target="newStudio" title="Paste from clipboard">📋</button>
                        </div>
                    </div>
                    <div class="form-group">
                        <label for="newDistributor">Distributor</label>
                        <div class="form-input-row">
                            <input type="text" id="newDistributor" autocomplete="off">
                            <button type="button" class="paste-btn" data-paste-target="newDistributor" title="Paste from clipboard">📋</button>
                        </div>
                    </div>
                    <div class="form-group">
                        <label for="newDuration">Duration</label>
                        <div class="form-input-row">
                            <input type="text" id="newDuration" placeholder="e.g. 12:30" autocomplete="off">
                        </div>
                    </div>
                    <div class="form-group">
                        <label for="newViews">Views</label>
                        <div class="form-input-row">
                            <input type="number" id="newViews" min="0" value="0">
                            <button type="button" class="paste-btn" data-paste-target="newViews" title="Paste from clipboard">📋</button>
                        </div>
                    </div>
                </div>
                <div class="form-grid">
                    <div class="form-group full-width">
                        <label for="newTags">Tags</label>
                        <div class="form-input-row">
                            <input type="text" id="newTags" placeholder="Tag1, Tag2, Tag3" autocomplete="off">
                            <button type="button" class="paste-btn" data-paste-target="newTags" title="Paste from clipboard">📋</button>
                        </div>
                    </div>
                </div>
            </section>

            <!-- ==================== MEDIA ==================== -->
            <section class="form-section">
                <div class="vid-media-layout">
                    <!-- Thumbnail preview + Fit/Fill, the same pane as the stars/companies edit view -->
                    <div class="vid-thumb-col">
                        <span class="vid-thumb-label">Thumbnail preview</span>
                        <div id="vidThumbPreview" class="sc-thumb sc-thumb-wide sc-edit-thumb-preview" data-fit="crop">
                            <img id="vidThumbImg" alt="">
                            <span id="vidThumbText" class="sc-edit-thumb-text">No thumbnail</span>
                        </div>
                        <div class="sc-align-controls vid-fit-controls" title="Thumbnail alignment">
                            <button type="button" class="settings-seg" data-vid-fit="fit" title="Show the whole image inside the thumbnail">Fit</button>
                            <button type="button" class="settings-seg" data-vid-fit="fill" title="Stretch the image to fill the whole thumbnail">Fill</button>
                        </div>
                    </div>
                    <div class="vid-media-fields">
                <div class="form-grid four-column-grid">
                    <div class="form-group">
                        <label for="newThumbnail">Thumbnail</label>
                        <div class="form-input-row">
                            <input type="text" id="newThumbnail" placeholder="Thumbnail image URL" autocomplete="off">
                            <button type="button" class="paste-btn" data-paste-target="newThumbnail" title="Paste from clipboard">📋</button>
                        </div>
                    </div>
                    <div class="form-group">
                        <label for="newVideoUrl">Local</label>
                        <div class="form-input-row">
                            <input type="text" id="newVideoUrl" placeholder="Primary video path or URL" autocomplete="off">
                            <button type="button" class="paste-btn" data-paste-target="newVideoUrl" title="Paste from clipboard">📋</button>
                        </div>
                    </div>
                    <div class="form-group">
                        <label for="newIafd">💃 IAFD</label>
                        <div class="form-input-row">
                            <input type="text" id="newIafd" autocomplete="off">
                            <button type="button" class="paste-btn" data-paste-target="newIafd" title="Paste from clipboard">📋</button>
                        </div>
                    </div>
                    <div class="form-group">
                        <label for="newData18">🔞 DATA 18</label>
                        <div class="form-input-row">
                            <input type="text" id="newData18" autocomplete="off">
                            <button type="button" class="paste-btn" data-paste-target="newData18" title="Paste from clipboard">📋</button>
                        </div>
                    </div>
                </div>

                <div class="form-grid four-column-grid">
                    <div class="form-group">
                        <label for="newWebsite">Website</label>
                        <div class="form-input-row">
                            <input type="text" id="newWebsite" autocomplete="off">
                            <button type="button" class="paste-btn" data-paste-target="newWebsite" title="Paste from clipboard">📋</button>
                        </div>
                    </div>
                    <div class="form-group">
                        <label for="newUrl1">URL 1</label>
                        <div class="form-input-row">
                            <input type="text" id="newUrl1" autocomplete="off">
                            <button type="button" class="paste-btn" data-paste-target="newUrl1" title="Paste from clipboard">📋</button>
                        </div>
                    </div>
                    <div class="form-group">
                        <label for="newVideoUrl2">URL 2</label>
                        <div class="form-input-row">
                            <input type="text" id="newVideoUrl2" autocomplete="off">
                            <button type="button" class="paste-btn" data-paste-target="newVideoUrl2" title="Paste from clipboard">📋</button>
                        </div>
                    </div>
                    <div class="form-group">
                        <label for="newVideoUrl3">URL 3</label>
                        <div class="form-input-row">
                            <input type="text" id="newVideoUrl3" autocomplete="off">
                            <button type="button" class="paste-btn" data-paste-target="newVideoUrl3" title="Paste from clipboard">📋</button>
                        </div>
                    </div>
                </div>

                <div class="form-grid four-column-grid">
                    <div class="form-group">
                        <label for="newVideoUrl4">URL 4</label>
                        <div class="form-input-row">
                            <input type="text" id="newVideoUrl4" autocomplete="off">
                            <button type="button" class="paste-btn" data-paste-target="newVideoUrl4" title="Paste from clipboard">📋</button>
                        </div>
                    </div>
                    <div class="form-group">
                        <label for="newVideoUrl5">URL 5</label>
                        <div class="form-input-row">
                            <input type="text" id="newVideoUrl5" autocomplete="off">
                            <button type="button" class="paste-btn" data-paste-target="newVideoUrl5" title="Paste from clipboard">📋</button>
                        </div>
                    </div>
                    <div class="form-group">
                        <label for="newUrl6">URL 6</label>
                        <div class="form-input-row">
                            <input type="text" id="newUrl6" autocomplete="off">
                            <button type="button" class="paste-btn" data-paste-target="newUrl6" title="Paste from clipboard">📋</button>
                        </div>
                    </div>
                    <div class="form-group">
                        <label for="newUrl7">URL 7</label>
                        <div class="form-input-row">
                            <input type="text" id="newUrl7" autocomplete="off">
                            <button type="button" class="paste-btn" data-paste-target="newUrl7" title="Paste from clipboard">📋</button>
                        </div>
                    </div>
                    </div>
                </div>
            </section>
        </div>

        <!-- ==================== MODAL ACTIONS ==================== -->
        <div class="modal-actions">
            <button id="deleteEditVideo" class="delete-btn" type="button" style="display:none;">Delete</button>
            <div class="modal-actions-right">
                <button id="cancelAddVideo" class="cancel-btn" type="button">Cancel</button>
                <button id="saveVideo" class="save-btn" type="button">Add Video</button>
            </div>
        </div>

    </div>
</div>
`
};
