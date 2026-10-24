"""Check the pinned recognition components and collect their installed notices."""

from importlib.metadata import distribution
import json
from pathlib import Path
from shutil import copyfile

review = json.loads(Path("licenses/preview.json").read_text("utf-8"))
notices = []
for name, (version, _) in review["engine"].items():
    package = distribution(name)
    if version != package.version:
        raise SystemExit(f"Review {name} {package.version} before building the recognition engine.")
    for entry in package.files or []:
        if not entry.name.lower().startswith(("license", "copying", "notice", "model_licenses", "thirdpartynotices")):
            continue
        if entry.suffix not in ("", ".txt", ".md") or ".." in entry.parts:
            continue
        target = Path(".studio/notices") / f"{name}-{version}" / entry
        target.parent.mkdir(exist_ok=True, parents=True)
        copyfile(package.locate_file(entry), target)
        notices.append(target.relative_to(".studio/notices").as_posix())

print(json.dumps(sorted(notices)))
