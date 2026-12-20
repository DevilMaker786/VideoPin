/* Account card at the top of the Settings page: who is signed in, with Sign in / Sign out. */
(function () {
    function mount() {
        const anchor = document.getElementById("sp-appearance");
        if (!anchor || !window.VideoPinAuth) return;
        const card = document.createElement("section");
        card.className = "sp-card";
        card.id = "sp-account";
        card.innerHTML =
            '<h2 class="sp-card-title">Account</h2>' +
            '<div class="sp-row"><div class="sp-row-text">' +
            '<div class="settings-name" id="spAccountName">Checking sign-in...</div>' +
            '<div class="sp-desc">Only the owner account can add and edit.</div>' +
            '</div><div><button type="button" class="settings-seg" id="spAccountBtn">...</button></div></div>';
        anchor.parentElement.insertBefore(card, anchor);
        const name = card.querySelector("#spAccountName");
        const button = card.querySelector("#spAccountBtn");
        VideoPinAuth.onChange(user => {
            name.textContent = user ? "Signed in: " + (user.email || "") : "Not signed in";
            button.textContent = user ? "Sign out" : "Sign in";
            button.onclick = () => {
                if (user) VideoPinAuth.signOut();
                else location.href = "login.html?next=settings.html";
            };
        });
    }
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mount);
    else mount();
})();
