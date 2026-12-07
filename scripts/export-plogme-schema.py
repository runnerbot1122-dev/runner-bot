"""Export only the integrity-pinned schema as data for an independent decoder."""
import importlib.util
import json
import re
import sys
from pathlib import Path

spec = importlib.util.spec_from_file_location("compare_poll_schema", Path(__file__).with_name("compare-poll-schema.py"))
audit = importlib.util.module_from_spec(spec)
spec.loader.exec_module(audit)
sources = audit.read_sources(Path(sys.argv[1]), audit.PLOGME)
schema = sources["package/WAProto/WAProto.proto"]
Path(sys.argv[2]).write_text(schema, encoding="utf-8")
generator = sources["package/lib/Utils/messages.js"]
# Report only narrowly scoped evidence of timestamp conversion, not package source.
lines = generator.splitlines()
hits = []
for i, line in enumerate(lines, 1):
    if "endDate" in line and "endTime" in line:
        hits.append({"line": i, "getTime": "getTime" in line,
                     "divide_by_1000": bool(re.search(r"/\s*1000\b", line)),
                     "floor": "Math.floor" in line,
                     "timestamp_helper": bool(re.search(r"unixTimestampSeconds|toUnixTimestamp", line))})
# Record only short syntactic facts around each option mapping. In particular,
# distinguish the legacy envelope from modern V5/V6 and seconds from milliseconds.
branches = []
for i,line in enumerate(lines):
    if not re.search(r"\b(?:endTime|hideParticipantName|allowAddOption)\s*:",line):
        continue
    if not re.search(r"\b(?:endDate|hideVoter|canAddOption)\b",line):
        continue
    previous = lines[max(0,i-35):i+1]
    envelopes = [(i-len(previous)+2+j, m.group(1)) for j,s in enumerate(previous)
                 for m in re.finditer(r"\b(pollCreationMessage(?:V\d+)?)\s*[:=]",s)]
    branches.append({"line":i+1,"field":re.search(r"\b(endTime|hideParticipantName|allowAddOption)\s*:",line).group(1),
                     "nearby_envelopes":envelopes[-3:],
                     "seconds_expression":bool(re.search(r"getTime\(\)\s*/\s*1000\b",line)),
                     "milliseconds_expression":"getTime()" in line and not bool(re.search(r"/\s*1000\b",line)),
                     "boolean_negation":bool(re.search(r"!\s*(?:message\.poll\.)?(?:hideVoter|canAddOption)\b",line))})
print(json.dumps({"schema_exported": True, "timestamp_conversion_indicators": hits,
                  "branch_mapping_evidence": branches, "executed_fork": False}))
