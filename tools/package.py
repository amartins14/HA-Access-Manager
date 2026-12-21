"""Package the integration as the flat access-manager.zip HACS installs, with content checksums."""
import hashlib
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED

ROOT = Path(__file__).resolve().parents[1]
ASSET = "access-manager.zip"  # hacs.json's "filename": the release asset HACS downloads


def main():
    source = ROOT / "custom_components" / "access_manager"
    output = ROOT / "build" / ASSET
    output.parent.mkdir(exist_ok=True)
    checksums = []
    # Every file, whatever its type, except Python's caches and hidden files.
    files = {
        path.relative_to(source).as_posix(): path
        for path in source.rglob("*")
        if path.is_file() and path.suffix != ".pyc" and "__pycache__" not in path.parts
        and not any(part.startswith(".") for part in path.relative_to(source).parts)
    }
    # The integration folder's contents sit at the zip root: HACS extracts them straight into it.
    with ZipFile(output, "w", ZIP_DEFLATED) as archive:
        for name, path in sorted(files.items()):
            data = path.read_bytes(); checksums.append(f"{hashlib.sha256(data).hexdigest()}  {name}")
            archive.writestr(name, data)
        archive.writestr("SHA256SUMS", "\n".join(checksums) + "\n")
    print(output)


if __name__ == "__main__": main()
