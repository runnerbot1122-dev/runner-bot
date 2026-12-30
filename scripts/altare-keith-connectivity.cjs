"use strict";
const https = require("node:https");
const { performance } = require("node:perf_hooks");

const targets = [
  ["KEITH", "https://keithhostdeploysite-a8kpl608-dc294965e2c7.herokuapp.com/"],
  ["API_CLOUD", "https://api-cloud.my.id/"]
];

function probe(label, url) {
  return new Promise(resolve => {
    const started = performance.now();
    let done = false;
    let req;
    const finish = (result) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      console.log("[API_CHECK] " + label + " " + result + " elapsed_ms=" + Math.round(performance.now() - started));
      resolve();
    };
    const timer = setTimeout(() => {
      finish("ERROR code=TIMEOUT");
      req?.destroy();
    }, 20000);
    try {
      req = https.request(url, {method:"HEAD", agent:false, headers:{"User-Agent":"Altare-Connectivity-Check/1.0"}}, res => {
        finish("HTTP status=" + res.statusCode);
        res.destroy();
      });
      req.on("socket", socket => {
        socket.once("lookup", err => console.log("[API_CHECK] " + label + " DNS " + (err ? "ERROR" : "OK")));
        socket.once("secureConnect", () => console.log("[API_CHECK] " + label + " TLS OK"));
      });
      req.on("error", err => {
        const code = /^[A-Z0-9_]{1,50}$/.test(err.code || "") ? err.code : "UNKNOWN";
        finish("ERROR code=" + code);
      });
      req.end();
    } catch {
      finish("ERROR code=REQUEST_SETUP_FAILED");
    }
  });
}
async function main() {
  console.log("[API_CHECK] START node=" + process.versions.node);
  for (const [label, url] of targets) await probe(label, url);
  console.log("[API_CHECK] DONE — diagnostic only; no media or session accessed");
}
main().catch(() => { console.error("[API_CHECK] FAILED"); process.exitCode = 1; });
