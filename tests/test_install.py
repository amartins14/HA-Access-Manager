"""tools/install.sh's Home Assistant version gate, run for real with stubbed `ha` and `jq`."""
import hashlib
import importlib.util
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import unittest
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
PACKAGE = "custom_components/access_manager"
spec = importlib.util.spec_from_file_location("compat", ROOT / PACKAGE / "compat.py")
compat = importlib.util.module_from_spec(spec)
spec.loader.exec_module(compat)
COMPAT = (ROOT / PACKAGE / "compat.py").read_text(encoding="utf-8")
SH = shutil.which("sh")


def with_tested(value):
    """compat.py with another TESTED value, keeping the rest of the line as it is."""
    changed, count = re.subn(r"(?m)^TESTED = \([^)]*\)", lambda _: f"TESTED = {value}", COMPAT)
    assert count == 1
    return changed


@unittest.skipUnless(SH and shutil.which("unzip") and shutil.which("sha256sum"),
                     "needs sh, unzip and sha256sum")
class InstallVersionGateTests(unittest.TestCase):
    def install(self, version, compat_source=COMPAT):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        base = Path(temp.name)
        config = base / "config"
        installed = config / "custom_components/access_manager"
        installed.mkdir(parents=True)
        (installed / "old.txt").write_text("old")

        script = base / "install.sh"
        source = (ROOT / "tools/install.sh").read_text(encoding="utf-8")
        script.write_bytes(source.replace("/config/", config.as_posix() + "/").encode())

        stubs = base / "bin"
        stubs.mkdir()
        calls = base / "ha-calls"
        for name, body in {
            "ha": f'echo "$*" >> "{calls.as_posix()}"\n[ "$2" != info ] || echo "$FAKE_HA_VERSION"\n',
            "jq": "cat\n",
        }.items():
            (stubs / name).write_bytes(("#!/bin/sh\n" + body).encode())
            (stubs / name).chmod(0o755)

        files = {f"{PACKAGE}/manifest.json": "{}\n"}
        if compat_source is not None:
            files[f"{PACKAGE}/compat.py"] = compat_source
        archive = base / "package.zip"
        sums = ""
        with ZipFile(archive, "w") as package:
            for name, text in files.items():
                package.writestr(name, text.encode())
                sums += f"{hashlib.sha256(text.encode()).hexdigest()}  {name}\n"
            package.writestr("SHA256SUMS", sums.encode())

        env = {key: value for key, value in os.environ.items() if key != "ACCESS_MANAGER_HOME"}
        env["PATH"] = str(stubs) + os.pathsep + env["PATH"]
        env["FAKE_HA_VERSION"] = version
        result = subprocess.run(
            [SH, script.as_posix(), archive.as_posix(), hashlib.sha256(archive.read_bytes()).hexdigest()],
            env=env, capture_output=True, text=True, timeout=60)
        return result, config, calls.read_text().splitlines()

    def assert_installed(self, version, compat_source=COMPAT):
        result, config, calls = self.install(version, compat_source)
        self.assertEqual(result.returncode, 0, f"{version}: {result.stderr}")
        self.assertTrue((config / "custom_components/access_manager/manifest.json").is_file())
        self.assertIn("core restart", calls)

    def assert_refused(self, version, compat_source=COMPAT):
        result, config, calls = self.install(version, compat_source)
        self.assertEqual(result.returncode, 1, f"{version}: {result.stderr}")
        installed = config / "custom_components/access_manager"
        self.assertEqual([p.name for p in installed.iterdir()], ["old.txt"])
        self.assertEqual((installed / "old.txt").read_text(), "old")
        self.assertEqual(calls, ["core info --raw-json"])
        root = config / "access_manager_install"
        self.assertFalse((root / "install-lock").exists())
        self.assertEqual(list((root / "backups").iterdir()), [])
        return result.stderr

    def test_every_tested_release_line_installs(self):
        for line in compat.TESTED:
            for version in (f"{line}.0", f"{line}.2", f"{line}.0b3"):
                with self.subTest(version=version):
                    self.assert_installed(version)

    def test_a_line_added_to_the_package_is_accepted(self):
        self.assert_installed("2031.4.1", with_tested(repr((*compat.TESTED, "2031.4"))))

    def test_other_versions_are_refused(self):
        for version in ("2026.9.4", "2027.1.0", "2026.1.3"):
            with self.subTest(version=version):
                error = self.assert_refused(version)
                self.assertIn(f"Unsupported HA {version} ", error)
                for line in compat.TESTED:
                    self.assertIn(f"{line}.*", error)

    def test_unreadable_tested_list_is_refused(self):
        cases = {
            "no compat.py": None,
            "no TESTED": COMPAT.replace("TESTED = (", "CHECKED = ("),
            "empty TESTED": with_tested("()"),
        }
        for name, source in cases.items():
            with self.subTest(name):
                error = self.assert_refused(f"{compat.TESTED[0]}.0", source)
                self.assertIn("Cannot read the tested HA versions", error)


if __name__ == "__main__":
    unittest.main()
