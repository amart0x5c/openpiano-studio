# Inside OpenPiano Studio

[User guide](../README.md) · [Українська](uk/architecture.md) · [Building and updating](portable.md) · [Testing](testing.md) · [Contributing](../CONTRIBUTING.md)

## From a page to the keyboard

1. The [importer](../src/renderer/src/import) groups ordered pages into one piece. PDF.js renders PDF pages. Images go to the local [recognition worker](../engine/recognize.py). MusicXML skips optical recognition.
2. The [music layer](../src/renderer/src/music) reads musical events from MusicXML. Verovio engraves the score. Timing, highlights, loops and the keyboard use the parsed events. This separation helps isolate errors in recognition, engraving or playback.
3. The [player](../src/renderer/src/ui/Player.tsx) uses the same piece in score and falling-note views. Speed changes playback duration while keeping the original score intact. Practice can wait for the correct keys or follow a clock. A saved exercise remembers the range, staff and tempo.
4. [Printed fingering](../engine/printed.py) and [automatic fingering](../engine/fingering.py) are separate. Printed numbers depend on legible markings and correct note matching. Suggested positions and animated hands are aids. A teacher may choose different fingers.

The [Electron main process](../src/main/index.ts) owns windows, files and workers. The [preload bridge](../src/preload/index.ts) exposes the [typed operations](../src/shared/studio.ts) the renderer needs. External links in About use a fixed list of GitHub destinations. The [library](../src/main/storage.ts) stores the piece and practice data in the chosen workspace.

## AI and privacy

Recognition of printed music runs locally, even with AI disabled. MIDI, microphone input and the built-in explanations also work independently of the assistant. Microphone audio is processed locally.

Settings → Artificial intelligence controls AI globally and lets you choose separate providers for chat and score review. The chat instruction is editable. The review process compares the score with the original page using a model with vision support. Automatic review is optional. Suggestions can miss or misinterpret markings.

- **Catalog models** run locally through the bundled llama.cpp runtime. Download a model in advance. The model manager shows file locations, sizes and device estimates.
- **LM Studio** connects to a server you run. Check the server and loaded model if the connection fails.
- **External providers** can receive question text, score context or images. Check the destination and consent prompt before sending. External score review requires a manual request and confirmation. Remembered credentials are encrypted with Electron safeStorage and stored under `Runtime/ProviderKeys`. [Key storage](../src/main/providerKeys.ts) is separate from the library.

## Component review

[Inventory](../licenses/inventory.json) · [Credits and source](../THIRD_PARTY.md) · [Review process](../CONTRIBUTING.md#before-integration)

The Windows workflow uses the MIT-licensed [checkout](https://github.com/actions/checkout), [setup-node](https://github.com/actions/setup-node) and [setup-python](https://github.com/actions/setup-python) actions. Exact revisions are pinned in the [workflow](../.github/workflows/windows.yml). They run on the builder only.

## Perform

Choose the score or falling notes and set a comfortable speed. Press Play and start after four clicks. Play both staves in written order, once through. The score and falling notes keep moving even when you miss a note. Automatic accompaniment, fingering, suggested keys and live corrections stay off. You can change views or pause. Restart clears the take. Tempo, seeking and loops stay locked during a take to keep timing comparable.

[Performance scoring](../src/renderer/src/music/performance.ts) compares key presses after the last bar. It counts a shared pitch once, respects ties and keeps repeated pitches in order. A press within 150 ms counts as on time, matching timed practice. A matching pitch up to 350 ms away is marked early or late. Beyond this window an unmatched press counts as extra and an unmatched target as missed.

For MIDI, computer and on-screen keyboards, the report also compares how long you held each key with the expected duration. A note must pass both timing and duration checks to count as correct. Both issues can appear for one note. A microphone detects attacks but cannot reliably distinguish a lifted finger from a fading or sustained sound, so acoustic notes skip duration scoring. Dynamics and pedal technique are not graded.

Expected duration accounts for speed, ties and fermatas. If both staves start the same pitch together, hold it for the longer of the two notes. The sustain pedal extends audio only. Shorter detached notes are accepted for staccato and staccatissimo. Pauses do not add time and holds end at the piece boundary. The initial tolerance is 20% of the expected duration, normally between 100 and 250 ms, capped at 45% for very short notes. This allows natural variation while rejecting a tap on a long note. A 500 ms note accepts 400–600 ms. A 2 s note accepts 1.75–2.25 s.

Choose **Save exercise** beside a difficult bar. Open it in **Exercises** to practise both hands at the original tempo with the player waiting for each key. The report stays available until a restart, a new attempt or a mode change. Saved exercises persist separately.

## Microphone improvements under consideration

Possible follow-ups include instrument-specific microphone calibration and better detection of repeated attacks. Evaluate these on chords, sustained notes and quiet passages. A previous extra check for uncertain notes increased false detections in playing tests and was removed.
