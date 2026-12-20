/* Loads every app script in order, so each page needs just one <script src="js/load.js"> tag.
   To add a script: create js/NN-name.js and add its name to this list (keep 17-main.js last). */
/* Loads the Firebase libraries, then the single app bundle (js/app.bundle.js, built by build.sh).
   Editing the app: change js/NN-*.js, then run ./build.sh so the bundle is updated. */
(function () {
    // Firebase SDK (Firestore + Google sign-in), loaded before the app.
    const firebaseSdk = ["firebase-app-compat.js", "firebase-auth-compat.js", "firebase-firestore-compat.js"];
    for (const f of firebaseSdk) document.write('<script src="https://www.gstatic.com/firebasejs/10.14.1/' + f + '"><\/script>');
    const version = "20261220i";
    document.write('<script src="js/app.bundle.js?v=' + version + '"><\/script>');
})();
