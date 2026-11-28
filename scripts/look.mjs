// Dev helper: open the sandbox as a founder, wait for real rendering, screenshot pages.
// usage: node scripts/look.mjs <outDir> <width>x<height> <user#> <path> [path…]
import { chromium } from "@playwright/test";

const [outDir, size = "1440x900", user = "2", ...paths] = process.argv.slice(2);
const [width, height] = size.split("x").map(Number);
const base = process.env.BASE ?? "http://localhost:5199";
const browser = await chromium.launch({ channel: "msedge" });
const page = await browser.newPage({ viewport: { width, height } });
const logs = [];
page.on("console", (m) => (m.type() === "error" || m.type() === "warning") && logs.push(`[${m.type()}] ${m.text()}`));
page.on("pageerror", (e) => logs.push(`[pageerror] ${e.message}`));
await page.goto(`${base}/__as.html?u=00000000-0000-4000-8000-00000000000${user}&to=/app`);
await page.waitForSelector("main#main h1", { timeout: 120000 }).catch(() => logs.push("[timeout] app shell never rendered"));
for (const p of paths) {
  const [path, action] = p.split("!");
  await page.goto(base + path);
  await page.waitForSelector("main#main h1", { timeout: 90000 }).catch(() => logs.push(`[timeout] ${path} never rendered a heading`));
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.waitForTimeout(1200);
  if (action) {
    for (const step of action.split(";")) {
      const [kind, arg] = step.split("=");
      if (kind === "click") await page.getByRole("button", { name: arg }).first().click().catch((e) => logs.push(`[click] ${arg}: ${e.message.split("\n")[0]}`));
      if (kind === "wait") await page.waitForTimeout(Number(arg));
    }
    await page.waitForTimeout(700);
  }
  const name = path.replace(/[^a-z0-9]+/gi, "_").replace(/^_|_$/g, "") || "root";
  await page.screenshot({ path: `${outDir}/${name}${action ? "_" + action.replace(/[^a-z0-9]+/gi, "_").slice(0, 30) : ""}.png`, fullPage: true });
}
console.log(logs.length ? logs.join("\n") : "no console errors");
await browser.close();
