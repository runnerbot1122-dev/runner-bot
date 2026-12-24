import hashlib
import importlib.util
import io
import json
import tarfile
import tempfile
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location("audit_plogme", Path(__file__).with_name("audit-plogme.py"))
audit = importlib.util.module_from_spec(spec)
spec.loader.exec_module(audit)

class AuditTests(unittest.TestCase):
    def fixture(self, path, extra=None, version="2.2.21"):
        with tarfile.open(path, "w:gz") as tar:
            sources = {
                "package/package.json": json.dumps({"name":"plogme","version":version,"scripts":{"install":"never execute this"}}),
                "package/lib/Utils/messages.js": "const hideVoter = true;\nconst endTime = 123;\nconst marker = process.env.TEST;"
            }
            for name, data in sources.items():
                raw = data.encode()
                item = tarfile.TarInfo(name)
                item.size = len(raw)
                tar.addfile(item, io.BytesIO(raw))
            if extra:
                tar.addfile(extra)
        return hashlib.sha512(path.read_bytes()).digest()

    def test_static_report(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "fixture.tgz"
            digest = self.fixture(path)
            report = audit.inspect_archive(path, digest)
            self.assertEqual(report["lifecycle_script_names"], ["install"])
            self.assertEqual(report["poll_and_rich_symbols"]["hideVoter"][0]["first_lines"], [1])
            self.assertEqual(report["lexical_risk_marker_counts"]["process.env"], 1)
            self.assertFalse(report["executed"])
            self.assertFalse(report["security_approved"])
            self.assertEqual(report["runtime_compatibility"], "not_tested")
            self.assertEqual(list(Path(tmp).iterdir()), [path])

    def test_integrity_and_identity(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "fixture.tgz"
            digest = self.fixture(path, version="2.2.20")
            with self.assertRaisesRegex(ValueError, "integrity mismatch"):
                audit.inspect_archive(path, bytes(64))
            with self.assertRaisesRegex(ValueError, "manifest identity"):
                audit.inspect_archive(path, digest)

    def test_reject_path_traversal_and_links(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "fixture.tgz"
            link = tarfile.TarInfo("package/link")
            link.type = tarfile.SYMTYPE
            link.linkname = "/etc/passwd"
            for entry in (tarfile.TarInfo("package/../escape"), link, tarfile.TarInfo("package/package.json")):
                digest = self.fixture(path, entry)
                with self.assertRaises(ValueError):
                    audit.inspect_archive(path, digest)

if __name__ == "__main__":
    unittest.main()
