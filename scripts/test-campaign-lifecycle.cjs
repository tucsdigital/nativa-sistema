// Mount the actual settings page with isolated auth/API fixtures. Never writes real data.
const assert = require("node:assert/strict");
const path = require("node:path");
const esbuild = require("esbuild");
const puppeteer = require("puppeteer");

const root = path.resolve(__dirname, "..");
const base = process.env.CYBER_TEST_ADMIN_URL || "http://localhost:3101";

(async () => {
  const bundle = await esbuild.build({
    stdin: {
      contents: `import React from 'react'; import { createRoot } from 'react-dom/client'; import Page from '@/app/[lang]/(dashboard)/promotions/page.jsx'; createRoot(document.getElementById('root')).render(<Page />);`,
      loader: "jsx", resolveDir: root,
    },
    alias: { "@": root },
    bundle: true, write: false, outfile: "lifecycle-test.js", platform: "browser", jsx: "automatic",
    define: { "process.env.NODE_ENV": '"production"', "process.env.NEXT_PUBLIC_TRANSFERENCIA_DESCUENTO_PCT": '"0.10"' },
    plugins: [{
      name: "isolated-framework-fixtures",
      setup(build) {
        build.onResolve({ filter: /^(next\/navigation|next\/image|@\/provider\/auth\.provider)$/ }, (args) => ({ path: args.path, namespace: "fixture" }));
        build.onLoad({ filter: /.*/, namespace: "fixture" }, ({ path: name }) => ({
          contents: name === "next/image"
            ? "import React from 'react'; export default function Image({unoptimized, priority, ...props}) { return React.createElement('img', props); }"
            : name === "next/navigation"
              ? "export const useRouter = () => ({}); export const usePathname = () => '/';"
              : "export const useAuth = () => ({ user: { getIdToken: async () => 'isolated-test-token' } });",
          loader: "jsx", resolveDir: root,
        }));
      },
    }],
  });
  const html = await fetch(`${base}/en/promotions`).then((response) => response.text());
  const styles = [...html.matchAll(/<link[^>]+href="([^"]+\.css[^\"]*)"[^>]*>/g)].map((match) => `<link rel="stylesheet" href="${new URL(match[1].replace(/&amp;/g, "&"), base)}">`).join("");
  const browser = await puppeteer.launch({ headless: true });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.setRequestInterception(true);
    page.on("request", async (request) => {
      if (request.isNavigationRequest() && request.frame() === page.mainFrame()) {
        return void request.respond({ status: 200, contentType: "text/html", body: "<!doctype html><html><body></body></html>" });
      }
      if (request.url().startsWith("https://logo.example.test/")) return void request.respond({ status: 200, contentType: "image/png", body: Buffer.from(await page.evaluate(() => window.testLogoBytes)) });
      void request.continue();
    });
    await page.setViewport({ width: 1280, height: 900 });
    await page.goto(base, { waitUntil: "domcontentloaded", timeout: 120000 });
    await page.setContent(`<html><head>${styles}</head><body><div id="root" style="padding:16px"></div></body></html>`, { waitUntil: "load" });
    await page.evaluate(() => {
      window.testRequests = [];
      window.saveMode = "success";
      const original = {
        id: "cybermonday-2026", enabled: true, startsAt: "2030-11-01T03:00:00.000Z", endsAt: "2030-11-05T02:59:00.000Z",
        title: "Promoción actual", description: "Descripción existente", buttonText: "Ver ofertas", terms: "Condiciones existentes",
        selectionMode: "manual", productIds: ["fixture-product"], maxProducts: 4, extended: true,
        popupEnabled: true, popupDelaySeconds: 6, popupCooldownHours: 24,
      };
      window.fetch = async (url, options = {}) => {
        const response = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
        if (String(url) === "/api/settings/promotions") {
          if (options.method === "PUT") {
            const campaign = JSON.parse(options.body);
            window.testRequests.push(campaign);
            return window.saveMode === "fail" ? response({ error: "Sesión inválida o vencida" }, 401) : response({ campaign });
          }
          return response({ campaign: original });
        }
        if (String(url) === "/api/promotions/logo") { window.testUpload = options.body.get("file").type; return response({ url: "https://logo.example.test/promotion.png" }); }
        if (String(url) === "/api/precios?all=1") return response({ items: [{ producto: { id: "fixture-product", nombre: "Producto de prueba", cyberMonday: true, estadoTienda: "Activo", stock: 10, discount: { percentage: '25', amount: '25000' } }, pricing: { precioUnitarioBase: 100000, precioUnitarioFinal: 100000 } }] });
        throw new Error(`Unexpected request: ${url}`);
      };
    });
    const css = bundle.outputFiles.find((file) => file.path.endsWith(".css"));
    if (css) await page.addStyleTag({ content: css.text });
    await page.addScriptTag({ content: bundle.outputFiles.find((file) => file.path.endsWith(".js")).text });
    const click = async (text) => {
      const button = await page.waitForFunction((label) => [...document.querySelectorAll("button")].find((el) => el.textContent.trim() === label && !el.disabled), {}, text);
      await button.asElement().click();
    };
    await page.waitForSelector('input[maxlength="100"]');
    await page.waitForFunction(() => [...document.querySelectorAll('#root strong')].some((el) => el.textContent.includes('75.000')));
    await page.waitForFunction(() => document.querySelector('#root').textContent.includes('adicional por transferencia'));
    assert.ok(!(await page.$eval('#root', (el) => el.textContent)).includes('en efectivo en depósito'), 'popup preview excludes cash block');
    assert.ok((await page.$eval('#root', (el) => el.textContent)).includes('67.500'), 'preview shows cumulative product plus payment discount');
    assert.ok(!(await page.$$eval('#root strong', (nodes) => nodes.map((el) => el.textContent).join(' '))).includes('100.000'), 'preview applies separate discount to legacy base-equals-final payload');
    assert.ok(!(await page.$eval("body", (el) => el.textContent)).includes("Identificador de campaña"));
    assert.ok(!(await page.$eval("body", (el) => el.textContent)).includes("¿Preparás otra promoción?"), "unnecessary explanation block removed");
    assert.ok(!/\bcampañas?\b/i.test(await page.$eval("#root", (el) => el.innerText)), "consistent promotion terminology");
    assert.ok(await page.$('[data-promotion-actions] button[type="submit"]'), "save action is in the header");
    assert.ok((await page.$eval('[data-promotion-actions]', (el) => el.textContent)).includes("Crear otra promoción"), "new promotion action separated from dates");
    await page.$eval('input[maxlength="100"]', (input) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, "Texto sin guardar");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await click("Crear otra promoción");
    await page.waitForSelector('[role="alertdialog"]');
    await click("Cancelar");
    await page.waitForFunction(() => !document.querySelector('[role="alertdialog"]'));
    assert.equal(await page.evaluate(() => window.testRequests.length), 0, "cancel does not save");
    await click("Crear otra promoción");
    await click("Crear promoción");
    await page.waitForFunction(() => document.body.textContent.includes("Estás preparando otra promoción"));
    await page.waitForFunction(() => document.activeElement?.textContent.includes("Volver a la promoción anterior"));
    assert.equal(await page.$eval('input[maxlength="100"]', (el) => el.value), "Texto sin guardar");
    assert.ok(await page.$('button[aria-label^="Inicio en Argentina: seleccionar fecha"]'));
    assert.ok(await page.$('button[aria-label^="Cierre en Argentina: seleccionar fecha"]'));
    assert.equal(await page.evaluate(() => window.testRequests.length), 0, "preparation does not publish");
    await click("Volver a la promoción anterior");
    await page.waitForFunction(() => document.activeElement?.textContent.includes("Crear otra promoción"));
    assert.equal(await page.$eval('input[maxlength="100"]', (el) => el.value), "Texto sin guardar", "restores unsaved edits");
    await click("Guardar cambios");
    await page.waitForFunction(() => document.body.textContent.includes("Configuración guardada"));
    assert.equal(await page.evaluate(() => window.testRequests[0].id), "cybermonday-2026", "ordinary save preserves existing ID");

    await page.setViewport({ width: 375, height: 812 });
    const actionBounds = await page.$$eval('[data-promotion-actions] button', (buttons) => buttons.map((el) => { const r = el.getBoundingClientRect(); return { left: r.left, right: r.right }; }));
    assert.ok(actionBounds.every((r) => r.left >= 0 && r.right <= 375), "header actions wrap on mobile");
    await click("Crear otra promoción");
    await page.waitForSelector('[role="alertdialog"]');
    const bounds = await page.$eval('[role="alertdialog"]', (el) => { const r = el.getBoundingClientRect(); return { left: r.left, right: r.right }; });
    assert.ok(bounds.left >= 0 && bounds.right <= 375, "confirmation fits mobile");
    await click("Crear promoción");
    await page.evaluate(() => { window.saveMode = "fail"; });
    await click("Guardar cambios");
    await page.waitForSelector('[role="alert"]');
    assert.ok((await page.$eval('[role="alert"]', (el) => el.textContent)).includes("Sesión inválida o vencida"), "existing auth error unchanged");
    const draft = await page.evaluate(() => window.testRequests.at(-1));
    assert.match(draft.id, /^promo-[0-9a-f-]{36}$/);
    assert.equal(draft.enabled, false);
    assert.equal(draft.extended, false);
    assert.deepEqual(draft.productIds, ["fixture-product"]);
    await page.evaluate(() => { window.saveMode = "success"; });
    await click("Guardar cambios");
    await page.waitForFunction(() => document.body.textContent.includes("Configuración guardada"));
    assert.equal(await page.evaluate(() => window.testRequests.at(-1).id), draft.id, "failed-save retry retains generated ID");
    assert.ok(!(await page.$eval("body", (el) => el.textContent)).includes("Estás preparando otra promoción"));
    await page.select('select[aria-label="Tipo de promoción"]', "blackFriday");
    assert.equal(await page.$eval('input[aria-label="Nombre de la promoción"]', (el) => el.value), "Black Friday");
    assert.equal(await page.$('img[alt="CyberMonday"]'), null, "CyberMonday logo never carried into Black Friday");
    await page.select('select[aria-label="Tipo de promoción"]', "custom");
    assert.equal(await page.$eval('input[aria-label="Nombre de la promoción"]', (el) => el.value), "Promoción Nativa");
    assert.ok((await page.$eval("body", (el) => el.textContent)).includes("Producto de prueba"), "custom promotion offers untagged catalog products");
    await page.$eval('input[type="file"]', (input) => {
      const data = new DataTransfer();
      data.items.add(new File(["<svg></svg>"], "unsafe.svg", { type: "image/svg+xml" }));
      input.files = data.files; input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await page.waitForFunction(() => document.body.textContent.includes("Elegí un PNG o WebP de hasta 2 MB."));
    await page.$eval('input[type="file"]', async (input) => {
      const canvas = document.createElement("canvas"); canvas.width = 120; canvas.height = 60;
      const context = canvas.getContext("2d"); context.fillStyle = "#653e41"; context.fillRect(0, 0, 120, 60);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
      window.testLogoBytes = Array.from(new Uint8Array(await blob.arrayBuffer()));
      const data = new DataTransfer(); data.items.add(new File([blob], "logo.png", { type: "image/png" }));
      input.files = data.files; input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await page.waitForSelector('img[src="https://logo.example.test/promotion.png"]');
    assert.equal(await page.evaluate(() => window.testUpload), "image/png");
    await click("Guardar cambios");
    await page.waitForFunction(() => window.testRequests.at(-1).logoUrl === "https://logo.example.test/promotion.png");
    assert.equal(await page.evaluate(() => window.testRequests.at(-1).type), "custom");
    await click("Quitar");
    await page.waitForFunction(() => !document.querySelector('img[src="https://logo.example.test/promotion.png"]'));
    assert.deepEqual(errors, [], "no runtime errors");
    console.log("Promotions admin: legacy migration, draft lifecycle, three campaign types, logo upload/preview/removal, SVG rejection and save payload passed on desktop/mobile.");
  } finally { await browser.close(); }
})().catch((error) => { console.error(error); process.exitCode = 1; });
