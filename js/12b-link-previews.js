/* =====================================================
   LINK BUTTONS (star / company details panel)
   Each button shows only the site's name, taken from the link:
   "IAFD" for iafd.com, "Data18" for data18.com (no "www", no ".com").
   Text only: the page's image is not shown on link buttons.
===================================================== */

// Sites whose name is written in a special way on the button.
const LINK_SITE_NAMES = { iafd: "IAFD" };

const LINK_PREVIEW_CACHE = new Map();   // url -> Promise of { title, image } or null

function fetchLinkPreview(url) {
    if (!LINK_PREVIEW_CACHE.has(url)) {
        const request = fetch(`/__vp/link-preview?url=${encodeURIComponent(url)}`)
            .then(response => (response.ok ? response.json() : null))
            .then(data => (data?.ok ? data : null))
            .catch(() => null);
        LINK_PREVIEW_CACHE.set(url, request);
    }
    return LINK_PREVIEW_CACHE.get(url);
}

// The site's name for the button: "iafd.com" -> "IAFD", "data18.com" -> "Data18", "www.pornhub.com" -> "Pornhub".
function linkSiteName(url) {
    let host;
    try { host = new URL(url).hostname.toLowerCase(); }
    catch { return url; }
    const parts = host.split(".").filter(part => part && part !== "www");
    const name = parts.length >= 2 ? parts[parts.length - 2] : (parts[0] || host);
    return LINK_SITE_NAMES[name] || name.charAt(0).toUpperCase() + name.slice(1);
}

// One link button. The text is filled in later by hydrateLinkPreviews.
function linkPreviewButtonHTML(url) {
    return `
        <button type="button" class="sc-detail-link" data-sc-link="${escapeHTML(url)}"
                title="${escapeHTML(url)}">
            <span class="sc-detail-link-text">${escapeHTML(linkSiteName(url))}</span>
        </button>`;
}

// Fills every link button inside `container` with the page title (and image, when the page has one).
function hydrateLinkPreviews(container) {
    if (!container) return;
    container.querySelectorAll(".sc-detail-link[data-sc-link]").forEach(button => {
        const url = button.dataset.scLink;
        fetchLinkPreview(url).then(preview => {
            if (!preview || !button.isConnected) return;

            // The button keeps the site name; the page title only goes in the tooltip.
            if (preview.title) button.title = `${preview.title}\n${url}`;

        });
    });
}
