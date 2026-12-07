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
print(json.dumps({"schema_exported": True, "timestamp_conversion_indicators": hits, "executed_fork": False}))
