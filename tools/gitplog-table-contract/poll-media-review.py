"""Identify poll media handling in the exact published SDK without execution.

Report source locations and semantic indicators, not copied implementation.
"""
import base64, hashlib, json, pathlib, re, sys, tarfile
EXPECTED="LgJcyWAKMWGxaxGt7D6pouAbawNWp4N9aYuHrgCQ7ys8vPtbjiKz+/F8cb92UjLVu0PToRTJzv+v4SZa6V3W6Q=="
p=pathlib.Path(sys.argv[1])
assert base64.b64encode(hashlib.sha512(p.read_bytes()).digest()).decode()==EXPECTED
patterns={
 "poll_input":r"\b(?:content|message|poll|restContent)(?:\?\.|\.)poll\b|['\"]poll['\"]\s+in\s+",
 "option_values":r"\bpoll(?:\?\.|\.)values\b|\boptionName\b",
 "image_input":r"\b(?:option|value|item|opt)(?:\?\.|\.)image\b",
 "media_prepare":r"\b(?:prepareWAMessageMedia|generateWAMessageContent|waUploadToServer)\b",
 "image_fields":r"\b(?:optionImage|imageMessage|imageMetadata|imageUrl|jpegThumbnail|pollOptionImage|image)\b",
 "send_entry":r"\bsendMessage\s*[:=(]",
}
files=[]
option_schema=[]
with tarfile.open(p,"r:gz") as t:
 for m in t:
  if not m.isfile() or m.size>32*1024*1024:continue
  if not m.name.endswith((".js",".d.ts",".proto")):continue
  if not (m.name.startswith("package/lib/") or m.name.startswith("package/WAProto/")):continue
  s=t.extractfile(m).read().decode("utf8","replace")
  if "/WAProto/" in m.name:
   if m.name.endswith(".d.ts"):
    for match in re.finditer(r"(?:interface IOption|class Option)\s+(?:implements[^{]+)?\{([^}]{1,16000})\}",s):
     if "optionName" not in match.group(1):continue
     fields=re.findall(r"(?m)^\s*(?:public\s+)?([A-Za-z_$][\w$]*)\??\s*:",match.group(1))
     option_schema.append({"file":m.name,"line":s.count("\n",0,match.start())+1,"fields":sorted(set(fields))})
   continue
  if not re.search(r"\bpoll\b|PollCreationMessage",s):continue
  lines=s.splitlines()
  hits=[]
  declarations=[]
  for j,line in enumerate(lines):
   match=re.search(r"^\s*(?:export\s+)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)|^\s*(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?\(",line)
   if match:declarations.append((j+1,next(v for v in match.groups() if v)))
  for i,line in enumerate(lines):
   direct=[k for k,p in patterns.items() if re.search(p,line)]
   if not any(k in direct for k in ("poll_input","option_values","image_input")):continue
   local="\n".join(lines[max(0,i-15):i+16])
   near=[k for k,p in patterns.items() if re.search(p,local)]
   hints=[{"line":n,"name":v} for n,v in declarations if n<=i+1]
   hits.append({"line":i+1,"direct":direct,"near":near,"nearest_declaration_hint":hints[-1] if hints else None})
  if hits:
   files.append({"file":m.name,"hits":hits[:80],"total_hits":len(hits)})
report={"archive_verified":True,"sdk":"gitplog@1.1.1","files":files,"option_schema":option_schema,"limits":"Lexical evidence and declared fields only. No source copied, runtime, upload or delivery test."}
pathlib.Path(sys.argv[2]).write_text(json.dumps(report,indent=2)+"\n")
print("GITPLOG_POLL_MEDIA_SOURCE_REVIEW",json.dumps({"files":len(files),"option_schema":option_schema}))
for item in files:
 if "/Socket/" in item["file"] or "/Utils/messages" in item["file"]:
  print("GITPLOG_POLL_MEDIA_LOCATIONS",json.dumps(item))
