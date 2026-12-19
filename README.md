# QARAR team hub (standalone, installable)

Files: index.html, style.css, app.js, data.js, config.js, firestore.rules, manifest.json, sw.js, icons

## Try it first (demo mode)
Open index.html in a browser. Pick a name and press "Enter demo". Data stays in that browser only.
(The Install button and the service worker only work from an https link, not from a local file.)

## Go live
1. Firebase console (console.firebase.google.com): Add project, any name.
2. Build > Authentication > Get started > Sign-in method > Email/Password > Enable (leave "Email link" off).
3. Authentication > Users > Add user: create one account per person (email + password you choose). 6 accounts. Give each person their password privately.
4. Authentication > Settings > User actions: turn OFF "Enable create (sign-up)". Now nobody can make a new account.
5. Build > Firestore Database > Create database (production mode, any region).
6. Firestore > Rules: paste firestore.rules, replace the 6 example emails with the real ones, Publish.
7. Project settings > General > Your apps > Web (</>): register an app, copy the firebaseConfig values.
8. In config.js paste them into `firebase: {...}` and put the same 6 emails in `people`.
9. Upload the folder to a GitHub repo, turn on GitHub Pages (Settings > Pages > Deploy from branch).
10. Firebase > Authentication > Settings > Authorized domains > add `YOURNAME.github.io`.
11. Share the GitHub Pages link. Each person signs in with their email and password.

## Install as an app
- Android / Windows Chrome or Edge: press "Install app" in the header, or the install icon in the address bar.
- iPhone (Safari): Share > Add to Home Screen.

Only the emails in firestore.rules can read or write. Only the supervisor email can write comments.
Online status updates about once a minute. "Seen by" appears under your last message once someone opens that chat.
