/* Loads every app script in order, so each page needs just one <script src="js/load.js"> tag.
   To add a script: create js/NN-name.js and add its name to this list (keep 17-main.js last). */
/* Loads the Firebase libraries, then the single app bundle (js/app.bundle.js, built by build.sh).
   Editing the app: change js/NN-*.js, then run ./build.sh so the bundle is updated. */
(function () {
    // Firebase libraries load in the background (in order). The app starts at once and waits for them only when it must.
    const base = "https://www.gstatic.com/firebasejs/10.14.1/";
    const sdk = ["firebase-app-compat.js", "firebase-auth-compat.js", "firebase-firestore-compat.js"];
    let left = sdk.length;
    sdk.forEach(file => {
        const script = document.createElement("script");
        script.src = base + file;
        script.async = false;                       // keep the order: app, then auth, then firestore
        script.onload = () => { if (--left === 0) window.dispatchEvent(new Event("vp-firebase-ready")); };
        script.onerror = () => console.error("Could not load " + file);
        document.head.appendChild(script);
    });
    const version = "20261220j";
    document.write('<script src="js/app.bundle.js?v=' + version + '"><\\/script>');
})();
