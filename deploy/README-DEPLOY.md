# SciencePrep — fresh instabox deployment

This bundle is the complete app (frontend, assets incl. videos/images/labs,
backend, live store with all accounts/questions, and server secrets).
**Transfer it privately only** (instabox dashboard Files download/upload
between your machines) — it contains `server/.env.local` with admin
credentials and API keys. Never upload it to a public URL or git repo.

## Steps on the new instabox

1. Create a new instabox (same omarchy template is fine; pick at least the
   same size you have now if asked).
2. Download `scienceprep-transfer.tar.gz` from the old box's
   `/data/workspace/` via the dashboard Files view, and upload it to the
   new box (e.g. into `/data/workspace/`).
3. In the new box's Terminal:

   ```bash
   cd /data/workspace
   tar xzf scienceprep-transfer.tar.gz
   cd jupeb-prep
   bash deploy/setup-fresh-box.sh
   ```

   The script installs a systemd service (`scienceprep`, restart=always,
   autostart on boot), starts the server on port 4180, and health-checks it.
4. In the new machine's dashboard, **publish port 4180**. Your public URL
   follows the pattern `https://4180-<machine-id>.instabox.tech`.
5. Open the URL and log in with the admin account from
   `server/.env.local`. Smoke-test: home page, a lesson page with its
   live-explanation video, Admin → Question bank, Admin → Lessons.
6. Take a **snapshot** of the new machine once verified — that snapshot is
   your backup. The live database is `server/data/store.json`; uploads are
   in `server/data/uploads/` and `server/data/chat-uploads/`.

## Notes

- Groq (AI refine/tutor/advice) and Gemini (photo vision) keys are already
  in `server/.env.local` (`GROQ_API_KEY`, `GEMINI_API_KEY`), copied from the
  Zandex workspace env. The server reads them from there first — no
  zandex_work folder needed on this machine.
- If the systemd install is unavailable, the script falls back to a
  `nohup` process (log at `/data/tmp/opencode/scienceprep-server.log`) —
  it will not autostart after a stop, so check `curl localhost:4180/api/health`
  after any reboot.
- Keep the old box running until the new URL is verified with real logins.
  After switching, old links (`4180-agrdfcnbfanraepw6h4y6jhh2e.instabox.tech`)
  will stop working when the old box is stopped — update any shared links.
- Disk: the app bundle itself is ~150 MB. Avoid using this box for agent
  scratch work (previews/frames) so the disk stays healthy; snapshot instead
  of accumulating files under /data/tmp.
