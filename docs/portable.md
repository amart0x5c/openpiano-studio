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

Keep the version in both package files and [release notes](../RELEASE.md) consistent. [Windows CI](../.github/workflows/windows.yml) checks branches and pull requests. A pushed tag matching the package version, such as `v1.0.0`, also builds the portable ZIP and creates a **draft** with checksums after the tests pass. The maintainer verifies the actual draft files and publishes manually. Independent builds can have different hashes. Compare each archive against its own checksum.

## Planned updater for 1.1

This is a design for a later release. Version 1.0.0 updates manually.

1. On startup query the latest published stable GitHub release, with a timeout, cached results and a switch to disable checks. Never send workspace paths or score data. Compare semantic versions. About shows checking, current, available or unavailable, with a retry action. Dismissing the unobtrusive banner hides that version until the next manual check.
2. Wait for the user to approve a download. Show the version, size and release notes. Verify signed metadata with an embedded verification key before using release URLs. Validate platform, version, target paths, sizes and SHA-256. The current `components.json` records files for packaging and does not authenticate downloads.
3. Publish separately versioned app and component archives. Reuse unchanged verified components and optional models. Stage required downloads under the app folder, check space and support retries. Reject path traversal, links and collisions with user data. Save state and wait for consent to restart.
4. After exit, a small helper swaps the staged files and keeps the previous version until a successful launch. A transaction journal lets the next launch recover from interrupted replacement. Never overwrite the workspace, pointer, settings or downloads.
5. At launch, also after a manual update, compare the workspace schema with the supported version. For unchanged schemas, skip backup and migration. Before a required migration, lock the workspace and create a verified backup **inside that workspace**. Apply ordered steps on a copy. Commit the new schema only after validation. On failure, restore the matching application and workspace together. Refuse writes to a newer schema.
6. Test an unchanged-data patch from 1.1.0 to 1.1.1, internal and external workspaces, migration and rollback, offline mode, corrupt packages, insufficient space and interrupted restarts. Check that no model is downloaded again and the patch creates no workspace backup when the schema is unchanged.
