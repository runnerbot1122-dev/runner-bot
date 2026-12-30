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
