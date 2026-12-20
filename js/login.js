/* Sign-in page: Google sign-in for the owner account only, then back to the page the visitor came from. */
(function () {
    const FIREBASE_CONFIG = {
        apiKey: "AIzaSyBZkqMlHv11l-sNepiRTYWKCz-TdBqYtl8",
        authDomain: "videopin-968cc.firebaseapp.com",
        projectId: "videopin-968cc",
        storageBucket: "videopin-968cc.firebasestorage.app",
        messagingSenderId: "728839739481",
        appId: "1:728839739481:web:a6e9cabc6b41ca5d113948"
    };
    const OWNER_EMAIL = "bigdaddy697199@gmail.com";

    // Only a plain page name in this folder is allowed (e.g. stars.html?x=1), so the sign-in page cannot send people elsewhere.
    const safeNext = value => (value && /^[A-Za-z0-9_-]+\.html(\?[A-Za-z0-9_=&%.-]*)?$/.test(value)) ? value : "index.html";
    const next = safeNext(new URLSearchParams(location.search).get("next"));

    firebase.initializeApp(FIREBASE_CONFIG);
    const auth = firebase.auth();
    const $ = id => document.getElementById(id);
    const statusEl = $("status"), signInBtn = $("signInBtn"), signOutBtn = $("signOutBtn"), continueBtn = $("continueBtn");

    let sentBack = false;
    function show(user) {
        if (user && user.email === OWNER_EMAIL) localStorage.setItem("vp-owner", "1");
        else localStorage.removeItem("vp-owner");
        if (user && user.email === OWNER_EMAIL && !sentBack) { sentBack = true; location.replace(next); return; }
        if (!user) {
            statusEl.textContent = "You are not signed in.";
            signInBtn.hidden = false; signOutBtn.hidden = true; continueBtn.hidden = true;
        } else if (user.email === OWNER_EMAIL) {
            statusEl.textContent = "Signed in as " + user.email + ".";
            signInBtn.hidden = true; signOutBtn.hidden = false; continueBtn.hidden = false;
            continueBtn.href = next;
        } else {
            statusEl.textContent = "The account " + user.email + " cannot edit VideoPin. Sign in with the owner account.";
            signInBtn.hidden = true; signOutBtn.hidden = false; continueBtn.hidden = true;
        }
    }

    signInBtn.onclick = () => {
        signInBtn.disabled = true;
        auth.signInWithPopup(new firebase.auth.GoogleAuthProvider())
            .then(result => {
                if (result.user && result.user.email === OWNER_EMAIL) location.replace(next);
                else show(result.user);
            })
            .catch(error => { statusEl.textContent = "Sign-in failed: " + error.message; })
            .finally(() => { signInBtn.disabled = false; });
    };
    signOutBtn.onclick = () => auth.signOut();
    auth.onAuthStateChanged(show);
})();
