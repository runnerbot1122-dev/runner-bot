"""Static inspection only: no archive extraction, imports, package scripts or JS execution."""
import argparse
import base64
import hashlib
import hmac
import json
import tarfile
from pathlib import Path

EXPECTED = base64.b64decode("2JT9/zOM1Rsjen/f+KMBKXYRrcrZVaRC0c6aFweBBqcr1a1UZR1oBH2ArVhZXed63ElDJNwWCrkqpvwkGHSEnA==")
MAX_ARCHIVE = 48 * 1024 * 1024
MAX_TOTAL = 192 * 1024 * 1024
MAX_SOURCE = 16 * 1024 * 1024
TOKENS = ("endDate", "endTime", "hideVoter", "hideParticipantName", "canAddOption", "allowAddOption", "pollCreationMessage", "selectableOptionsCount", "sendRichButtonGrid", "sendA2UICommandMenu", "sendPlogmeMessage")
RISK_MARKERS = ("process.env", "child_process", "execSync", "spawnSync", "homedir", "https.request", "fetch(", "eval(", "new Function(")

def inspect_archive(path, expected=EXPECTED):
    if path.stat().st_size > MAX_ARCHIVE:
        raise ValueError("archive size limit")
    with path.open("rb") as stream:
        digest = hashlib.file_digest(stream, "sha512").digest()
    if not hmac.compare_digest(digest, expected):
        raise ValueError("archive integrity mismatch")
    matches = {key: [] for key in TOKENS}
    risk = {key: 0 for key in RISK_MARKERS}
    entries, total, inspected = 0, 0, 0
    manifest = None
    seen = set()
    skipped = []
    with tarfile.open(path, "r:gz") as archive:
        for item in archive:
            entries += 1
            if entries > 12000:
                raise ValueError("archive entry limit")
            name = item.name
            parts = name.split("/")
            if (len(name) > 512 or parts[0] != "package" or
                len(parts) == 1 and not item.isdir() or
                any(part in ("", ".", "..") for part in parts) or
                "\\" in name or any(ord(ch) < 32 or 127 <= ord(ch) <= 159 for ch in name)):
                raise ValueError("unexpected archive path: " + ascii(name[:160]))
            if name in seen:
                raise ValueError("duplicate archive path: " + ascii(name[:160]))
            seen.add(name)
            if item.isdir():
                continue
            if not item.isfile():
                raise ValueError("unexpected non-regular archive member")
            total += item.size
            if total > MAX_TOTAL:
                raise ValueError("expanded archive limit")
            if not name.endswith((".js", ".cjs", ".mjs", ".ts", ".proto", ".json")):
                continue
            if item.size > MAX_SOURCE:
                skipped.append(name)
                continue
            stream = archive.extractfile(item)
            if stream is None:
                raise ValueError("unreadable archive member")
            with stream:
                source = stream.read(MAX_SOURCE + 1).decode("utf-8")
            inspected += 1
            if name == "package/package.json":
                manifest = json.loads(source)
            if name.endswith((".js", ".cjs", ".mjs")):
                for marker in RISK_MARKERS:
                    risk[marker] += source.count(marker)
            for token in TOKENS:
                if token not in source:
                    continue
                lines = [i for i, line in enumerate(source.splitlines(), 1) if token in line]
                if len(matches[token]) < 40:
                    matches[token].append({"path": name, "count": len(lines), "first_lines": lines[:8]})
    if not isinstance(manifest, dict) or manifest.get("name") != "plogme" or manifest.get("version") != "2.2.21":
        raise ValueError("unexpected manifest identity")
    scripts = manifest.get("scripts", {})
    if not isinstance(scripts, dict):
        raise ValueError("unexpected manifest scripts")
    lifecycle = [k for k in ("preinstall", "install", "postinstall", "prepare") if k in scripts]
    return {"version": "2.2.21", "integrity": "matched_cody_lock", "entries": entries,
            "bytes_uncompressed": total, "text_members_inspected": inspected,
            "skipped_large_members": skipped[:30], "skipped_large_count": len(skipped),
            "lifecycle_script_names": lifecycle, "poll_and_rich_symbols": matches,
            "lexical_risk_marker_counts": risk, "executed": False,
            "security_approved": False, "runtime_compatibility": "not_tested"}

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("archive", type=Path)
    args = parser.parse_args()
    print(json.dumps(inspect_archive(args.archive), indent=2, ensure_ascii=True))

if __name__ == "__main__":
    main()
