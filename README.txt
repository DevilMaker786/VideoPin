VideoPin
========

VideoPin runs in the browser and keeps its data in Firebase (Firestore), project videopin-968cc.
Nothing needs to be installed and there is no start file: open the site.

    Live site: https://devilmaker786.github.io/VideoPin/

READING: anyone with the link can browse the library.
EDITING: click "Sign in to edit" (bottom right) and sign in with the owner Google account.
         Add, edit and delete then save straight to Firestore.

DATA IN FIREBASE
----------------
Collection "vp", one document per database:
    videos       videos
    stars        female and male stars
    companies    studios and distributors
    tags         tags
    backups_*    copies made before a "Replace" import

Settings > Data & backup > Export / Import still works: export a JSON backup, import it to restore.
"Merge" adds what is new; "Replace" makes the file the whole database (a backup is kept first).

SECURITY RULES
--------------
firestore.rules in this folder is the rule set. Paste it in the Firebase console under
Firestore Database > Rules, then Publish. It lets everyone read and only the owner's Google
account write.

LIMITS
------
- A Firestore document holds about 1 MB. Large libraries need the data split into several documents.
- Video files are not stored in Firebase. Local paths such as allVideos/clip.mp4 only work on
  the computer that has those files; online playback needs web links.
- The "New" folder scan and the link-preview thumbnails need the old local server, so they are
  not available on the website.

PROJECT LAYOUT
--------------
    *.html    the pages (each one just loads js/load.js)
    js/       the app, loaded in the order listed in js/load.js
        03-local-api.js    reads and writes the Firestore documents (same /api routes as before)
        18b-sign-in-button.js   the sign-in button
    firestore.rules    security rules for the database
    allData/  the older JSON files (kept as a copy; the site no longer reads them)
    style.css
