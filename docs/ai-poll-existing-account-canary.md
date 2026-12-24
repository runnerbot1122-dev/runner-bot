# Existing-account poll acceptance canary

Baseline CI #325 passed at 71437f7d8869fbe429621aae7b0bbc5f7b589ac4 (330 main-suite passes, 21 skips, zero failures; all six independent schema tests passed). The standalone isolated-account CLI remains available. For an operator with only a personal number and an existing bot number, this branch now includes a separate existing-account acceptance canary. The personal phone is only the receiver, never linked.

## Before enabling

The new CI must pass. Use a controlled maintenance window, a verified rollback deployment, and a single-session process. The candidate codec changes the shared Baileys codec for the entire process, including incoming messages; risk of client rejection or account restrictions is not eliminated. Do not enable this on a shared multi-session installation. No production deployment has been made. The operator must knowingly configure the exact existing registered sender and exact private owner recipient, with consent, using private environment variables (never commit numbers or send credentials). Back up the existing session securely; do not copy it into a simultaneously active process.

Environment configuration (placeholders, not literal numbers):
```dotenv
BOT_DEV_POLL_ACCEPTANCE=true
BOT_DEV_POLL_TEST_SESSION=main
BOT_DEV_POLL_SINGLE_SESSION_ACK=true
BOT_DEV_POLL_TEST_SENDER=<bot number, country code + digits only>
BOT_DEV_POLL_TEST_RECIPIENT=<owner personal number, country code + digits only>
```
For an explicitly registered owner whose private messages use a LID, optionally set `BOT_DEV_POLL_TEST_RECIPIENT_LID` to that exact full `@lid` address in private environment variables. Independently verify that it belongs to the intended consenting recipient and is already authorized by the existing permission resolver. This selects exactly that LID as both command origin and delivery destination; the configured phone address is not used as a fallback. Never infer a phone-to-LID mapping from digits. Real client acceptance of LID delivery remains unverified. The standalone phone-only runner is unchanged.

Use the exact name of the saved session directory instead of main if different; never commit the account number. The experimental boot selects that one registered session before starting sockets, skips empty default directories, and refuses to enable the codec if other credentials exist or the target is missing, malformed, or unregistered. In that case it logs a generic warning and starts normally with the experimental flag disabled in-process. With a valid single-session boot, requests to create or restart any other session are rejected until restart without the flag. A misconfigured or unregistered sender does not install the experimental codec. The connection tracks session IDs seen in the process and refuses canary installation if more than one has been seen; while the codec is installed it blocks creation of another session until process restart. This is intentional and is not a guarantee about external replicas. The selected socket must be open, linked to the configured account, and match the configured private owner. The handler reauthorizes origin through the existing console permission resolver.

## Test commands

From the configured owner private chat, using the bot's actual prefix (7 below):
- 7polltest status
- 7polltest a
- confirmar polltest <ID returned by the bot>
- 7polltest b
- confirmar polltest <ID returned by the bot>
- 7polltest off

The two cases are fixed fictitious polls with five-minute expiry from preview, distinct selection counts and option-addition/privacy flags. Only one pending proposal for 60 seconds, a 15-minute trial window, at most one attempt per case per process, and no automatic retry on uncertainty. A reconnect clears pending confirmation. Expiry and scoped message lookup are checked. The existing store is bounded and in-memory; a process restart clears it, including attempted case history. The status reply never asserts that client delivery or privacy worked. Only use fictitious votes; do not test with sensitive data.

Off stops new experimental submissions in the process; it cannot recall a message already submitted or cancel a network request in flight. To fully disable and remove the experimental codec, set BOT_DEV_POLL_ACCEPTANCE=false and restart using the approved deployment. Existing experimental retry content may still be retrieved until expiry while the process remains running. No real client acceptance, account linking, deployment or live send was performed. Report each expected behavior using the manual acceptance checklist in ai-poll-live-acceptance.md. The current branch remains unapproved for broad production use.