VideoPin
========

VideoPin runs in the browser and keeps its data in Firebase (Firestore), project videopin-968cc.
Nothing to install. Open the site:

    https://devilmaker786.github.io/VideoPin/

SIGN IN
-------
Browsing needs the owner's Google sign-in: the site opens the sign-in page first.
Sign in with the owner account (login.html). Sign out is in Settings > Account.

EDITING
-------
Add, edit and delete write straight to Firestore (owner only).

SETTINGS > DATABASES
--------------------
One row each for Videos, Stars, Companies and Tags:
    Replace   import a JSON file and replace that database (a backup is saved first)
    Export    save that database to a JSON file
    Clear     delete every record of that database (a backup is saved first)

FIRESTORE
---------
Each record is one document. Videos are keyed by title (with _meta holding the next number),
stars and companies by name, tags by id. Backups are collections named backups_*.
The security rules are in firestore.rules: publish them in the Firebase console.

LIMITS
------
- A Firestore document holds about 1 MB.
- Video files stay on your computer. Online playback needs web links.
- The "New" folder scan and link-preview thumbnails need a local server and are not available online.

FILES
-----
    *.html               the pages
    js/NN-*.js           the app source (one file per part)
    js/app.bundle.js     the app as one file, built from js/NN-*.js
    build.sh             run it after changing js/ (rebuilds app.bundle.js)
    js/load.js           loads Firebase and the bundle
    firestore.rules      security rules
    style.css            styles
