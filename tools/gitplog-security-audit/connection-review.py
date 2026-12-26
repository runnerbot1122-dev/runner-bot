"""Targeted static review of exact published SDK; no extraction/execution.

Reports source locations and lexical indicators only. A match is not a
data-flow proof; dynamic behavior and dependency reachability require review.
"""
import base64, hashlib, json, pathlib, re, sys, tarfile, urllib.parse

EXPECTED="LgJcyWAKMWGxaxGt7D6pouAbawNWp4N9aYuHrgCQ7ys8vPtbjiKz+/F8cb92UjLVu0PToRTJzv+v4SZa6V3W6Q=="
NETWORK=re.compile(r"\b(?:fetch|request|axios(?:\.\w+)?|WebSocket|connect|https?\.get|https?\.request)\s*\(")
AUTH=re.compile(r"\b(?:authState|creds|signedIdentityKey|noiseKey|registrationId|pairingCode|advSecretKey|useMultiFileAuthState)\b")
URL=re.compile(r"(?:https?|wss?)://[A-Za-z0-9.-]+(?::\d+)?")
SINKS={
 "button_or_link":r"buttonParamsJson|buttonUrl|cta_url|display_text|urlButton|externalAdReply",
 "outbound_call":r"\b(?:fetch|axios|WebSocket|https?\.request|https?\.get)\s*\(",
 "file_write":r"\b(?:writeFile|writeFileSync|appendFile)\s*\(",
 "logging":r"\b(?:console|logger)\.",
 "auth":AUTH.pattern,
}
FUNCTION=re.compile(r"^\s*(?:(?:export\s+)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)|(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>)")
def flags(text):
 return [name for name,pattern in SINKS.items() if re.search(pattern,text,re.I)]
def scan(archive):
 assert base64.b64encode(hashlib.sha512(archive.read_bytes()).digest()).decode()==EXPECTED
 hosts=[]; calls=[]; auth_files=[]; manifest=None
 with tarfile.open(archive,"r:gz") as t:
  for m in t:
   if not m.isfile() or m.size>32*1024*1024: continue
   if m.name=="package/package.json":
    manifest=json.load(t.extractfile(m));continue
   if not m.name.endswith((".js",".cjs",".mjs")):continue
   lines=t.extractfile(m).read().decode("utf-8","replace").splitlines()
   function=None
   auth_count=0
   for i,line in enumerate(lines):
    f=FUNCTION.search(line)
    if f:function=next(x for x in f.groups() if x)
    if AUTH.search(line):auth_count+=1
    context="\n".join(lines[max(0,i-6):i+7])
    for u in URL.findall(line):
     host=urllib.parse.urlsplit(u).hostname
     if not host:continue
     if host=="whatsapp.com" or host.endswith(".whatsapp.com") or host=="whatsapp.net" or host.endswith(".whatsapp.net"):continue
     hosts.append({"host":host,"file":m.name,"line":i+1,"nearest_function_hint":function,"line_flags":flags(line),"local_flags":flags(context)})
    if NETWORK.search(line) and (AUTH.search(context) or "/Socket/" in m.name):
     calls.append({"file":m.name,"line":i+1,"nearest_function_hint":function,"line_flags":flags(line),"local_flags":flags(context)})
   if auth_count:auth_files.append({"file":m.name,"matching_lines":auth_count})
 assert manifest and manifest["name"]=="gitplog" and manifest["version"]=="1.1.1"
 return {"package":"gitplog@1.1.1","integrity_verified":True,"non_whatsapp_literal_locations":hosts,"socket_or_auth_adjacent_network_indicators":calls,"auth_reference_files":auth_files,"limitations":"Lexical locations only. Nearest function is a heuristic, not scope analysis. No runtime, network, credential or reachability proof."}
if __name__=="__main__":
 report=scan(pathlib.Path(sys.argv[1]))
 pathlib.Path(sys.argv[2]).write_text(json.dumps(report,indent=2)+"\n")
 print("GITPLOG_TARGETED_REVIEW",json.dumps({"integrity_verified":report["integrity_verified"],"non_whatsapp_literals":len(report["non_whatsapp_literal_locations"]),"network_indicators":len(report["socket_or_auth_adjacent_network_indicators"]),"auth_files":len(report["auth_reference_files"])}))
 for item in report["non_whatsapp_literal_locations"]:
  if item["host"]=="pair.crysnovax.link": print("GITPLOG_PAIR_REFERENCE",json.dumps(item))
