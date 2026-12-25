# Progressive text edit pilot

Inspired by the progressive edit concept in X4R1S3/baileys AIRich (reference commit a658277). This is an independent implementation using the current Baileys high-level text edit operation, not an AIRich native rich response or true model-token streaming.

Owner-only command: `7streamteste`. One ordinary quoted message and up to three sequential edits of its own returned key, separated by 1.5 seconds. No model, external API, new package, arbitrary destination, or protocol injection. Stops on uncertain delivery rather than resending. A successful submission does not establish iOS rendering; verify the final edited message on the actual client.
