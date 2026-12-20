/* Small floating button: "Sign in to edit" for visitors, and the signed-in email with a sign-out click for the owner. */
(function () {
    function mount() {
        const button = document.createElement("button");
        button.id = "vp-sign-in";
        button.style.cssText = "position:fixed;right:12px;bottom:12px;z-index:9999;padding:8px 12px;border:1px solid #555;" +
            "border-radius:8px;background:#1b1d22;color:#eee;font:13px system-ui,sans-serif;cursor:pointer;";
        document.body.appendChild(button);
        const show = user => {
            button.textContent = user ? "Signed in: " + (user.email || "") + " (sign out)" : "Sign in to edit";
        };
        button.onclick = () => {
            if (VideoPinAuth.user()) VideoPinAuth.signOut();
            else VideoPinAuth.signIn().catch(error => alert("Sign-in failed: " + error.message));
        };
        VideoPinAuth.onChange(show);
    }
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mount);
    else mount();
})();
