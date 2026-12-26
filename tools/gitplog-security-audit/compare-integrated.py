"""Compare actual application lockfile audits. Do not execute SDK code."""
import json
import pathlib
import sys

EXPECTED = "sha512-LgJcyWAKMWGxaxGt7D6pouAbawNWp4N9aYuHrgCQ7ys8vPtbjiKz+/F8cb92UjLVu0PToRTJzv+v4SZa6V3W6Q=="
root = pathlib.Path(sys.argv[1]).resolve(strict=True)
if root.name != "gitplog-integrated-security":
    raise SystemExit("DISPOSABLE_AUDIT_ROOT_REQUIRED")

def read(mode):
    folder = root / mode
    lock = json.loads((folder / "package-lock.json").read_text())["packages"]
    audit = json.loads((folder / "audit.json").read_text())
    code = int((folder / "audit-exit.txt").read_text())
    if audit.get("error") or code not in (0, 1) or "vulnerabilities" not in audit or "vulnerabilities" not in audit.get("metadata", {}):
        raise SystemExit("AUDIT_INCOMPLETE: " + mode)
    entries = audit["vulnerabilities"]
    direct = {}
    for name, entry in entries.items():
        for via in entry.get("via", []):
            if isinstance(via, dict):
                key = str(via.get("source") or via.get("url"))
                direct[key] = {"package": name, "severity": via.get("severity"), "title": via.get("title"), "range": via.get("range"), "url": via.get("url")}
    # Match advisory package names to audit-reported installed paths and exact
    # versions. Missing lock entries stay explicit; do not infer a fix.
    for advisory in direct.values():
        affected = entries.get(advisory["package"], {})
        advisory["installed_nodes"] = [
            {"path": node, "version": lock.get(node, {}).get("version")}
            for node in sorted(set(affected.get("nodes", [])))
        ]
    return lock, {"severity_counts": audit["metadata"]["vulnerabilities"], "affected_packages": {name: {"severity": entry["severity"], "nodes": entry.get("nodes", [])} for name, entry in entries.items()}, "direct_advisories": direct}

base_lock, baseline = read("base")
candidate_lock, candidate = read("candidate")
entry = candidate_lock.get("node_modules/gitplog", {})
if entry.get("version") != "1.1.1" or entry.get("integrity") != EXPECTED:
    raise SystemExit("SDK_LOCK_MISMATCH")
before, after = baseline["direct_advisories"], candidate["direct_advisories"]
report = {
    "baseline": baseline,
    "candidate": candidate,
    "new_advisories": [after[key] for key in sorted(set(after) - set(before))],
    "shared_advisories": [after[key] for key in sorted(set(after) & set(before))],
    "baseline_only_advisories": [before[key] for key in sorted(set(before) - set(after))],
    "new_affected_packages": sorted(set(candidate["affected_packages"]) - set(baseline["affected_packages"])),
    "changed_existing_lock_entries": sorted(key for key in base_lock.keys() & candidate_lock.keys() if base_lock[key] != candidate_lock[key]),
    "gitplog_integrity_verified": True,
    "runtime_tested": False,
    "release_approved": False,
}
(root / "security-comparison.json").write_text(json.dumps(report, indent=2) + "\n")
print("BASELINE_SECURITY", json.dumps(baseline["severity_counts"]))
print("CANDIDATE_SECURITY", json.dumps(candidate["severity_counts"]))
print("NEW_ADVISORIES", json.dumps(report["new_advisories"]))
print("NEW_AFFECTED_PACKAGES", json.dumps(report["new_affected_packages"]))
print("BASELINE_DIRECT_ADVISORY_COUNT", len(before))
for key in sorted(before):
    advisory = before[key]
    if advisory["severity"] in ("high", "critical"):
        print("BASELINE_DIRECT_HIGH", json.dumps({"id": key, **advisory}))
for key in sorted(set(after) - set(before)):
    print("CANDIDATE_ADDED_DIRECT", json.dumps({"id": key, **after[key]}))
# Audit counts are package entries, not independent vulnerabilities. A zero
# count is not evidence of credential safety or client compatibility.
if candidate["severity_counts"].get("high", 0) or candidate["severity_counts"].get("critical", 0):
    raise SystemExit("HIGH_SEVERITY_SECURITY_REVIEW_REQUIRED")
print("NO_HIGH_OR_CRITICAL_AUDIT_ENTRIES; RELEASE_NOT_APPROVED")
