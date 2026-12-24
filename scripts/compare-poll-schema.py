"""Compare pinned protocol declarations as data, without importing either package."""
import argparse
import base64
import hashlib
import hmac
import json
import re
import tarfile
from pathlib import Path

PLOGME = ("plogme", "2.2.21", "2JT9/zOM1Rsjen/f+KMBKXYRrcrZVaRC0c6aFweBBqcr1a1UZR1oBH2ArVhZXed63ElDJNwWCrkqpvwkGHSEnA==")
BAILEYS = ("@whiskeysockets/baileys", "6.7.24", "Ljq7si+gsNIE9d5dP69E99TTQp+BxxPgitWvmZMXExGc1Ctr0SCDLFZmxRLUDC5HB0/Itw5uk+HJeBONrLP99Q==")
LIMIT = 48 * 1024 * 1024
TARGETS = {"package/package.json", "package/WAProto/WAProto.proto", "package/lib/Utils/messages.js", "package/lib/Socket/messages-send.js"}
FIELD = re.compile(r"^\s*(?:(optional|required|repeated)\s+)?([.\w]+)\s+(\w+)\s*=\s*(\d+)\s*(?:\[[^\]]*\])?\s*;", re.ASCII)

def read_sources(path, identity):
    if path.stat().st_size > LIMIT:
        raise ValueError("archive size")
    with path.open("rb") as stream:
        if not hmac.compare_digest(hashlib.file_digest(stream, "sha512").digest(), base64.b64decode(identity[2])):
            raise ValueError("integrity")
    found, total, seen = {}, 0, set()
    with tarfile.open(path, "r:gz") as archive:
        for i, entry in enumerate(archive):
            total += entry.size
            if i >= 12000 or total > 192*1024*1024:
                raise ValueError("archive limits")
            name = entry.name
            if name not in TARGETS:
                continue
            if name in seen or not entry.isfile() or entry.size > 8*1024*1024:
                raise ValueError("invalid source member")
            seen.add(name)
            with archive.extractfile(entry) as stream:
                found[name] = stream.read().decode("utf-8")
    manifest = json.loads(found["package/package.json"])
    if (manifest.get("name"), manifest.get("version")) != identity[:2]:
        raise ValueError("identity")
    return found

def message_fields(source, name):
    # Track qualified declaration paths, including nested message names.
    source = re.sub(r"/\*[\s\S]*?\*/|//[^\n]*", "", source)
    tokens = re.compile(r"\b(message|enum|oneof|service)\s+(\w+)\s*\{|[{}]")
    stack, starts = [], []
    for token in tokens.finditer(source):
        if token.group(1):
            parent = ".".join(x for x in stack if x)
            qualified = (parent + "." if parent else "") + token.group(2)
            if token.group(1) == "message" and qualified == name:
                starts.append(token)
            stack.append(token.group(2))
        elif token.group() == "{":
            stack.append(None)
        elif stack:
            stack.pop()
    if len(starts) != 1:
        raise ValueError("message declaration unavailable or ambiguous: " + name)
    tail = source[starts[0].end():]
    depth, start, fields = 1, 0, {}
    for i, char in enumerate(tail):
        if char == "{":
            depth += 1
        elif char == "}":
            depth -= 1
            if depth == 0:
                break
            if depth == 1:
                start = i + 1
        elif char == ";" and depth == 1:
            match = FIELD.fullmatch(tail[start:i+1].strip())
            start = i + 1
            if match:
                cardinality, kind, field, number = match.groups()
                number = int(number)
                if field in fields or any(v["tag"] == number for v in fields.values()):
                    raise ValueError("duplicate field")
                fields[field] = {"type": kind, "tag": number, "cardinality": cardinality or "implicit"}
    if depth != 0 or not fields:
        raise ValueError("incomplete message")
    return fields

def compare(plogme, baileys):
    proto = "package/WAProto/WAProto.proto"
    p, b = plogme[proto], baileys[proto]
    envelope_p = {k:v for k,v in message_fields(p, "Message").items() if re.fullmatch(r"pollCreationMessage(?:V\d+)?", k)}
    envelope_b = {k:v for k,v in message_fields(b, "Message").items() if re.fullmatch(r"pollCreationMessage(?:V\d+)?", k)}
    def resolve_poll(source, envelopes):
        envelope = envelopes.get("pollCreationMessage")
        if not envelope:
            raise ValueError("missing poll envelope")
        kind = envelope["type"].removeprefix(".").removeprefix("proto.")
        if kind == "PollCreationMessage":
            try:
                return message_fields(source, "Message.PollCreationMessage")
            except ValueError as exc:
                if not str(exc).startswith("message declaration unavailable or ambiguous:"):
                    raise
                return message_fields(source, kind)
        return message_fields(source, kind)
    poll_p = resolve_poll(p, envelope_p)
    poll_b = resolve_poll(b, envelope_b)
    common = {k:{"plogme":v,"baileys":poll_b[k],"same":v==poll_b[k]} for k,v in poll_p.items() if k in poll_b}
    additions = {k:v for k,v in poll_p.items() if k not in poll_b}
    collisions = {k:[old for old,field in poll_b.items() if field["tag"]==v["tag"]] for k,v in additions.items()}
    generator = plogme["package/lib/Utils/messages.js"]
    mappings = {}
    for public, wire in (("endDate","endTime"),("hideVoter","hideParticipantName"),("canAddOption","allowAddOption")):
        lines = generator.splitlines()
        # Record co-occurrence and nearby references, not executable third-party code.
        mappings[public] = {"candidate_wire_name":wire,
            "same_line": [i for i,line in enumerate(lines,1) if public in line and wire in line][:12],
            "public_reference_lines":[i for i,line in enumerate(lines,1) if public in line][:12],
            "wire_reference_lines":[i for i,line in enumerate(lines,1) if wire in line][:12],
            "wire_field_in_baileys":wire in poll_b}
    return {"plogme_poll_fields":poll_p,"baileys_poll_fields":poll_b,"common":common,
            "plogme_only_fields":additions,"plogme_only_tag_collisions":collisions,
            "plogme_envelopes":envelope_p,"baileys_envelopes":envelope_b,
            "mapping_evidence":mappings,"runtime_tested":False,"transport_approved":False}

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("plogme", type=Path)
    parser.add_argument("baileys", type=Path)
    args = parser.parse_args()
    print(json.dumps(compare(read_sources(args.plogme,PLOGME),read_sources(args.baileys,BAILEYS)), indent=2, ensure_ascii=True))

if __name__ == "__main__":
    main()
