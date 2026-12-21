# Windows portable builds

[Українська](uk/portable.md) · [Architecture](README.md) · [Testing](testing.md)

## Installing and replacing the app

Extract the Windows x64 ZIP into a writable folder. Launch `OpenPianoStudio.exe` from that folder. A clean installation can read scores, play the piano and guide practice offline. The components needed for these features ship with the application.

| Folder or file | Contents |
| --- | --- |
| `Data/` | Library, imported scores, exercises and progress. The default workspace. |
| `workspace.json` | Location of a chosen workspace. Changing folders opens the other workspace and leaves existing files in place. |
| `Models/` | Optional AI downloads. Keep them to avoid downloading them again. |
| `Runtime/` | Preferences, session and encrypted provider keys. A key may require re-entry under a different Windows account. |
| `Components/` | Recognition, fingering and local AI runtime. |
| `resources/`, `locales/`, `Licenses/` | Application, translations and third-party notices. |
| `Temp/`, `Logs/` | Temporary files and diagnostics. |

**Manual update in 1.0.0.** Close the app. Back up the folder and any external workspace. Extract the new ZIP into a separate folder. Copy `Data/`, `Runtime/`, `Models/` and `workspace.json` if present into the new folder. Verify your library and settings before removing the old copy. Never share a folder you have used as a release ZIP.

## Building from source

Use 64-bit Windows, PowerShell, Git, Node.js 26 with npm and Python 3.11 x64. The Windows workflow targets Node.js 26.14.0 and Python 3.11.9. These tools and internet access are needed on the build machine. Start at the repository root with a clean checkout. Run commands in order and stop on error.

~~~powershell
npm ci
node node_modules/electron/install.js
npm test
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r engine/constraints.txt -r engine/requirements.txt
.\.venv\Scripts\homr.exe --init
.\engine\build.ps1
npm run portable -- --stage
.\.venv\Scripts\python.exe -c "from PIL import Image; Image.open('assets/demo/piano.png').convert('RGB').save('.studio/scan.pdf',resolution=300.0,quality=95)"
node tests/smoke.mjs --stage --scan
.\.venv\Scripts\python.exe -B scripts/archive.py --stage
~~~

Use `npm run dev` for live changes. Run `npm run prepare:ai` to enable the local AI runtime in development. The [worker build](../engine/build.ps1) prepares the fingering models and packages Python. The [packager](../scripts/portable.mjs) fetches the pinned llama.cpp distribution, notices and source archives. Development data stays in `.studio/`.

Omit `-- --stage` from `npm run portable` for an unpacked working copy in `release/OpenPianoStudio/`. The staged build goes to `.studio/stage/OpenPianoStudio/`. The [archiver](../scripts/archive.py) checks the manifest and writes the application ZIP and `SHA256SUMS.txt` to `release/`. Extract that ZIP in a fresh folder and test before distribution.

## Release process

Keep the version in both package files and [release notes](../RELEASE.md) consistent. [Windows CI](../.github/workflows/windows.yml) checks branches and pull requests. A pushed tag matching the package version, such as `v1.1.0`, also builds the portable ZIP and creates a **draft** with checksums after the tests pass. The maintainer verifies the actual draft files and publishes manually. Independent builds can have different hashes. Compare each archive against its own checksum.

## In-app updates from 1.1.0

Use **Settings → About** to check manually or disable startup checks. The app checks the latest stable GitHub release in the background. Only release metadata and the file index are retrieved during a check. No music, library paths or model information is sent. Connection failures appear here and do not interrupt practice.

From 1.2.0, an update notice appears above **Settings** in the sidebar. Select it to review the release in **About**. In the collapsed sidebar, hover over the arrow or focus it with the keyboard to reveal the close button. Dismissing the notice hides it for that version across restarts and manual checks. The update remains available in **About**. A newer release can show a new notice.

Review the notes and download size, choose **Download**, then **Restart and update** when ready. The app compares installed files with the latest release directly, including after several skipped releases. Unchanged files and downloaded models stay in place. Retry reuses verified parts in `Updates/`. Update preferences and the last dismissed version are in `Runtime/updates.json`.

The release build runs `scripts/update-index.py` as part of packaging. Publish **OpenPianoStudio-update.json** alongside the matching ZIP and SHA256SUMS.txt. If you replace the ZIP, regenerate the index. The updater checks the index against the SHA-256 reported by the GitHub API and reads only the necessary ZIP ranges. It rejects invalid paths, wrong ranges and mismatched file hashes. This relies on the GitHub repository and HTTPS. A compromised publisher can replace both files. If a network blocks byte ranges, use the manual procedure above.

A helper runs in Electron’s Node mode after the app exits. It backs up changed files under `Updates/previous/`, journals replacements and waits for the new interface to start. If startup fails, it restores the previous version. Preserve the Updates folder during recovery.

The original workspace has schema 1. The workspace format is unchanged through 1.2.0. These updates skip workspace migration and backup. Add ordered migrations in `src/main/update/workspace.ts` only for actual data changes. Before opening the workspace, migrations lock it, work on a verified copy of Library and Progress and retain the originals in `Backups/` inside that workspace. Newer schemas are rejected.
