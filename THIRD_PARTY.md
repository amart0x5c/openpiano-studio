# Software and data credits

OpenPiano Studio is distributed under AGPL-3.0-only. The components below retain their own terms. In the Windows ZIP, see `Licenses/`, the Electron license files in the top-level directory and `Components/Assistant/LICENSE*`. Source for the app and build scripts is available at [OpenPiano Studio](https://github.com/amart0x5c/openpiano-studio). Select the tag matching the version in Settings → About.

## Reading sheet music

Uses homr (https://github.com/liebharc/homr), licensed under AGPL-3.0

- homr 1.0.0 ships with its [additional permission](https://github.com/liebharc/homr/blob/main/LICENSE_EXCEPTION.md). See `Licenses/engine/homr-1.0.0` and the library source in `Licenses/engine/source/homr`. The model files are in `Components/Recognize/_internal/homr`.
- homr model weights by the homr contributors, https://github.com/liebharc/homr, licensed under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). The weights are unmodified.
- [RapidOCR](https://github.com/RapidAI/RapidOCR) and PaddleOCR models use Apache-2.0. See the installed RapidOCR model notices under `Licenses/engine`.
- [Verovio 6.4.1](https://github.com/rism-digital/verovio/tree/version-6.4.1) uses LGPL-3.0-only. The corresponding source archive and GEOS 3.14.1 source are in `Licenses/source`. To replace Verovio, rebuild its JavaScript package, use the replacement in the dependency tree and rebuild the renderer using the project instructions. Update the inventory for any changes to the dependency tree. GEOS is loaded by Shapely from the unpacked worker.
- Music fonts from Verovio include Leipzig (RISM Digital), Bravura (Daniel Spreadbury), Gootville (Grzegorz Pruchniakowski), Petaluma (Steinberg) and Leland (MuseScore). Liberation was originally designed by Steve Matteson. See [Verovio font credits](https://github.com/rism-digital/verovio/blob/version-6.4.1/fonts/README.md) and the SIL Open Font License in the included font notices.
- PDF.js uses Apache-2.0. Python, PyInstaller, ONNX Runtime, OpenCV, PDFium and other worker dependencies have separate notices in `Licenses/engine`.

## Playing and practising

- Hand geometry adapted from Godot XR Tools by Miodrag Sejic (CC0 1.0). See `godot-hands.txt`.
- Three.js and Lumikey 0.3.0 (piano fingering) use MIT. See `lumikey.txt` for the model package.
- PitchPlease 3.2.0 by Markus Strasser provides the microphone worklet and piano model. See `pitchplease.txt` (MIT).
- The example exercise *First Light* was created for OpenPiano Studio.

## Application and optional AI

Electron, React, scheduler, marked and fflate use MIT. Lucide uses ISC. DOMPurify is used under Apache-2.0. Manrope and Source Serif 4 use OFL-1.1. The inventory lists exact versions. Electron includes additional Chromium notices.

[llama.cpp b13525](https://github.com/ggml-org/llama.cpp/releases/tag/b13525) uses MIT and includes additional notices. Assistant models are separate optional downloads. The catalog lists their sources. Their licenses apply independently of the application.
