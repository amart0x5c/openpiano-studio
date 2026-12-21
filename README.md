# OpenPiano Studio

**Learn a piano piece from your own sheet music.** Import a score, listen to how both hands fit together, then practise a few bars at a time. Sheet music recognition and playback run on your computer.

[Download for Windows x64](https://github.com/amart0x5c/openpiano-studio/releases/latest) · [Українською](docs/uk/README.md) · [Build from source](docs/portable.md)

![The opening of Für Elise in OpenPiano Studio, switching from the score to falling notes with animated hands](docs/openpiano-studio.gif)

*Beethoven, Für Elise · [Score credit](docs/testing.md#test-material)*

## What you can do

- **Bring your music.** Open a PDF, arrange several photos as one piece, or load a MusicXML file. Keep the original beside the interactive score to check the result.
- **See how to play.** Follow highlighted notes and piano keys, switch to falling notes, or watch animated hands. Show printed finger numbers or suggested fingering.
- **Work on a difficult passage.** Select it, slow it down, loop it with a metronome and practise either hand. Let the app wait for the right notes or play in tempo.
- **Check your performance.** Play the whole piece with the score or falling notes. Review timing, key holds, missed notes and extra keys at the end, then save a difficult bar as an exercise.
- **Play with the instrument you have.** Connect a MIDI keyboard, use a microphone with an acoustic piano, or try the on-screen piano and computer keyboard.
- **Return to your practice.** Star pieces, save exercises and track progress. Choose English or Ukrainian and set note names independently.
- **Ask about the music.** Click a symbol for a quick explanation. The optional AI assistant can discuss a selection or the full piece and help check an import.

## Get started

1. Open [Releases](https://github.com/amart0x5c/openpiano-studio/releases/latest) and download the **win-x64.zip** application under **Assets**.
2. Extract the whole folder to a location you can write to. Run **OpenPianoStudio.exe**. No installer, account or separate runtime is required.
3. Choose your language. You can leave AI off and start immediately. Press **Play** on *First Light* or choose **Import score** to open PDF, PNG, JPEG, WebP, MusicXML, XML or MXL files.

Try **Practice → Wait for notes**. Play the highlighted keys and the score advances when you get them right. MIDI gives the most precise input. A microphone can pick up overtones or room noise. Check unfamiliar notes and markings against the original page.

## Your music and privacy

The portable folder holds your library and progress in `Data/` by default. Choose another workspace in **Settings → Folders**. Keep a backup before replacing a portable installation. [Folders and upgrades](docs/portable.md)

The app includes offline recognition, piano sound and finger guidance. Large AI models are optional downloads managed in the app. You can also connect LM Studio or an external provider. External requests can include score data or images. Check the selected provider before sharing music. [How AI works](docs/README.md#ai-and-privacy)

## Development

Use Node.js 26 on Windows x64. Run `npm ci`, `npm test` and `npm run dev` to work on the interface with the demo. The [build guide](docs/portable.md) covers the recognition worker and portable package.

[Architecture](docs/README.md) · [Contributing](CONTRIBUTING.md) · [Testing](docs/testing.md) · [Report an issue](https://github.com/amart0x5c/openpiano-studio/issues)

## License

Copyright © 2026 [@amart0x5c](https://github.com/amart0x5c) and [@hex-wave-ai](https://github.com/hex-wave-ai).

OpenPiano Studio is licensed under [AGPL-3.0-only](LICENSE). [Third-party software, models and assets](THIRD_PARTY.md) retain their respective licenses.
