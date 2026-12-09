// Mount the real date-picker component in isolation; no login or API writes.
const assert = require("node:assert/strict");
const path = require("node:path");
const esbuild = require("esbuild");
const puppeteer = require("puppeteer");

const root = path.resolve(__dirname, "..");
const base = process.env.CYBER_TEST_ADMIN_URL || "http://localhost:3101";

(async () => {
  const result = await esbuild.build({
    stdin: {
      contents: `
        import React, { useState } from "react";
        import { createRoot } from "react-dom/client";
        import Picker from "@/components/campaign/campaign-date-picker";
        function App() {
          const [start, setStart] = useState("2030-04-20T02:30:00.000Z");
          const [end, setEnd] = useState("2030-04-21T02:59:00.000Z");
          return <div style={{maxWidth: 560, padding: 16}}>
            <Picker label="Inicio" value={start} onChange={setStart} required />
            <Picker label="Cierre" value={end} onChange={setEnd} defaultTime="23:59" min={start} required />
            <output id="start">{start}</output><output id="end">{end}</output>
          </div>;
        }
        createRoot(document.getElementById("root")).render(<App />);
      `,
      loader: "jsx", resolveDir: root,
    },
    alias: { "@": root },
    bundle: true, write: false, platform: "browser", jsx: "automatic",
    define: { "process.env.NODE_ENV": '"production"' },
    plugins: [{
      name: "unused-next-navigation",
      setup(build) {
        build.onResolve({ filter: /^next\/navigation$/ }, () => ({ path: "next-navigation", namespace: "test" }));
        build.onLoad({ filter: /.*/, namespace: "test" }, () => ({ contents: "export const useRouter = () => ({}); export const usePathname = () => '/';" }));
      },
    }],
  });
  // Load the actual dashboard stylesheet, not a recreation of the component's CSS.
  const html = await fetch(`${base}/en/cyber-monday`).then((response) => response.text());
  const stylesheets = [...html.matchAll(/<link[^>]+href="([^"]+\.css[^\"]*)"[^>]*>/g)].map((match) => `<link rel="stylesheet" href="${new URL(match[1].replace(/&amp;/g, "&"), base)}">`).join("");
  assert.ok(stylesheets, "dashboard CSS available");
  const browser = await puppeteer.launch({ headless: true });
  try {
    for (const zone of ["America/Argentina/Buenos_Aires", "Asia/Tokyo", "America/Los_Angeles"]) {
      const page = await browser.newPage();
      await page.emulateTimezone(zone);
      await page.setViewport({ width: 375, height: 812 });
      await page.setContent(`<html><head>${stylesheets}</head><body><div id="root"></div></body></html>`, { waitUntil: "load" });
      await page.addScriptTag({ content: result.outputFiles[0].text });
      await page.waitForSelector('[data-campaign-date-picker="Inicio"] button');
      assert.ok(await page.$('button[aria-label="Inicio: 19/04/2030, obligatorio"]'), `Argentina day shown in ${zone}`);
      assert.equal(await page.$eval('input[aria-label="Hora: Inicio"]', (el) => el.value), "23:30");

      await page.click('[data-campaign-date-picker="Cierre"] button');
      await page.waitForSelector('[aria-label="Calendario: Cierre"]');
      assert.ok((await page.$eval('[aria-label="Calendario: Cierre"]', (el) => el.textContent)).includes("abril"));
      const bounds = await page.$eval('[aria-label="Calendario: Cierre"]', (el) => { const r = el.getBoundingClientRect(); return { left: r.left, right: r.right }; });
      assert.ok(bounds.left >= 0 && bounds.right <= 375, "calendar fits mobile");
      const blocked = await page.$$eval('[aria-label="Calendario: Cierre"] button[name="day"]', (buttons) => buttons.some((button) => button.textContent === "18" && button.disabled));
      assert.ok(blocked, "dates before start disabled");
      await page.$$eval('[aria-label="Calendario: Cierre"] button[name="day"]', (buttons) => buttons.find((button) => button.textContent === "22" && !button.disabled).click());
      await page.waitForFunction(() => document.querySelector("#end").textContent === "2030-04-23T02:59:00.000Z");
      await page.$eval('input[aria-label="Hora: Cierre"]', (input) => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
        setter.call(input, "15:45");
        input.dispatchEvent(new Event("input", { bubbles: true }));
        input.dispatchEvent(new Event("change", { bubbles: true }));
      });
      await page.waitForFunction(() => document.querySelector("#end").textContent === "2030-04-22T18:45:00.000Z");
      await page.click('[data-campaign-date-picker="Cierre"] button');
      await page.waitForSelector('[aria-label="Calendario: Cierre"]');
      await page.$$eval('[aria-label="Calendario: Cierre"] button[name="day"]', (buttons) => buttons.find((button) => button.textContent === "19" && !button.disabled).click());
      await page.waitForSelector('[data-campaign-date-picker="Cierre"] [role="alert"]');
      assert.equal(await page.$eval('input[aria-label="Hora: Cierre"]', (el) => el.getAttribute("aria-invalid")), "true", "same-day earlier time reported");
      await page.click('[data-campaign-date-picker="Cierre"] button');
      await page.waitForSelector('[aria-label="Calendario: Cierre"]');
      await page.$$eval('[aria-label="Calendario: Cierre"] button', (buttons) => buttons.find((button) => button.textContent === "Limpiar").click());
      await page.waitForFunction(() => document.querySelector("#end").textContent === "");
      assert.equal(await page.$eval('input[aria-label="Hora: Cierre"]', (el) => el.disabled), true);
      await page.focus('[data-campaign-date-picker="Cierre"] button');
      await page.keyboard.press("Space");
      await page.waitForSelector('[aria-label="Calendario: Cierre"]');
      await page.keyboard.press("Escape");
      await page.waitForFunction(() => !document.querySelector('[aria-label="Calendario: Cierre"]'));
      await page.waitForFunction(() => document.activeElement.closest('[data-campaign-date-picker="Cierre"]') !== null, { timeout: 5000 });
      await page.close();
    }
    console.log("Campaign date picker: Spanish calendar, selection, time editing, minimum date, clearing and mobile layout passed in 3 time zones.");
  } finally { await browser.close(); }
})().catch((error) => { console.error(error); process.exitCode = 1; });
