"""Package only installable integration files, with reproducible content checksums."""
import hashlib
import json
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED

ROOT = Path(__file__).resolve().parents[1]


def main():
    source = ROOT / "custom_components" / "access_manager"
    version = json.loads((source / "manifest.json").read_text())["version"]
    output = ROOT / "build" / f"access-manager-{version}.zip"
    output.parent.mkdir(exist_ok=True)
    checksums = []
    files = [p for p in source.rglob("*") if p.is_file() and p.suffix in {".py", ".js", ".mjs", ".json", ".png"} and "__pycache__" not in p.parts]
    with ZipFile(output, "w", ZIP_DEFLATED) as archive:
        for path in sorted(files):
            name = path.relative_to(ROOT).as_posix()
            data = path.read_bytes(); checksums.append(f"{hashlib.sha256(data).hexdigest()}  {name}")
            archive.writestr(name, data)
        archive.writestr("README.md", (ROOT / "README.md").read_bytes())
        archive.writestr("SHA256SUMS", "\n".join(checksums) + "\n")
    print(output)


if __name__ == "__main__": main()
