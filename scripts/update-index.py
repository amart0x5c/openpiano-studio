"""Describe exact DEFLATE streams in a reviewed portable ZIP, without repacking it."""

import json
import struct
import sys
from hashlib import file_digest
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

target = Path(sys.argv[1])
version = json.loads(Path("package.json").read_text("utf8"))["version"]
prefix = "OpenPianoStudio/"
if target.name != f"OpenPianoStudio-{version}-win-x64.zip":
    raise ValueError("Wrong archive name for this checkout")

with ZipFile(target) as archive, target.open("rb") as stream:
    manifest = json.loads(archive.read(prefix + "components.json"))
    if manifest["version"] != version or manifest["platform"] != "win32-x64":
        raise ValueError("Wrong build")
    files = []
    for entry in archive.infolist():
        if not entry.filename.startswith(prefix) or entry.compress_type != ZIP_DEFLATED:
            raise ValueError("Unexpected ZIP entry")
        stream.seek(entry.header_offset)
        header = stream.read(30)
        if header[:4] != b"PK\x03\x04":
            raise ValueError("Invalid local header")
        names, extra = struct.unpack_from("<HH", header, 26)
        offset = stream.tell() + names + extra
        with archive.open(entry) as source:
            digest = file_digest(source, "sha256").hexdigest()
        files.append(dict(path=entry.filename[len(prefix):], offset=offset,
                          compressed=entry.compress_size, bytes=entry.file_size, sha256=digest))
    if {f["path"]: f["sha256"] for f in files if f["path"] != "components.json"} != {
            f["path"]: f["sha256"] for f in manifest["files"]} or len(files) != len(manifest["files"]) + 1:
        raise ValueError("Archive and component inventory disagree")
    index = dict(format=1, platform=manifest["platform"], version=version,
                 notes=Path("RELEASE.md").read_text("utf8").strip(),
                 archiveBytes=target.stat().st_size, files=files)
    target.with_name("OpenPianoStudio-update.json").write_text(json.dumps(index, separators=(",", ":")), "utf8")
