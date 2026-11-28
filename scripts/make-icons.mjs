// Renders public/favicon.svg into the PNG icons the PWA manifest and iOS need.
// usage: node scripts/make-icons.mjs
import { chromium } from "@playwright/test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const svg = readFileSync(new URL("../public/favicon.svg", import.meta.url), "utf8");
const browser = await chromium.launch({ channel: "msedge" });
for (const [name, size, pad] of [["pwa-192.png", 192, 0], ["pwa-512.png", 512, 0], ["apple-touch-icon.png", 180, 0]]) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(`<html><body style="margin:0;background:#141414">${svg.replace("<svg ", `<svg width="${size - pad * 2}" height="${size - pad * 2}" style="display:block;margin:${pad}px" `)}</body></html>`);
  await page.screenshot({ path: fileURLToPath(new URL(`../public/${name}`, import.meta.url)) });
  await page.close();
}
await browser.close();
console.log("icons written");
