/* When the background refresh finds newer data than the saved copy, redraw the page with it. */
window.addEventListener("vp-data-updated", () => {
    if (typeof loadDatabase === "function") loadDatabase();
});
