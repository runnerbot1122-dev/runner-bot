"""Rehearse explicit Gitplog imports in a disposable Runner checkout only."""
import json
import pathlib
import re
import sys

PATTERN = re.compile(r"""(\brequire\s*\(\s*)(['"])@whiskeysockets/baileys\2(\s*\))""")
PRESERVE = {"src/utils/aiPollSdkVersion.js"}
def main():
    root=pathlib.Path(sys.argv[1]).resolve(strict=True)
    output=pathlib.Path(sys.argv[2])
    if root.name!="candidate" or root.parent.name!="runner-gitplog-candidate" or (root/".git").exists():
        raise SystemExit("DISPOSABLE_CANDIDATE_REQUIRED")
    manifest=json.loads((root/"package.json").read_text())
    if manifest.get("dependencies",{}).get("gitplog")!="1.1.1":
        raise SystemExit("EXACT_GITPLOG_DEPENDENCY_REQUIRED")
    changed=[]
    remaining=[]
    for folder in ("src","tests"):
        for p in sorted((root/folder).rglob("*.js")):
            if p.is_symlink() or any(x in ("node_modules","sessions","storage") for x in p.relative_to(root).parts):
                continue
            rel=p.relative_to(root).as_posix()
            if p.stat().st_size>2*1024*1024: continue
            text=p.read_text()
            if rel not in PRESERVE:
                updated,n=PATTERN.subn(lambda m:m[1]+m[2]+"gitplog"+m[2]+m[3],text)
                if n:
                    p.write_text(updated)
                    changed.append({"path":rel,"imports":n})
                    text=updated
            if "@whiskeysockets/baileys" in text:
                remaining.append({"path":rel,"identity_guard_preserved":rel in PRESERVE})
    if not changed: raise SystemExit("NO_IMPORTS_MIGRATED")
    output.write_text(json.dumps({"changed":changed,"remaining_reference_files":remaining,"guard_preserved":sorted(PRESERVE)},indent=2))
    print("EXPLICIT_IMPORT_FILES",len(changed))
    print("EXPLICIT_IMPORT_COUNT",sum(x["imports"] for x in changed))
    print("REMAINING_REFERENCE_FILES",len(remaining))
if __name__=="__main__":
    main()
