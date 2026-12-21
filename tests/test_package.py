"""The release zip: what HACS extracts into the integration folder, and what install.sh takes."""
import hashlib
import io
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
PACKAGE = "custom_components/access_manager"


def build(folder):
    """Run package.py on a copy of the tree, so the checkout's build/ is left alone."""
    shutil.copytree(ROOT / PACKAGE, folder / PACKAGE, ignore=shutil.ignore_patterns("__pycache__"))
    (folder / "tools").mkdir()
    shutil.copy(ROOT / "tools/package.py", folder / "tools/package.py")
    cache = folder / PACKAGE / "__pycache__"
    cache.mkdir()
    (cache / "const.cpython-313.pyc").write_bytes(b"cache")
    (folder / PACKAGE / "stray.pyc").write_bytes(b"cache")
    subprocess.run([sys.executable, str(folder / "tools/package.py")], check=True, capture_output=True)
    return list((folder / "build").iterdir())


def source_files():
    """The integration's files: the tracked ones in a git checkout, else what is on disk."""
    git = shutil.which("git")
    if git and (ROOT / ".git").exists():
        listed = subprocess.run([git, "-c", f"safe.directory={ROOT.as_posix()}", "ls-files", "-z", PACKAGE],
                                cwd=ROOT, capture_output=True, check=True).stdout.decode()
        paths = [ROOT / name for name in listed.split("\0") if name]
    else:
        paths = [p for p in (ROOT / PACKAGE).rglob("*")
                 if p.is_file() and "__pycache__" not in p.parts and p.suffix != ".pyc"]
    return {p.relative_to(ROOT / PACKAGE).as_posix(): p.read_bytes() for p in paths}


class PackageTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        temp = tempfile.TemporaryDirectory()
        cls.addClassCleanup(temp.cleanup)
        cls.built = build(Path(temp.name))
        cls.data = cls.built[0].read_bytes()
        with ZipFile(io.BytesIO(cls.data)) as archive:
            cls.entries = {name: archive.read(name) for name in archive.namelist()}

    def test_name_matches_hacs_json(self):
        hacs = json.loads((ROOT / "hacs.json").read_text(encoding="utf-8"))
        self.assertEqual([p.name for p in self.built], ["access-manager.zip"])
        self.assertIs(hacs["zip_release"], True)
        self.assertIs(hacs["hide_default_branch"], True)  # a branch has no release asset
        self.assertEqual(hacs["filename"], self.built[0].name)

    def test_integration_folder_contents_sit_at_the_root(self):
        for name in ("manifest.json", "__init__.py", "frontend/panel.js", "brand/icon.png"):
            self.assertIn(name, self.entries)
        self.assertNotIn("README.md", self.entries)
        self.assertEqual([n for n in self.entries if n.startswith("custom_components/")], [])
        self.assertEqual([n for n in self.entries if "__pycache__" in n or n.endswith(".pyc")], [])

    def test_holds_exactly_the_integration_files(self):
        files = dict(self.entries)
        del files["SHA256SUMS"]
        self.assertEqual(files, source_files())

    def test_checksums_cover_every_other_file(self):
        sums = {}
        for line in self.entries["SHA256SUMS"].decode().splitlines():
            digest, name = line.split("  ", 1)
            sums[name] = digest
        self.assertEqual(sums, {name: hashlib.sha256(data).hexdigest()
                                for name, data in self.entries.items() if name != "SHA256SUMS"})


if __name__ == "__main__":
    unittest.main()
