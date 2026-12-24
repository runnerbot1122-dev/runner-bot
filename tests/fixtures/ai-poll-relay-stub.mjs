import fixture from "./ai-poll-relay-fixture.js";
export function makeGroupsSocket() {
    return fixture.consumeSyntheticSocket();
}
export function makeNewsletterSocket(sock) {
    return sock;
}
