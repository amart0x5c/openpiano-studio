"""Check the pinned recognition components and collect their installed notices."""

from importlib.metadata import distribution
import json
from pathlib import Path
from shutil import copyfile
import sys

review = json.loads(Path("licenses/inventory.json").read_text("utf-8"))
notices = []
versions = dict(line.split("==") for line in Path("engine/constraints.txt").read_text().splitlines())
for name, (expected, _) in review["engine"].items():
    if versions.get(name) != expected:
        raise SystemExit(f"Unexpected version for {name}")
for name, version in versions.items():
    package = distribution(name)
    if version != package.version:
        raise SystemExit(f"Review {name} {package.version} before building the recognition engine.")
    for entry in package.files or []:
        notice = entry.name.lower().startswith(("licen", "copying", "notice", "model_licenses", "thirdpartynotices"))
        if not notice and "licenses" not in entry.parts:
            continue
        if entry.suffix.lower() in (".py", ".pyc") or ".." in entry.parts:
            continue
        target = Path(".studio/notices") / f"{name}-{version}" / entry
        target.parent.mkdir(exist_ok=True, parents=True)
        copyfile(package.locate_file(entry), target)
        notices.append(target.relative_to(".studio/notices").as_posix())

base = Path(".studio/notices")
copyfile(Path(sys.base_prefix) / "LICENSE.txt", base / "Python-LICENSE.txt")
notices.append("Python-LICENSE.txt")

# Ship the unmodified library source alongside the compiled worker.
package = distribution("homr")
for entry in package.files or []:
    if entry.parts[0] == "homr" and entry.suffix in {".py", ".json"}:
        target = base / "source" / entry
        target.parent.mkdir(parents=True, exist_ok=True)
        copyfile(package.locate_file(entry), target)
        notices.append(target.relative_to(base).as_posix())

print(json.dumps(sorted(notices)))
