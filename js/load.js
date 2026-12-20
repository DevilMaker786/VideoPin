/* Loads every app script in order, so each page needs just one <script src="js/load.js"> tag.
   To add a script: create js/NN-name.js and add its name to this list (keep 17-main.js last). */
(function () {
    const files = [
        "01-config.js",
        "02-utils.js",
        "03-local-api.js",
        "04-templates.js",
        "05-database.js",
        "06-tags-and-filters.js",
        "07-grid-view.js",
        "08-list-view.js",
        "09-video-links-modal.js",
        "10-add-edit-video.js",
        "11-watch-page.js",
        "12-stars-companies.js",
        "12b-link-previews.js",
        "13-new-files.js",
        "14-extras.js",
        "15-pages.js",
        "15b-tags-browse.js",
        "16-settings-page.js",
        "18-sticky-offsets.js",
        "17-main.js"
    ];
    // Version suffix so the browser fetches fresh copies after an update (bump with the page links).
    const version = "20261220a";
    for (const f of files) document.write('<script src="js/' + f + '?v=' + version + '"><\/script>');
})();
