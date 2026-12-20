/* Floating button: "Sign in to edit" opens the sign-in page; for the signed-in owner it shows the email and signs out. */
(function () {
    const OWNER_EMAIL = "bigdaddy697199@gmail.com";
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
            if (VideoPinAuth.user()) {
                VideoPinAuth.signOut();
            } else {
                const here = (location.pathname.split("/").pop() || "index.html");
                location.href = "login.html?next=" + encodeURIComponent(here);
            }
        };
        VideoPinAuth.onChange(user => {
            show(user);
            // Every page needs the owner's sign-in first: anyone else goes to the sign-in page.
            if (!user || user.email !== OWNER_EMAIL) {
                const here = (location.pathname.split("/").pop() || "index.html");
                location.replace("login.html?next=" + encodeURIComponent(here));
            }
        });
    }
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mount);
    else mount();
})();
