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

## Future practice tools

Performance is currently disabled. The intended mode plays through a whole piece without waiting for corrections. The score and falling notes both follow the clock. Optional hints stay off during an assessment. After the last bar, show missed, extra and mistimed notes and let the player turn a difficult passage into an exercise. Keep this distinct from guided practice.

Possible follow-ups include instrument-specific microphone calibration and better detection of repeated attacks. Evaluate these on chords, sustained notes and quiet passages. A previous extra check for uncertain notes increased false detections in playing tests and was removed.
