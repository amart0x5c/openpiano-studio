"""Archive only the verified files from the local Windows preview manifest."""

from hashlib import sha256
import json
import sys
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

root = Path(".studio/stage/OpenPianoStudio" if "--stage" in sys.argv else "release/OpenPianoStudio")
manifest = root / "components.json"
metadata = json.loads(manifest.read_text("utf-8"))
Path("release").mkdir(exist_ok=True)
target = Path("release") / f"OpenPianoStudio-{metadata['version']}-win-x64.zip"
pending = target.with_suffix(".zip.part")

with ZipFile(pending, "w", compression=ZIP_DEFLATED, compresslevel=5) as archive:
    archive.write(manifest, f"{root.name}/components.json")
    for entry in metadata["files"]:
        path = (root / entry["path"]).resolve()
        if not path.is_relative_to(root.resolve()):
            raise ValueError("Unexpected file outside the portable directory")
        if path.relative_to(root.resolve()).parts[0] in {
            "Data", "Runtime", "Temp", "Logs", "workspace.json", "local-tests"
        }:
            raise ValueError("User data cannot be packaged")
        data = path.read_bytes()
        if sha256(data).hexdigest() != entry["sha256"]:
            raise ValueError(f"Changed build output: {path.name}")
        archive.writestr(f"{root.name}/{entry['path']}", data)

with ZipFile(pending) as archive:
    if archive.testzip() is not None or len(archive.namelist()) != len(metadata["files"]) + 1:
        raise ValueError("Invalid preview archive")

pending.replace(target)
print(f"{target} ({target.stat().st_size / 1024**2:.1f} MiB)")
