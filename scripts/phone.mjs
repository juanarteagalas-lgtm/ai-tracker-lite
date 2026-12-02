#!/usr/bin/env node
/**
 * Opens the app on a phone. Phones only allow the camera on secure (https) pages, so this starts
 * the built app and a free, temporary Cloudflare link to it, then prints the link and a QR code.
 *
 * - The link works while this keeps running, and is new each time. Ctrl+C stops both.
 * - Anyone with the link can open the app, but nothing is stored here: counts and video stay in
 *   each phone's own browser.
 * - Needs cloudflared (`brew install cloudflared`). A QR code is shown if qrencode is installed.
 *
 * Run with `npm run phone`, which builds the app first.
 */
import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const PORT = Number(process.env.PHONE_PORT ?? 3301);
const web = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const has = (bin) => spawnSync(bin, ["--version"], { stdio: "ignore" }).status === 0;

if (!has("cloudflared")) {
  console.error("This needs cloudflared, which makes the secure link. Install it with:\n\n  brew install cloudflared\n");
  process.exit(1);
}
if (!existsSync(path.join(web, ".next", "BUILD_ID"))) {
  console.error("The app isn't built yet. Run npm run phone, which builds it first.");
  process.exit(1);
}

const children = [];
const stop = (code = 0) => {
  for (const c of children) c.kill("SIGTERM");
  process.exit(code);
};
process.on("SIGINT", () => stop(0));
process.on("SIGTERM", () => stop(0));

const server = spawn(path.join(web, "node_modules", ".bin", "next"), ["start", "-p", String(PORT), "-H", "127.0.0.1"], { cwd: web, stdio: ["ignore", "pipe", "pipe"] });
children.push(server);
server.stderr.on("data", (d) => process.stderr.write(d));
server.on("exit", (code) => {
  console.error(`The app stopped (${code}).`);
  stop(1);
});

const tunnel = spawn("cloudflared", ["tunnel", "--no-autoupdate", "--url", `http://127.0.0.1:${PORT}`], { stdio: ["ignore", "pipe", "pipe"] });
children.push(tunnel);
let shown = false;
let log = "";
const onOutput = (chunk) => {
  log = (log + chunk.toString()).slice(-8000);
  // Error messages mention api.trycloudflare.com, which isn't the link.
  const url = log.match(/https:\/\/(?!api\.)[a-z0-9-]+\.trycloudflare\.com/)?.[0];
  if (!url || shown) return;
  shown = true;
  console.log(`\nOpen this on your phone:\n\n  ${url}\n`);
  if (has("qrencode")) {
    const qr = spawnSync("qrencode", ["-t", "ANSIUTF8", "-m", "2", url], { encoding: "utf8" });
    if (qr.status === 0) console.log(`Or point the phone's camera at this code:\n\n${qr.stdout}`);
  }
  console.log("The link is new each time this starts, and works until you press Ctrl+C.");
  console.log("Data on the phone belongs to the link, so a new link starts the phone's site empty.\n");
};
tunnel.stdout.on("data", onOutput);
tunnel.stderr.on("data", onOutput);
tunnel.on("exit", (code) => {
  if (!shown) console.error(`Couldn't create the link. Is this Mac online?\n${log.split("\n").slice(-5).join("\n")}`);
  else console.error("The secure link closed.");
  stop(1);
});

console.log(`Starting the app on port ${PORT} and making a secure link…`);
