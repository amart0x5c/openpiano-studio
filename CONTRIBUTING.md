# Contributing to OpenPiano Studio

[Українською](docs/uk/contributing.md) · [Architecture](docs/README.md) · [Portable build](docs/portable.md)

Try the smallest example that shows the problem. For a bug report, include the app version, operating system, input method, steps and expected result. Use a publicly shareable example and remove personal paths, keys and library data. For sensitive reports, avoid public issues and contact a maintainer privately.

## Development

Use Windows x64 and Node.js 26. From the project root, run `npm ci` and `npm run dev`. The demo works without a recognition worker. Follow the [build guide](docs/portable.md) for local recognition and packaging.

- Keep changes focused. Use TypeScript, short functions and existing project conventions. Explain non-obvious constraints in English.
- Keep user-facing text in the [localization files](src/renderer/src/i18n). Update English and Ukrainian together. Keep the matching guides in [docs/uk](docs/uk/README.md) in sync.
- Add a regression test. Run `npm test` and `npm run build`. For desktop changes, run the relevant [integration checks](docs/testing.md). Describe what you tested and any limitations.
- Keep private scores, credentials, profiles, downloads and generated bundles out of commits. Check the staged diff before submitting.

## Before integration

Check every new or changed dependency, model, weight, font, sound and sample at its exact revision. Record the upstream source, version, license, permitted use and attribution requirements. Check the code and data separately. Include applicable notices, source and build instructions. Keep unverified material out of builds.

Update [the inventory](licenses/inventory.json), [third-party credits](THIRD_PARTY.md) and the check scripts as needed. Run `npm run licenses` and inspect the extracted package independently. Matching a digest confirms file identity only. Follow the [rights policy for example scores](docs/testing.md#test-material).

Contributions to the application are covered by [AGPL-3.0-only](LICENSE). Submit only work you have the right to share.
