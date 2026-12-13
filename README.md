# SciencePrep

Science-prep learning platform for Nigerian university entrance (UTME/JUPEB):
107-topic curriculum across English, Mathematics, Physics, Chemistry,
Biology and Further Mathematics — lessons, narrated videos, virtual labs,
a 9,000+ question bank, classes/assignments, chat and an AI tutor.

## Layout

- **Web frontend** — repo root (index.html, css/, js/, assets/: labs, images, videos)
- **Backend** — server/ (zero-dependency Node.js HTTP server, JSON store, serves frontend + /api on one port)
- **Mobile app** — mobile/ (Expo / React Native Android app)

## Run locally

Backend + web (port 4180):

    cd server && node server.js

Optional server/.env.local may define GROQ_API_KEY / GEMINI_API_KEY for the
AI tutor features. Never commit secrets or server/data/store.json.

Mobile app:

    cd mobile && npm install && npx expo start

APK builds (Android SDK + Java 17 required) and OTA bundle publishing are
scripted in mobile/build-apk.sh and mobile/src/update.js.
