// Captures the screenshots used in docs/guide (sandbox data only).
// usage: node scripts/guide-shots.mjs   (sandbox dev server on :5199)
import { chromium } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const out = fileURLToPath(new URL("../docs/guide/img/", import.meta.url));
mkdirSync(out, { recursive: true });
const base = process.env.BASE ?? "http://localhost:5199";
const browser = await chromium.launch({ channel: "msedge" });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1.5 });
const as = async (u, to) => {
  await page.goto(`${base}/__as.html?u=00000000-0000-4000-8000-00000000000${u}&to=${to}`);
  await page.waitForSelector("main#main h1", { timeout: 120000 });
  await page.waitForTimeout(1800);
};
const shot = (name) => page.screenshot({ path: `${out}${name}.png` });

await page.goto(`${base}/login`);
await page.waitForSelector("text=Sandbox sign-in", { timeout: 120000 });
await page.waitForTimeout(500);
await shot("login");

const shots = [
  [2, "/app", "home"],
  [3, "/app/orders", "orders"],
  [3, "/app/orders/new", "order-new"],
  [2, "/app/inventory", "inventory"],
  [1, "/app/purchases", "purchases"],
  [2, "/app/production", "production"],
  [1, "/app/finance", "finance"],
  [1, "/app/finance/expenses", "expenses"],
  [2, "/app/proposals", "proposals"],
  [2, "/app/settings/business", "settings"],
  [2, "/app/designs", "designs"],
  [2, "/app/costing", "costing"],
  [3, "/app/channels", "channels"],
  [3, "/app/marketing", "marketing"],
  [4, "/app/content", "content"],
  [2, "/app/tasks", "tasks"],
  [1, "/app/documents", "documents"],
  [2, "/app/notifications", "notifications"],
  [2, "/app/review", "review"],
];
for (const [u, path, name] of shots) {
  await as(u, path);
  await shot(name);
}
// an order detail
await as(3, "/app/orders");
await page.locator("main a[href^='/app/orders/KN'], main a[href*='/app/orders/']").filter({ hasText: "KN-000001" }).first().click();
await page.waitForTimeout(1800);
await shot("order-detail");
// phone view
await page.setViewportSize({ width: 390, height: 780 });
await as(3, "/app");
await shot("phone-home");
await browser.close();
console.log("shots saved to", out);
