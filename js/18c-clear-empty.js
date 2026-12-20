/* Clear-empty button on the home toolbar: rewrites every database without its empty fields (owner only). */
(function () {
    function mount() {
        const button = document.getElementById("clearEmptyBtn");
        if (!button) return;
        button.onclick = async () => {
            if (!VideoPinAuth.user()) { alert("Sign in to edit first (bottom right)."); return; }
            if (!confirm("Remove empty fields from every record in the database?")) return;
            try {
                const response = await fetch("/api/clear-empty", { method: "POST" });
                const payload = await response.json().catch(() => ({}));
                if (!response.ok) throw new Error(payload.error || "HTTP " + response.status);
                location.reload();
            } catch (error) {
                alert("Could not clear empty fields: " + error.message);
            }
        };
    }
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mount);
    else mount();
})();
