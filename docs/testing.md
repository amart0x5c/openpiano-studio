# Testing and example scores

[Українська](uk/testing.md) · [Developer guide](README.md)

Run `npm test` and `npm run build` from the repository root. The [portable build guide](portable.md) adds desktop and recognition checks. Use the packaged build for release testing. Electron smoke tests launch a separate profile and turn off AI downloads.

## Test material

- [First Light](../assets/demo/reference.musicxml) is an original two-staff exercise with 12 measures and 96 notes. The [rendered page](../assets/demo/piano.png) was produced with Verovio and resvg. Compare imported notes with the XML, including pitches, staff, onset and duration.
- The README recording uses the opening of Beethoven’s *Für Elise*, WoO 59. [Mutopia edition 931](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=931), typeset by Stelios Samelis after Breitkopf & Härtel (1888), is marked public domain. Checked on 2026-12-21 against the [reuse policy](https://www.mutopiaproject.org/legal.html). The example uses a short MusicXML transcription for playback. It does not measure recognition quality.
- Use original exercises or an explicitly cleared edition. Check the composition, arrangement, engraving and recording separately. Record the source, revision, author, terms and any changes here before adding a fixture. Keep personal scores and everything derived from them in the ignored `local-tests/` folder. Never send them to external services or include them in Git, CI, public bug reports, demos or packages.

## Coverage

Use [score tests](../tests/score.test.ts) and [selection tests](../tests/selection.mjs) for voices, ties, tuplets, pauses, accidentals and fingering. Test multi-page imports, hand changes and chords. For a reported error, create an independent small score with the same musical difficulty. Compare the original page, parsed events, engraving and audible playback separately.

Use `node tests/smoke.mjs --stage --scan` to exercise the portable app. It imports a PNG and a PDF if `.studio/scan.pdf` exists, otherwise two PNG pages. Create a repeatable PDF with the command in the [build guide](portable.md). A successful import of a clean exercise does not establish accuracy for photographs or dense polyphony.

Check both languages, narrow windows, AI disabled, optional provider failures and preservation of user data. For audio and timing changes, also test a real MIDI device and an acoustic instrument. Report which devices, build, inputs and conditions you actually used.

## 1.0.0 checks

On Windows x64 with Electron 45.8.2, Node.js 26.14.0 and Python 3.11.9, all 96 unit tests passed. A second local checkout rebuilt the worker and app from the pinned packages and cached component files. The staged build and a fresh extraction of the ZIP both imported the demo PNG and its generated PDF as one piece, reporting 192 notes and 192 links to the original pages. These counts do not establish pitch or timing accuracy.

The extracted app passed desktop checks for hands, practice, exercises, microphone input, printed fingering, selections and score views. Additional tests covered AI settings, the assistant interface, provider errors, saved keys and MIDI events. The device checks used simulated input. They do not establish performance on a physical piano or the quality of model answers.

## 1.1 update checks

On Windows x64, 101 automated tests passed. A local version-only 1.1.1 ZIP was generated from the staged 1.1.0 build. The packaged app used simulated GitHub responses backed by actual ZIP ranges. It fetched two changed entries (27,366 compressed bytes, excluding metadata), restarted into 1.1.1 and kept the external practice journal, workspace pointer and test model file unchanged. No migration backup was created. The dismissed banner stayed hidden after restart and manual checking.

A delayed request and a simulated outage allowed library navigation and playback. A live metadata check against the earlier public release also passed. A subsequent live upgrade from the published 1.1.0 ZIP to 1.1.1 downloaded seven changed files (9,233,333 bytes including rebuilt recognition files). All 508 installed files matched the index after restart. The external demo library, favorite and model marker were preserved. Replacing Electron itself remains untested. The automated suite covers skipped versions, invalid ranges and hashes, rollback and ordered schema changes.

## Perform in 1.2.0

The Windows x64 build passed 110 automated tests. Performance cases include repeated pitches, chords, unisons, ties, timing and hold tolerances, staccato, fermatas, simulated MIDI key-up under sustain, extra keys and missing input. Run `node tests/practice.mjs --portable` after building. The desktop test uses First Light with MIDI off, switches between the score and falling notes, plays with on-screen and computer keys and checks pause, completion, saving a bar and retry. The two-page recognition smoke test reported 192 notes and 192 original links. A separate run with simulated MIDI input and the pedal down correctly distinguished a short C3, a correctly held C4 and a long D4. Physical MIDI latency and acoustic accuracy were not measured.

The Ukrainian toolbar passed 44 layout checks at 11 widths from 900 to 1920 px with both sidebar sizes, a long title and simulated assistant and fingering buttons. The views aligned with the mode switch in 32 cases and moved left to fit the controls in 12. The desktop test also checked the update notice in both sidebar sizes.
