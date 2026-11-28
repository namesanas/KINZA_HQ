// Renders docs/guide/guide.html → docs/KINZA-HQ-User-Guide.pdf
// usage: node scripts/make-guide-pdf.mjs
import { chromium } from "@playwright/test";
import { fileURLToPath, pathToFileURL } from "node:url";

const html = fileURLToPath(new URL("../docs/guide/guide.html", import.meta.url));
const pdf = fileURLToPath(new URL("../docs/KINZA-HQ-User-Guide.pdf", import.meta.url));
const browser = await chromium.launch({ channel: "msedge" });
const page = await browser.newPage();
await page.goto(pathToFileURL(html).href, { waitUntil: "load" });
await page.pdf({
  path: pdf,
  format: "A4",
  printBackground: true,
  displayHeaderFooter: true,
  headerTemplate: "<span></span>",
  footerTemplate: '<div style="width:100%;font-size:8px;color:#8c857a;padding:0 15mm;display:flex;justify-content:space-between;font-family:Segoe UI,sans-serif"><span>KINZA HQ · User guide · Private &amp; confidential</span><span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>',
  margin: { top: "16mm", bottom: "18mm", left: "15mm", right: "15mm" },
});
await browser.close();
console.log("wrote", pdf);
