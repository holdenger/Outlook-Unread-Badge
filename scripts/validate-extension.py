"""Validate the unpacked extension without executing it or loading credentials."""

import json
from pathlib import Path
import re
import struct
import subprocess


ROOT = Path(__file__).resolve().parents[1]


def require(condition, message):
    if not condition:
        raise SystemExit(message)


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


def check_icon(filename, size):
    with (ROOT / filename).open("rb") as icon:
        header = icon.read(24)
    require(header[:8] == b"\x89PNG\r\n\x1a\n" and header[12:16] == b"IHDR",
            f"Invalid PNG header in {filename}")
    require(header[16:24] == struct.pack(">II", size, size),
            f"Expected a {size} x {size} icon in {filename}")


def main():
    manifest = read_json(ROOT / "manifest.json")
    require(manifest["manifest_version"] == 3, "Expected Manifest V3")
    require(re.fullmatch(r"[0-9]+(?:\.[0-9]+){0,3}", manifest["version"]),
            "Invalid extension version")
    parts = manifest["version"].split(".")
    require(any(int(v) for v in parts) and
            all(int(v) <= 65535 and str(int(v)) == v for v in parts),
            "Invalid version components")

    for group in (manifest["icons"], manifest["action"]["default_icon"]):
        for size, name in group.items():
            check_icon(name, int(size))

    files = {manifest["background"]["service_worker"]}
    for entry in manifest["content_scripts"]:
        files.update(entry["js"])
    for entry in manifest["web_accessible_resources"]:
        files.update(entry["resources"])

    keys = set(re.findall(r"__MSG_(\w+)__", json.dumps(manifest)))
    for page in [manifest["options_page"], manifest["action"]["default_popup"]]:
        html = (ROOT / page).read_text(encoding="utf-8")
        files.update(re.findall(r'(?:src|href)="([^"]+)"', html))
        keys.update(re.findall(r'data-i18n(?:-[a-z-]+)?="(\w+)"', html))
    for css in ROOT.glob("*.css"):
        files.update(re.findall(r"""url\(["']?([^"')]+)""", css.read_text(encoding="utf-8")))
    for name in sorted(files):
        require((ROOT / name).is_file(), f"Missing resource: {name}")
    for script in sorted(ROOT.glob("*.js")):
        subprocess.run(["node", "--check", str(script)], check=True)

    locales = ROOT / "_locales"
    default = read_json(locales / manifest["default_locale"] / "messages.json")
    require(keys <= default.keys(), f"Missing translations: {keys - default.keys()}")
    languages = sorted(locales.glob("*/messages.json"))
    for path in languages:
        messages = read_json(path)
        require(messages.keys() == default.keys(),
                f"{path}: inconsistent message keys {messages.keys() ^ default.keys()}")
        require(messages["extName"] == default["extName"], f"{path}: inconsistent name")
        for key, entry in messages.items():
            value = entry["message"]
            require(value.strip(), f"{path}: empty message for {key}")
            require(sorted(re.findall(r"\$[1-9]", value)) ==
                    sorted(re.findall(r"\$[1-9]", default[key]["message"])),
                    f"{path}: inconsistent substitutions for {key}")
        require(0 < len(messages["extDescription"]["message"]) <= 132,
                f"{path}: invalid description length")
    print(f"Validated version {manifest['version']} with {len(languages)} locales.")


if __name__ == "__main__":
    main()
