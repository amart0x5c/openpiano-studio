"""Archive only the verified files from the portable Windows manifest."""

from hashlib import sha256
import json
import subprocess
import sys
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

root = Path(".studio/stage/OpenPianoStudio" if "--stage" in sys.argv else "release/OpenPianoStudio")
manifest = root / "components.json"
metadata = json.loads(manifest.read_text("utf-8"))
Path("release").mkdir(exist_ok=True)
target = Path("release") / f"OpenPianoStudio-{metadata['version']}-win-x64.zip"
pending = target.with_suffix(".zip.part")

seen = {"components.json"}
with ZipFile(pending, "w", compression=ZIP_DEFLATED, compresslevel=5) as archive:
    archive.write(manifest, f"{root.name}/components.json")
    for entry in metadata["files"]:
        name = entry["path"]
        parts = name.split("/")
        allowed = {"Components", "Licenses", "resources", "locales"}
        if (name.casefold() in seen or any(part in {"", ".", ".."} for part in parts)
                or "\\" in name or ":" in name or name.startswith(".")
                or (len(parts) > 1 and parts[0] not in allowed)
                or (len(parts) == 1 and entry["component"] != "electron")):
            raise ValueError(f"Unexpected or duplicate package path: {name}")
        seen.add(name.casefold())
        path = (root / name).resolve()
        if not path.is_relative_to(root.resolve()):
            raise ValueError("Unexpected file outside the portable directory")
        if path.relative_to(root.resolve()).parts[0] in {
            "Models", "Data", "Runtime", "Temp", "Logs", "workspace.json", "local-tests"
        }:
            raise ValueError("User data cannot be packaged")
        data = path.read_bytes()
        if sha256(data).hexdigest() != entry["sha256"]:
            raise ValueError(f"Changed build output: {path.name}")
        archive.writestr(f"{root.name}/{entry['path']}", data)

with ZipFile(pending) as archive:
    if archive.testzip() is not None or len(archive.namelist()) != len(metadata["files"]) + 1:
        raise ValueError("Invalid portable archive")

pending.replace(target)
subprocess.run([sys.executable, "-B", "scripts/update-index.py", str(target)], check=True)
with target.open("rb") as stream:
    from hashlib import file_digest
    digest = file_digest(stream, "sha256").hexdigest()
target.with_name("SHA256SUMS.txt").write_text(f"{digest}  {target.name}\n", "ascii", newline="\n")
print(f"{target} ({target.stat().st_size / 1024**2:.1f} MiB)")
