VideoPin
========

START
-----
Install Node.js once (https://nodejs.org, nothing else to install), then double-click  start.bat
and the browser opens VideoPin at http://localhost:3000. Keep the black window open while you use it.
server.js saves every add / edit / delete straight into the allData/ files: no folder permission
prompts, nothing stored in the browser.
(If you open index.html directly without the server, it still works the old way and asks you to
choose the allData folder.)

WHERE YOUR DATA IS
------------------
Every database is a JSON file in the  allData/  folder next to index.html:
    videos.json  stars.json (female and male)  companies.json (studios and distributors)  tags.json
    backups/<time>/   copies made automatically before a "Replace" import

With start.bat the server writes these files itself. If you already have JSON files from an older
version, put them in allData/ (same file names): they are used as they are. Missing files are created
empty and existing files are never touched.

BACK UP: copy the allData/ folder, or use Settings > Data & backup > Export > All databases.
To share the project, leave allData/ out.

IMPORT / EXPORT
---------------
Settings > Data & backup has one row per database with Export and Import.
  Merge    adds what is new and keeps everything you already have
  Replace  makes the file the whole database (current data is copied to allData/backups first)
Settings > Data & backup also exports and imports the tags (tags.json).

FOLDERS
-------
Put your files beside index.html (folders called videos and data from an older version are
renamed automatically the first time you start the server, and the paths stored in your databases
are updated; a backup of the old files goes to allData/backups):
    allVideos/   local video files (referenced as allVideos/clip.mp4)
The "New" filters scan these folders automatically (no prompt when running start.bat).

PROJECT LAYOUT
--------------
    *.html   the pages (each one just loads js/load.js)
    allData/ your databases (JSON files)
    js/      the app, loaded in the order listed in js/load.js
        03-local-api.js    reads and writes the allData/ files (replaces the old Node server)
        04-templates.js    the shared header and the Add/Edit video modal
    server.js, start.bat   the local server (saves allData/ files directly)
    style.css
