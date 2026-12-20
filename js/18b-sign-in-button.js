/* Sign-in gate: visitors who are not signed in as the owner are sent to the sign-in page first.
   (The sign-in controls themselves are in the Account card on the Settings page: js/18d-settings-account.js.) */
(function () {
    const OWNER_EMAIL = "bigdaddy697199@gmail.com";
    VideoPinAuth.onChange(user => {
        if (!user || user.email !== OWNER_EMAIL) {
            const here = (location.pathname.split("/").pop() || "index.html");
            location.replace("login.html?next=" + encodeURIComponent(here));
        }
    });
})();
