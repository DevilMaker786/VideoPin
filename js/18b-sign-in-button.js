/* Sign-in gate. The owner flag saved on sign-in lets pages decide at once, without waiting for Firebase.
   Firebase then confirms the session: anyone who is not the owner goes to the sign-in page. */
(function () {
    const OWNER_EMAIL = "bigdaddy697199@gmail.com";
    const FLAG = "vp-owner";
    const goLogin = () => {
        const here = (location.pathname.split("/").pop() || "index.html");
        location.replace("login.html?next=" + encodeURIComponent(here));
    };
    if (localStorage.getItem(FLAG) !== "1") { goLogin(); return; }
    VideoPinAuth.onChange(user => {
        if (user && user.email === OWNER_EMAIL) localStorage.setItem(FLAG, "1");
        else { localStorage.removeItem(FLAG); goLogin(); }
    });
})();
