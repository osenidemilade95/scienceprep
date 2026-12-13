# SciencePrep — Android app (Expo / React Native)

A fresh, complete Expo app (SDK 52-era, plain JavaScript, no TypeScript) for the
SciencePrep server. It mirrors the conventions of the existing ExamPrep NG mobile
app: AsyncStorage session/token storage,
named theme packs with a `ThemeProvider` + `useScreenTheme(colors)` factory,
GitHub-releases update checks, conditional root navigators (auth → onboarding →
main), and bottom tabs with `Ionicons`.

> Code only in this repo state — **no build has been run** (no `eas build`, no
> `expo prebuild`, no emulator). Native modules need a real build/device to verify.

## Stack (pinned in `package.json`)

Expo ~52, React 18.3.1, React Native 0.76.9, `@react-navigation/native` +
`native-stack` + `bottom-tabs` (v6), `@react-native-async-storage/async-storage`
1.24.0, `expo-file-system`, `expo-av`, `react-native-webview`,
`@react-native-community/netinfo`, `expo-notifications`, `expo-application`,
`expo-constants`, `react-native-reanimated` + `react-native-gesture-handler` +
`react-native-screens` + `react-native-safe-area-context`, `react-native-svg`.
No axios — `src/api.js` is a small `fetch` wrapper.

## Run it (dev)

```bash
npm install
npx expo start          # scan the QR code with Expo Go, or press a = Android emulator
```

On the Android **emulator**, the default production server URL works over the
host network. For a locally running server use the dev URL preset in
Profile → Server → **Android emulator dev** (`http://10.0.2.2:4180`).

### Server URL

Default production: `https://4180-agrguryuonps6onean4w2vayai.instabox.tech`
(configurable any time in Profile → Server; stored in AsyncStorage
`scienceprep_server_url`). The full server contract implemented in `src/api.js`
includes auth, profile/progress, presence, catalog, universities, offline
catalog/questions, practice queue, chat threads/teachers, notifications,
push-token registration, suggestions, upgrade requests, classes and assignments.

## Architecture

```
App.js                  providers (GestureHandler/SafeArea/Theme), splash gating,
                        NetInfo offline overlay, update check, presence
src/
  theme.js              4 theme packs + ThemeContext (persisted pack id)
  context.js            AppContext: user/token/login/logout/refreshUser/online
  api.js                fetch wrapper, token, configurable base URL, typed offline errors
  storage.js            session, progress cache (mirror of server shape, debounced sync),
                        catalog/universities/manifest caches, pack metadata, student-mode pref
  offline.js            pack downloaders + local-first question queue (seeded shuffle)
  update.js             GitHub-releases latest check vs Constants version -> Linking.openURL
  notifications.js      push token (best-effort), daily 19:00 reminder (idempotent), Android channel
  markdown.js           PURE parser: AI markdown text -> blocks/segments (node-testable)
  components.js         Logo + Offline illustrations (SVG), buttons, fields, cards, QuestionCard
  components/MarkdownText.js  renders parsed AI text as RN <Text> spans (never HTML/WebView)
  screens/
    SplashIntroScreen.js  Reanimated logo intro, 3 swipeable slides (skipped when logged in)
    LoginScreen.js / SignupScreen.js
    OnboardingScreen.js   university (107, from universities.json) -> course -> subjects incl. extras,
                          exam year / goal / daily target / theme -> PUT /api/me/profile
    HomeScreen.js         welcome, continue card, countdown to 1 July of examYear, streak,
                          daily goal, offline-capable Question of the Day, subject progress
    LearnScreen.js        subjects -> topics
    LessonScreen.js       expo-av video (downloaded file first, else stream), live-explanation
                          video from live-manifest.json, pictures from images manifest,
                          lesson text, exercises with show-answer, mark complete
    PracticeScreen.js     server queue online / local pack unseen-first shuffle offline
    MockScreen.js         20-question timed mock, navigator, submit + review list with
                          Report/ask-AI per question
    LabsScreen.js         WebView labs: local pack file first, else remote asset URL
    ChatScreen.js         AI tutor threads per topic, teacher list with presence, aiError handling
    ClassesScreen.js      my classes, join by code, assignments with Start deep links
                          (completion recorded into progress.assignmentDone)
    ProfileScreen.js      account, theme picker, server URL, offline pack manager,
                          student-mode toggle (staff), upgrade-request card (90-day rule
                          from createdAt, 403/409 handled), suggestions, notifications list,
                          daily reminder toggle, check for updates, logout
scripts/test-markdown.js  node unit test for the markdown parser
assets/                 icon / splash / adaptive-icon / favicon (generated placeholder PNGs:
                        green tile + graduation cap + amber path + "SP")
```

### Navigation

Root native-stack: `SplashIntro` / `Login` / `Signup` when logged out;
`Onboarding` first when the profile has no course/university yet; otherwise
`Main` (bottom tabs **Home, Learn, Practice, Labs, Profile**) plus pushed
`Lesson`, `Mock`, `Chat`, `Classes`, `Onboarding` (edit). Chat is reached from
Home cards and every lesson's "Ask AI / Ask a teacher"; Classes from Home.

### Offline pack design

Catalog: `GET /api/offline/catalog` (`version`, subjects/topics/questionCount,
videos `{topicId,file,poster,sizeBytes}`, labs `{slug,file,sizeBytes}`, fonts).
Downloaded into `documentDirectory/scienceprep-offline/`:

| Pack | Contents |
| --- | --- |
| Questions (per subject) | `GET /api/offline/questions?subjectId=` → `questions/<subjectId>.json` |
| Videos | every `videos/<topic>.mp4` + `<topic>-live.mp4` + `<topic>.jpg` poster (progress per file) |
| Labs & fonts | `labs/<slug>.html` + `fonts/*.woff2` — fonts sit in the sibling `fonts/` folder so relative `../fonts/...` URLs inside lab HTML keep working in the local WebView |
| Everything | all of the above; recorded as one bundle pack |

Sizes from the catalog are shown **before** downloading; deleting a pack removes
its files and frees the space. "Check for pack updates" re-downloads everything
when the catalog `version` changes. Reads are local-first: the lesson player
prefers the downloaded `file://` video, labs prefer the local HTML file, and
practice/mock fall back to a **seeded unseen-first shuffle** of pack questions
(answered ids from local progress; seed includes subject/topic/date so order is
stable within a day but varies day to day).

Progress (`completedTopics`, `answeredQuestions`, `assignmentDone`,
`activityDates`, `lastTopic`) is mirrored locally and PUT to
`/api/me/progress` with a 1.5 s debounce whenever it changes online.

### AI text rendering (markdown)

AI replies (tutor chat, course advice in chat, lesson/question refine
previews in chat, AI explanations in lessons/mocks/practice) arrive as markdown
plain text. `src/components/MarkdownText.js` renders them with a **pure React
Native `<Text>` parser** (`src/markdown.js`) — never `dangerouslySetInnerHTML`,
never a WebView:

- `**bold**` → bold span (`***…***` → bold italic), `` `code` `` → monospace span
- `*italic*` → italic span **only** when the opening `*` is not followed by
  whitespace and the closing `*` is not preceded by whitespace (same line), so
  multiplication like `3 * 4 = 12` stays literal
- `#`/`##`/`###` lines → heading-styled spans (levels capped at 3)
- consecutive `- `/`• ` lines → bullet rows; `1. `/`2) ` lines stay numbered rows
- user-typed messages render as plain text (no parsing of user input)

Verify the parser any time with:

```bash
node scripts/test-markdown.js
```

### Notifications & updates

- Push: permission request + `getExpoPushTokenAsync` + `POST /api/me/push-token`
  are best-effort (physical device + EAS projectId needed for a real token).
- Daily reminder: a recurring 19:00 local notification "Continue where you left
  off" (`scienceprep-daily-1900`), idempotent (always cancels then reschedules),
  toggled in Profile → Notifications.
- App updates: on launch (online, silently offline) the app fetches
  `https://api.github.com/repos/osenidemilade95/scienceprep-app/releases/latest`,
  compares `tag_name` (sans `v`) to `Constants.expoConfig.version`, and if newer
  shows an alert linking to the release asset's `browser_download_url`.

## Building an APK later (not done here)

```bash
npm install -g eas-cli
npx eas login
npx eas init            # writes extra.eas.projectId into app.json — needed for push tokens
npx eas build -p android --profile preview   # internal APK (see eas.json)
```

`eas.json` defines `development` (dev-client APK), `preview` (internal APK) and
`production` (APK, remote credentials) profiles. First build also needs Android
signing credentials (`eas build` will prompt / generate a keystore for preview).

**Needs a real device/build to verify:** notification permission + push token
delivery, large file downloads to `documentDirectory` (storage space, resumable
downloads), `expo-av` playback of downloaded vs streamed video, WebView labs
offline, and the Reanimated splash animation. Everything else is plain JS and
syntax-checked in node (see below).

## Release process (for the updater)

The GitHub repo **does not exist yet** — create it, then:

1. Create `osenidemilade95/scienceprep-app` (public, so the releases API works unauthenticated).
2. Bump `version` in `package.json` **and** `app.json` (keep them in sync —
   the updater compares against `Constants.expoConfig.version`), and bump
   `android.versionCode`.
3. `npx eas build -p android --profile preview` (or production) → download the APK.
4. Create a GitHub release with tag `v<version>` (e.g. `v1.0.1`) and attach the
   APK asset named **`SciencePrep-latest.apk`** (the updater prefers that exact
   name, then any `.apk`). Release notes appear in the in-app update alert.
5. Older installs will prompt on next launch and open the asset download URL.

## Verification done for this codebase (no build run)

- `node scripts/test-markdown.js` — parser unit tests (bold/italic segments,
  `3 * 4 = 12` stays literal, headings/bullets/numbered/code).
- `node --check` on every non-JSX `.js` file; JSX files syntax-parsed with
  `@babel/parser` (node's checker cannot parse JSX).
- `app.json` / `package.json` / `eas.json` validated as JSON; imports checked
  against pinned dependencies; no absolute local paths in source.
