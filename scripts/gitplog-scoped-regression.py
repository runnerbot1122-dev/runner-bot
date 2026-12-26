"""Prepare an additional mixed-provider, offline-only regression fixture.

Keep historical official-only experiments on their original audited codec.
Never change the original baseline, full substitution candidate, tests' assertions,
SDK identity checks, package manifests, or production configuration.
"""
import json
import pathlib
import re
import sys

# Explicit allowlist. These modules use the exact official SDK guard, or
# exercise experiments built on that guard. The full substitution suite
# continues to run these same tests against Gitplog and reports its failures.
LEGACY = {
    "src/utils/aiNativeTableTransport.js",
    "src/utils/aiPollWireAdapter.js",
    "src/utils/aiRichEngineV2.js",
    "src/utils/aiRichNativePilot.js",
    "tests/ai-native-table-candidate.test.js",
    "tests/ai-native-table-transport.test.js",
    "tests/ai-poll-acceptance-runner.test.js",
    "tests/ai-poll-canary.test.js",
    "tests/ai-poll-codec-candidate.test.js",
    "tests/ai-poll-development-store.test.js",
    "tests/ai-poll-plogme-schema.test.js",
    "tests/ai-poll-wire-adapter.test.js",
    "tests/ai-poll-wire-matrix.test.js",
    "tests/ai-rich-classic3.test.js",
    "tests/ai-rich-engine-v2.test.js",
    "tests/ai-rich-native-pilot.test.js",
}
PATTERN = re.compile(r"""(\brequire\s*\(\s*)(['"])@whiskeysockets/baileys\2(\s*\))""")

def main():
    work = pathlib.Path(sys.argv[1]).resolve(strict=True)
    if work.name != "runner-gitplog-candidate":
        raise SystemExit("DISPOSABLE_REGRESSION_ROOT_REQUIRED")
    base, candidate, scoped = (work / name for name in ("base", "candidate", "scoped"))
    if any(not p.is_dir() or p.is_symlink() or (p / ".git").exists() for p in (base, candidate, scoped)):
        raise SystemExit("CLEAN_DISPOSABLE_COPIES_REQUIRED")
    manifest = json.loads((work / "import-migration.json").read_text())
    changed = {item["path"]: item["imports"] for item in manifest["changed"]}
    restored = []
    for rel in sorted(LEGACY):
        if rel not in changed:
            raise SystemExit("LEGACY_IMPORT_NOT_FOUND: " + rel)
        paths = [p / rel for p in (base, candidate, scoped)]
        if any(not p.is_file() or p.is_symlink() or p.stat().st_size > 2 * 1024 * 1024 for p in paths):
            raise SystemExit("INVALID_LEGACY_SOURCE: " + rel)
        original = paths[0].read_text()
        rewritten, count = PATTERN.subn(lambda m: m[1] + m[2] + "gitplog" + m[2] + m[3], original)
        if count != changed[rel] or paths[1].read_text() != rewritten or paths[2].read_text() != rewritten:
            raise SystemExit("UNEXPECTED_FIXTURE_CONTENT: " + rel)
        paths[2].write_text(original)
        restored.append({"path": rel, "official_imports": count})
    for rel in ("package.json", "package-lock.json", "src/core/connection.js", "src/utils/gitplogRuntime.js", "src/utils/aiPollSdkVersion.js"):
        if (scoped / rel).read_bytes() != (candidate / rel).read_bytes():
            raise SystemExit("UNEXPECTED_SCOPE_CHANGE: " + rel)
    report = {"mode": "mixed_provider_offline_rehearsal", "restored_official_imports": restored,
              "other_rewritten_files": sorted(set(changed) - LEGACY),
              "full_substitution_candidate_unchanged": True, "live_delivery": False}
    (work / "scoped-import-report.json").write_text(json.dumps(report, indent=2))
    print("SCOPED_IMPORTS", json.dumps({"restored_files": len(restored), "remaining_rewritten_files": len(report["other_rewritten_files"]), "full_substitution_unchanged": True}))

if __name__ == "__main__":
    main()
