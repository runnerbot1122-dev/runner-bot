import base64, hashlib, json, pathlib, re, sys, tarfile

p=pathlib.Path(sys.argv[1])
expected="LgJcyWAKMWGxaxGt7D6pouAbawNWp4N9aYuHrgCQ7ys8vPtbjiKz+/F8cb92UjLVu0PToRTJzv+v4SZa6V3W6Q=="
assert base64.b64encode(hashlib.sha512(p.read_bytes()).digest()).decode()==expected
methods=("sendRichAIResponse","sendTable","sendUnifiedTable","sendInteractiveTable")
fields=("table","title","headers","rows","footer","footerText","sections","renderRichResponse")
result={"package":"gitplog@1.1.1","archiveVerified":True,"docs":{},"types":{},"publicBuilders":[],"limitations":"Textual contract review only; no delivery or rendering evidence. No source copied, no code executed."}
with tarfile.open(p,"r:gz") as t:
    for m in t:
        if not m.isfile() or m.size>32*1024*1024: continue
        if not (m.name.lower().endswith(".md") or m.name.endswith(".d.ts")): continue
        s=t.extractfile(m).read().decode("utf-8","replace")
        if m.name.lower().endswith(".md"):
            blocks=re.findall(r"\x60{3}[^\n]*\n([\s\S]*?)\x60{3}",s)
            for method in methods:
                for block in blocks:
                    # Each fenced example may contain multiple public calls; report identifiers only.
                    if not re.search(r"\b"+method+r"\s*\(",block):continue
                    hits=[f for f in fields if re.search(r"\b"+f+r"\s*:",block)]
                    result["docs"].setdefault(method,[]).append({"file":m.name,"fieldsInExample":hits,"hasTableObject":bool(re.search(r"\btable\s*:\s*\{",block)),"hasRowsArray":bool(re.search(r"\brows\s*:\s*\[",block)),"explicitCompatibilityOption":bool(re.search(r"\brenderRichResponse\s*:\s*(?:true|false)",block))})
        else:
            lines=s.splitlines()
            for method in methods:
                for i,line in enumerate(lines):
                    if not re.search(r"\b"+method+r"\s*[:(]",line):continue
                    window="\n".join(lines[i:i+45])
                    result["types"].setdefault(method,[]).append({"file":m.name,"line":i+1,"fieldsNearby":[f for f in fields if re.search(r"\b"+f+r"\??\s*:",window)],"hasAny":bool(re.search(r"\bany\b",line))})
            # Find declarations for pure public content builders rather than sender hooks.
            for match in re.finditer(r"\bexport\s+(?:declare\s+)?(?:function|const)\s+([A-Za-z_$][\w$]*(?:Rich|Table)[\w$]*)",s):
                name=match.group(1)
                if re.match(r"^(build|create|generate|normalize|encode)",name,re.I):
                    result["publicBuilders"].append({"name":name,"file":m.name})
result["publicBuilders"]=result["publicBuilders"][:100]
print("GITPLOG_TABLE_CONTRACT "+json.dumps(result,separators=(",",":")))
p.with_name("table-contract.json").write_text(json.dumps(result,indent=2)+"\n")
