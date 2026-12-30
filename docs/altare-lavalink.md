# Lavalink on Altare (opt-in)

This candidate keeps Gitplog, the existing play buttons and the frozen root package-lock unchanged. It does not alter the approved release manifest or the WhatsApp session. Use only media you own or have permission to redistribute. The YouTube provider can still reject requests; no cookies, authentication workaround or automatic fallback is included.

## Host preflight
In the Altare terminal (not WhatsApp), run:
```sh
java -version
ffmpeg -version
ffprobe -version
node -v
```
A Java 17+ runtime and an FFmpeg build with libopus are required. The Java process must run alongside the Node process in the same network namespace. If the hosting panel permits only Node, request a supported Java service from the host before enabling the provider.

## Install
Create a persistent directory outside the bot's disposable release checkout, e.g. $HOME/runner-lavalink. Download a Lavalink v4 jar from https://github.com/lavalink-devs/Lavalink/releases and copy deploy/lavalink/application.yml next to it. Run the server from that directory, setting LAVALINK_PASSWORD as an environment secret (not in git). Launch via a supported persistent service or terminal:
```sh
java -Xms128M -Xmx512M -jar Lavalink.jar
```
Install the exact SDK in the persistent directory, separately from the frozen bot dependencies:
```sh
mkdir -p "$HOME/runner-lavalink-client"
npm install --prefix "$HOME/runner-lavalink-client" --save-exact --ignore-scripts lavalink-client@2.10.0
```
Keep the generated SDK lockfile for subsequent npm ci deployments. Set the bot's existing persistent .env (do not commit it):
```dotenv
PLAY_PROVIDER=lavalink
LAVALINK_PORT=2333
LAVALINK_PASSWORD=<same secret as server>
LAVALINK_CLIENT_DIR=<absolute path to persistent runner-lavalink-client directory>
```
The SDK is loaded lazily, without Discord voice connections. Verify the server's /v4/info with the Authorization header before enabling. Test search, then audio and document buttons with a short original or licensed recording. No public port forwarding is needed. To roll back the provider, remove PLAY_PROVIDER or set it to local and restart the bot. The in-memory queue permits one active task, 19 waiting globally and four per chat. Restarting clears the queue. The existing release approval process must be completed before deploying the candidate through 7update. No live Altare test has been performed.

## Panel-only media verification
After the portable setup succeeds, upload `scripts/altare-lavalink-media-test.cjs` temporarily as the startup index (preserve the original launcher). It installs the SDK under `runner-lavalink-runtime/client`, uses the existing verified runtime, converts synthetic audio, and tests YouTube metadata search. Optional: create `runner-lavalink-runtime/authorized-video-id.txt` containing only the 11-character ID of a short video you own or have permission to download and redistribute, subject to platform terms. If present, the script tests the real stream and conversion; otherwise it explicitly reports the stream as skipped. It never sends messages or changes the bot/session. Restore the original launcher after the test.

## Docker / OAuth deployment candidate
The original portable configuration remains untouched. The separate files under
`deploy/lavalink/docker/` pin the official Ubuntu Java 17 image and the plugin
1.18.2. WEB handles regular search, MUSIC handles YouTube Music search, and TV
supports OAuth. OAuth is optional as an architectural choice but this Docker
profile requires an already authorized, valid refresh token; it does not
generate one or work around provider denials. Never commit or share credentials.
Run Compose only on an authorized Docker host. Keep port 2333 loopback-bound.
For a separately hosted bot, a trusted TLS reverse proxy with WebSocket support
and port 443 is required; no public unauthenticated port or plaintext password.
Set `LAVALINK_HOST` and `LAVALINK_SECURE=true` for the TLS endpoint.
Optional control-plane WebSocket: `LAVALINK_WEBSOCKET=true` and an authorized
numeric `LAVALINK_CLIENT_ID`. The REST adapter remains independent of a Discord
player. The bot must also configure `PLAY_AUTHORIZED_IDS` as a comma-separated
list of videos it may download and redistribute under applicable platform terms.
The menu and existing Gitplog sender remain unchanged. This is a draft,
not an approved deployment. No Docker availability on Altare or OAuth
credential has been confirmed. The portable setup retains its original
loopback-only, OAuth-disabled configuration and can still be used for diagnostics.

## Portable OAuth profile preflight
For an Altare panel without a terminal, `scripts/altare-lavalink-oauth-test.cjs`
checks Docker availability and verifies the cached Java/JAR/SDK without installing
anything again. It exits with OAUTH_TOKEN_NOT_CONFIGURED unless an already
authorized refresh token is provided as a private environment variable
`YOUTUBE_REFRESH_TOKEN`. Do not paste credentials into chat, GitHub, logs,
or a publicly readable file. The script never generates tokens or initiates login.
If a permitted credential and an authorized video fixture are present, the script
uses a temporary loopback-only profile, checks REST/plugin readiness, tests that
single stream and stops the process. It preserves the previous application.yml
and the WhatsApp launcher/session. OAuth configuration alone does not prove
successful authentication. Do not activate the production provider unless the
real stream and Gitplog delivery have passed. Docker is not required for this
portable profile.

## Optional device authorization
The plugin's documented device flow can request access to an account. It is a
third-party integration and the upstream project warns that account restrictions
or termination are possible. Only proceed for a use permitted by YouTube and
with an account you are authorized to use; do not use this to evade restrictions.
The panel-only `scripts/altare-lavalink-oauth-enroll.cjs` runs an isolated
loopback profile and permits only known Google/YouTube HTTPS verification URLs.
It shows a short-lived device code in the private hosting console, never a
refresh token. It uses console-only Java logging, stores the credential in
`runner-lavalink-runtime/lavalink-4.3.0/.youtube-refresh-token` with mode 0600,
and terminates the Java child after enrollment or failure. Do not share console
screenshots containing the device code or share the token file. Review consent
and deny it if unexpected. The existing OAuth profile test can read this private
file. No stream or production activation is implied by enrollment.

### Enrollment startup failures
The isolated profile is loaded with Spring's additional-location option,
preserving the default classpath configuration. On startup failure the panel
reports allowlisted diagnostic categories and the child exit code/signal.
No raw logs, token strings, device authorization codes or credentials are
included in the failure report. If Java fails, do not retry authentication
until the startup cause is understood. No change is made to production.

## Authentication-only follow-up
After a media request is denied, the panel diagnostic verifies the plugin's refresh event and REST readiness without resolving or downloading media again. It reports fixed labels only, never upstream messages or credentials. A successful refresh does not imply playback permission. Stop if the provider refuses access; do not use alternate accounts or client switching to evade restrictions.

## Local audio proof (no upstream media)
`scripts/altare-lavalink-local-proof.cjs` uses the cached Java 21 and Lavalink
4.3.0 runtime in an isolated local-source-only profile. It creates a two-second
synthetic WAV, asks Lavalink for local-file metadata via the SDK and converts the
same shared file with the real FFmpeg/FFprobe adapter. No OAuth token or YouTube
request is used. The generic Lavalink REST API does not return raw audio bytes;
the shared file is the source here, not a Lavalink HTTP audio stream.
The CI test exercises real Gitplog protobuf generation and the current
sendNYXMedia sender with simulated upload/relay callbacks. Neither test sends a
real WhatsApp message or establishes that the YouTube provider can deliver audio.
The existing production launcher and provider selection remain unchanged.

## Live Gitplog pilot
The candidate adds the owner-only private command `audioteste audio` or
`audioteste documento`. It generates a quiet two-second original tone, validates
Opus, and uses the existing Gitplog sender. No external media or credentials
are used. It rejects AI/internal calls, enforces a cooldown, and does not retry
uncertain delivery. A successful submission is not evidence of client playback.
This command is only available after a reviewed release; do not install the
whole unapproved PR over the live bot. Verify playback manually in the owner DM.
