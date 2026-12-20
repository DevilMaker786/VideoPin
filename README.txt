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
Each database is a collection of documents, one document per record, keyed by its ID:
    videos       one document per video (ID = video title; "_meta" holds nextId)
    stars        one document per star (ID = name)
    companies    one document per studio / distributor (ID = name)
    tags         one document per tag (ID = tag id)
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
    style.css
