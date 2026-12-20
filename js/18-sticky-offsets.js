/* Keeps sticky offsets in step with the real heights of the fixed header and of the
   sticky filter bar + toolbar group, so the table header and the first row of cards
   are never covered by the bars. Sets three CSS variables on <html>:
     --header-real  height of the fixed header
     --bars-top     where the sticky bar group sticks (= header height)
     --bars-bottom  where things stuck below the bar group should stick */
(function () {
    const root = document.documentElement;
    let barsEl = null;
    let observer = null;

    function measure() {
        const header = document.querySelector(".header");
        const headerH = header ? Math.ceil(header.getBoundingClientRect().height) : 47;
        barsEl = document.querySelector(".sticky-bars");
        const barsH = barsEl ? Math.ceil(barsEl.getBoundingClientRect().height) : 0;
        root.style.setProperty("--header-real", headerH + "px");
        root.style.setProperty("--bars-top", headerH + "px");
        root.style.setProperty("--bars-bottom", (headerH + barsH) + "px");
    }

    function watchBars() {
        if (!window.ResizeObserver) return;
        if (observer) observer.disconnect();
        observer = new ResizeObserver(measure);
        const header = document.querySelector(".header");
        if (header) observer.observe(header);
        const bars = document.querySelector(".sticky-bars");
        if (bars) observer.observe(bars);
    }

    function refresh() {
        measure();
        watchBars();
    }

    window.addEventListener("resize", measure);
    window.addEventListener("load", refresh);
    document.addEventListener("DOMContentLoaded", refresh);
    // Bars and tables are injected by scripts after load, so re-measure when the DOM changes.
    const mo = new MutationObserver(() => { measure(); watchBars(); });
    mo.observe(document.body || document.documentElement, { childList: true, subtree: false });
    measure();
})();
