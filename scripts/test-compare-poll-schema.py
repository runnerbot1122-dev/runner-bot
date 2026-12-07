import importlib.util
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location("compare_poll_schema", Path(__file__).with_name("compare-poll-schema.py"))
audit = importlib.util.module_from_spec(spec)
spec.loader.exec_module(audit)
BASE = """
message Message {
    optional PollCreationMessage pollCreationMessage = 49;
    message PollCreationMessage {
        optional string name = 2;
        repeated Option options = 3;
        message Option {
            optional string optionName = 1;
        }
        optional uint32 selectableOptionsCount = 4;
    }
}
"""
class SchemaTests(unittest.TestCase):
    def test_nested_fields_not_confused_with_outer_fields(self):
        fields = audit.message_fields(BASE, "Message.PollCreationMessage")
        self.assertEqual(set(fields), {"name", "options", "selectableOptionsCount"})
        self.assertEqual(fields["options"], {"type":"Option","tag":3,"cardinality":"repeated"})
        self.assertEqual(set(audit.message_fields(BASE,"Message")), {"pollCreationMessage"})
    def test_schema_comparison_identifies_missing_and_conflicting_tags(self):
        proto = "package/WAProto/WAProto.proto"
        js = "package/lib/Utils/messages.js"
        p = BASE.replace("optional uint32 selectableOptionsCount = 4;", "optional uint32 selectableOptionsCount = 4; optional bool hideParticipantName = 7; optional uint64 endTime = 8;")
        b = BASE.replace("optional uint32 selectableOptionsCount = 4;", "optional uint32 selectableOptionsCount = 4; optional string other = 7;")
        result = audit.compare({proto:p,js:"hideParticipantName: poll.hideVoter"}, {proto:b})
        self.assertEqual(result["plogme_only_tag_collisions"]["hideParticipantName"], ["other"])
        self.assertEqual(result["plogme_only_tag_collisions"]["endTime"], [])
        self.assertFalse(result["mapping_evidence"]["hideVoter"]["wire_field_in_baileys"])
        self.assertEqual(result["mapping_evidence"]["hideVoter"]["same_line"],[1])
        self.assertFalse(result["transport_approved"])
    def test_unrelated_nested_poll_declaration_does_not_conflict(self):
        extra = "message Unrelated { message PollCreationMessage { optional bool extra = 1; } }"
        self.assertEqual(audit.message_fields(BASE+extra,"Message.PollCreationMessage"), audit.message_fields(BASE,"Message.PollCreationMessage"))
    def test_invalid_or_ambiguous_messages_fail(self):
        for source in ("message X {", "message X { optional bool a = 1; optional bool b = 1; }", "message X { optional bool a = 1; } message X { optional bool a = 1; }"):
            with self.assertRaises(ValueError):
                audit.message_fields(source,"X")

if __name__ == "__main__":
    unittest.main()
