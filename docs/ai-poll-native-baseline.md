# Native poll delivery control

The advanced case A was submitted but the recipient did not see the poll. This is not a delivery success. Before further advanced experiments use the native Baileys sendMessage poll path without the candidate codec.

Set BOT_DEV_POLL_ACCEPTANCE=false and BOT_DEV_POLL_NATIVE_BASELINE=true only for the selected existing registered sender and the already authorized private recipient. Existing BOT_DEV_POLL_TEST_* settings are reused, including the explicit recipient LID if configured. The two modes are mutually exclusive for the native controller. No other account or chat is a fallback.

From the authorized private chat, with the actual prefix (7 below):

- 7pollbase status
- 7pollbase send
- 7pollbase confirm <eight-digit code returned in plain text within 60 seconds>
- 7pollbase status

One fixed native poll (Alfa/Beta, choice of one) may be attempted per process. No automatic retry after uncertain results. Commands use the existing independent owner permission resolver and exact bound session, socket, sender and private chat. Do not restart to repeat a failed or uncertain attempt.

The bounded observation window is ten minutes. The controller correlates messages.update status and message-receipt.update with the exact outgoing message ID, chat and fromMe; recipient receipts also require the exact configured address. Unmatched or differently addressed events are intentionally ignored. Logs contain only phase labels, not identifiers, text, or credentials. A local submission or SERVER_ACK does not prove receipt. Even DELIVERY_ACK or READ does not establish correct rendering of poll UI; record actual observation on the receiver. Absence of ACK is inconclusive. No candidate protobuf extensions, custom relayMessage, or codec patch are used by this native control.

Disable BOT_DEV_POLL_NATIVE_BASELINE and redeploy after the control. Retain the experimental flag false until the failure is understood. No production acceptance is implied by unit tests.
