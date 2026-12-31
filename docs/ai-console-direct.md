# Direct developer console

The live WhatsApp handler accepts owner-originated raw JavaScript (`$ code`), Python (`~ code`), message inspection (`$m.quoted`) and pasted command previews. The old chat activation and virtual shell control interface is no longer routed in production. The underlying modules remain for existing internal tests and integrations. Set BOT_DEV_CONSOLE=true in trusted deployment configuration; a configured isolated worker is required for execution. Group requests are supported for the verified owner unless BOT_DEV_GROUP_RUNTIME=false. The result is public to the originating conversation. An optional BOT_DEV_WHATSAPP_BRIDGE=true enables validated current-chat text and poll delivery. Arbitrary host shell and raw live socket access are not provided. Existing worker limits, message deduplication and timeout controls remain in effect.

The interface is independently implemented, inspired by CODY's observable behavior; no CODY code is copied. This change does not deploy the bot or configure a worker.

Direct text delivery accepts the exact `sock.sendMessage(m.chat, {text: 'hello'}, {quoted: m})` form, including in authorized groups, without a worker. Only the originating chat and command message are eligible; no arbitrary socket methods are exposed. Bridge enablement is still required.

Location card tests also accept `sock.sendLocationButtonCard(m.chat, {title: 'Bot Online', subtitle: 'Teste', text: 'Menu', thumbnail: 'menu-image'})`. The existing Gitplog adapter uses the project's local artwork and registered menu buttons; external file paths, URLs and arbitrary action IDs are not accepted. Group delivery uses the same authorization and deduplication as text.
