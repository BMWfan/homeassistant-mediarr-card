"""Verify the shipped ZIP, including exact logo bytes and failure behavior."""
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[2]
SCRIPT = ROOT / "scripts/build-marketplace-zip.py"


class MarketplaceZipTests(unittest.TestCase):
    def build(self, script, output):
        return subprocess.run(
            [sys.executable, str(script), "--output", str(output)],
            check=False, capture_output=True,
        )

    def test_exact_standalone_assets_and_reproducibility(self):
        with tempfile.TemporaryDirectory() as folder:
            output = Path(folder) / "mediarr-card.zip"
            self.assertEqual(self.build(SCRIPT, output).returncode, 0)
            first = output.read_bytes()
            with ZipFile(output) as archive:
                self.assertEqual(archive.namelist(), ["mediarr-card.js", "icon.png"])
                self.assertIsNone(archive.testzip())
                self.assertEqual(
                    archive.read("mediarr-card.js"), (ROOT / "mediarr-card.js").read_bytes()
                )
                png = archive.read("icon.png")
                self.assertTrue(png.startswith(b"\x89PNG\r\n\x1a\n"))
                self.assertEqual(png, (ROOT / "brand/icon.png").read_bytes())
            self.assertEqual(self.build(SCRIPT, output).returncode, 0)
            self.assertEqual(output.read_bytes(), first)

    def test_missing_logo_cannot_create_archive(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            (root / "scripts").mkdir()
            script = root / "scripts" / SCRIPT.name
            shutil.copyfile(SCRIPT, script)
            (root / "mediarr-card.js").write_bytes(b"// fixture")
            output = root / "mediarr-card.zip"
            self.assertNotEqual(self.build(script, output).returncode, 0)
            self.assertFalse(output.exists())
