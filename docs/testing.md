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
