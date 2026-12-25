import base64, hashlib, json, pathlib, re, sys, tarfile, urllib.request
root=pathlib.Path(sys.argv[1])
root.mkdir(parents=True,exist_ok=True)
candidates=[("@whiskeysockets/baileys","7.3.0"),("@cielstave/baileys","1.0.0")]
methods=("sendRichResponse","buildAIRichResponse","sendRichAIResponse","sendTable","sendUnifiedTable","sendInteractiveTable")
def fetch(url,limit):
    with urllib.request.urlopen(url,timeout=60) as r:
        if r.geturl().split("/")[2]!="registry.npmjs.org":raise RuntimeError("unexpected registry redirect")
        data=r.read(limit+1)
    if len(data)>limit:raise RuntimeError("registry size limit")
    return data
results=[]
for name,version in candidates:
    from urllib.parse import quote,urlsplit
    meta=json.loads(fetch("https://registry.npmjs.org/"+quote(name,safe="@")+"/"+version,2*1024*1024))
    assert meta["name"]==name and meta["version"]==version
    dist=meta["dist"]
    url=dist["tarball"]
    assert urlsplit(url).scheme=="https" and urlsplit(url).hostname=="registry.npmjs.org"
    data=fetch(url,64*1024*1024)
    integrity="sha512-"+base64.b64encode(hashlib.sha512(data).digest()).decode()
    assert integrity==dist["integrity"],name
    path=root/(name.split("/")[0].lstrip("@")+"-"+version+".tgz")
    path.write_bytes(data)
    files=0
    total=0
    matches={}
    licenseFiles=[]
    manifest=None
    with tarfile.open(path,"r:gz") as tar:
        for m in tar:
            if not m.isfile():continue
            files+=1
            total+=m.size
            if files>30000 or total>250*1024*1024 or m.size>40*1024*1024:raise RuntimeError("archive limit")
            if re.search(r"(^|/)(LICENSE|COPYING)(\.[^/]*)?$",m.name,re.I):licenseFiles.append(m.name)
            if m.name=="package/package.json":manifest=json.loads(tar.extractfile(m).read())
            if not (m.name.endswith(".d.ts") or m.name.lower().endswith(".md")):continue
            s=tar.extractfile(m).read().decode("utf-8","replace")
            for method in methods:
                if re.search(r"\b"+method+r"\b",s):
                    matches.setdefault(method,[]).append({"path":m.name,"kind":"type" if m.name.endswith(".d.ts") else "documentation"})
    assert manifest and manifest["name"]==name and manifest["version"]==version
    result={"name":name,"version":version,"integrity":integrity,"integrityVerified":True,"license":manifest.get("license"),"licenseFiles":licenseFiles,"engines":manifest.get("engines"),"repository":manifest.get("repository"),"lifecycleNames":[k for k in manifest.get("scripts",{}) if k in ("preinstall","install","postinstall","prepare")],"directDependencies":manifest.get("dependencies",{}),"files":files,"bytes":total,"publicMethodReferences":matches}
    results.append(result)
    print("SDK_CANDIDATE "+json.dumps(result,separators=(",",":")))
(root/"comparison.json").write_text(json.dumps(results,indent=2)+"\n")
