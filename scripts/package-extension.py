"""Build the store package in memory. Only the release runner writes it to disk."""
import hashlib
import io
import json
from pathlib import Path
import re
import sys
import zipfile


ROOT = Path(__file__).resolve().parents[1]
FILES = """manifest.json background.js content.js injected-bridge.js settings-store.js
i18n.js options.html options.js options.css popup.html popup.js popup.css""".split()


def package():
    paths = [ROOT / filename for filename in FILES]
    paths.extend(ROOT.glob("_locales/*/messages.json"))
    paths.extend(ROOT / f"icons/unread-badge-{size}.png" for size in (16, 32, 48, 64, 96, 128))
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        for path in sorted(paths):
            if path.resolve() != path or not path.is_file():
                raise SystemExit(f"Invalid extension file: {path.name}")
            # Fixed ZIP metadata keeps the same digest across runners.
            entry = zipfile.ZipInfo(path.relative_to(ROOT).as_posix())
            entry.external_attr = 0o100644 << 16
            archive.writestr(entry, path.read_bytes(), compress_type=zipfile.ZIP_DEFLATED)
    with zipfile.ZipFile(buffer) as archive:
        if archive.testzip() is not None:
            raise SystemExit("Package integrity check failed")
        manifest = json.loads(archive.read("manifest.json"))
        for path in manifest["icons"].values():
            archive.getinfo(path)
        archive.getinfo(f"_locales/{manifest['default_locale']}/messages.json")
        print(f"Packaged {len(archive.namelist())} files for {manifest['version']}")
    return manifest["version"], buffer.getvalue()


if __name__ == "__main__":
    version, data = package()
    if len(sys.argv) == 3:
        if not re.fullmatch(r"v[0-9]+\.[0-9]+\.[0-9]+", sys.argv[1]) or sys.argv[1] != "v" + version:
            raise SystemExit("Release tag must match the manifest version")
        Path(sys.argv[2]).write_bytes(data)
    elif len(sys.argv) != 1:
        raise SystemExit("Usage: package-extension.py [TAG OUTPUT]")
    print("SHA256", hashlib.sha256(data).hexdigest())
