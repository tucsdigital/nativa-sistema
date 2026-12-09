// Real storefront with isolated API fixtures; never publishes or writes real data.
const assert = require("node:assert/strict");
const puppeteer = require("puppeteer");
const fs = require("node:fs");
const path = require("node:path");

const base = process.env.CYBER_TEST_STORE_URL || "http://localhost:3100";
const products = [
  { id: "cyber-a", name: "Wall Panel WPC Roble", active: true, cyberMonday: true, stock: 12, price: 100000, finalPrice: 75000, discount: { percentage: 25, amount: 25000 } },
  { id: "cyber-b", name: "Deck WPC Ash Grey + clips de sujeción", active: true, cyberMonday: true, stock: 8, price: 90000, finalPrice: 90000, discount: { percentage: 10, amount: 9000 } },
  { id: "cyber-empty", name: "Producto sin stock", active: true, cyberMonday: true, stock: 0, price: 100, discount: { percentage: 0, amount: 0 } },
  { id: "not-cyber", name: "Producto fuera de promoción", active: true, cyberMonday: false, stock: 5, price: 100, discount: { percentage: 0, amount: 0 } },
].map((p) => ({ ...p, blackFriday: p.id === "not-cyber", title: p.name, images: ["/images/home/hero/desktop/05.png"], srcUrl: "/images/home/hero/desktop/05.png", category: "Revestimientos", unidad: "m²", promos: [], specialOffer: false, newArrival: false }));
const defaults = {
  id: "test-cyber", enabled: true,
  startsAt: new Date(Date.now() - 3600000).toISOString(), endsAt: new Date(Date.now() + 86400000).toISOString(),
  title: "Tu próximo proyecto empieza hoy.", description: "Renová tus espacios con nuestra selección CyberMonday.",
  buttonText: "Explorar ofertas", terms: "Promoción de prueba automatizada. Sin publicación.", extended: false,
  selectionMode: "automatic", productIds: [], maxProducts: 3, popupEnabled: true, popupDelaySeconds: 3, popupCooldownHours: 24,
};

(async () => {
  const browser = await puppeteer.launch({ headless: true });
  try {
    const context = await browser.createBrowserContext();
    const page = await context.newPage();
    await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
    const logoBytes = await page.screenshot({ clip: { x: 0, y: 0, width: 2, height: 2 } });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    let campaign = { ...defaults };
    await page.setRequestInterception(true);
    page.on("request", (request) => {
      const url = new URL(request.url());
      const respond = (data, status = 200) => request.respond({ status, contentType: "application/json", body: JSON.stringify(data) });
      if (url.hostname === "logo.example.test") return void (url.pathname === "/missing.png" ? request.abort() : request.respond({ status: 200, contentType: "image/png", body: logoBytes }));
      if (url.pathname === "/api/promotions") return void respond({ campaign, serverNow: Date.now() }, campaign ? 200 : 503);
      if (url.pathname === "/api/products") return void respond(products);
      if (url.pathname.startsWith("/api/")) return void respond({});
      if (/google|facebook|instagram|firebase|vercel/.test(url.hostname)) return void request.abort();
      void request.continue();
    });

    const visit = async () => {
      await page.goto(base, { waitUntil: "domcontentloaded", timeout: 120000 });
      await page.waitForSelector("[data-promotion-bar]", { timeout: 60000 });
      assert.equal(await page.$("#promociones"), null, "large promotion section removed from home");
      assert.equal(await page.$("#promotion-heading"), null);
    };
    const openPopup = async () => {
      await page.click("[data-promotion-bar] button");
      await page.waitForSelector('[role="dialog"]');
    };
    const closePopup = async () => {
      await page.keyboard.press("Escape");
      await page.waitForFunction(() => !document.querySelector('[role="dialog"]'));
      await page.waitForFunction(() => Boolean(document.activeElement?.closest("[data-promotion-bar]")));
    };
    const popupProducts = () => page.$$eval('[role="dialog"] [role="region"] a', (links) => links.map((el) => el.getAttribute("href").split('/').slice(0, 4).join('/')));
    const assertCatalogDesign = async () => {
      await page.waitForSelector('main [data-catalog-prices]');
      assert.ok(await page.$$eval('main [data-product-card]', (cards) => cards.length > 0 && cards.every((card) => {
        const prices = card.querySelector('[data-catalog-prices]');
        return prices && prices.textContent.includes('c/u') && prices.textContent.includes('TRANSFERENCIA ·')
          && !card.querySelector('[data-product-prices], [data-cash-price]')
          && prices.querySelector('[data-transfer-price]').classList.contains('rounded-full');
      })), 'catalog keeps original c/u, price row and single transfer pill, without popup price layout');
    };
    const assertProductsInitiallyVisible = async () => {
      await page.waitForFunction(() => [...document.querySelectorAll('[role="dialog"] [role="region"] img')].slice(0, 2).every((img) => img.complete && img.naturalWidth > 0 && getComputedStyle(img).opacity === '1'));
      const result = await page.$eval('[role="dialog"]', (dialog) => {
        const body = dialog.querySelector(':scope > div');
        const bodyBounds = body.getBoundingClientRect();
        const cta = dialog.querySelector('a[href^="/shop?"]');
        const footer = cta.parentElement.getBoundingClientRect();
        const cards = [...dialog.querySelectorAll('[data-product-card]')].slice(0, 2);
        const visible = (node, card) => {
          const rect = node.getBoundingClientRect();
          const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
          return rect.width > 0 && rect.height > 0 && rect.top >= bodyBounds.top && rect.bottom <= Math.min(bodyBounds.bottom, footer.top) + 1 && rect.left >= bodyBounds.left && rect.right <= bodyBounds.right + 1 && hit && card.contains(hit);
        };
        return {
          atStart: body.scrollTop === 0,
          compact: cards.every((card) => {
            const bounds = card.getBoundingClientRect();
            const image = card.querySelector('[data-card-image]').getBoundingClientRect();
            const transfer = card.querySelector('[data-transfer-price]').getBoundingClientRect();
            const landscape = innerHeight <= 480 && innerWidth >= 641;
            return bounds.width <= 181 && bounds.bottom - transfer.bottom <= 8
              && getComputedStyle(card.querySelector('h3')).minHeight === '0px'
              && (landscape || Math.abs(image.width / image.height - 0.75) < 0.01)
              && getComputedStyle(card.querySelector('img')).objectFit === 'cover';
          }),
          visible: cards.length > 0 && cards.every((card) => ['img', 'h3', '[data-product-price]', '[data-transfer-price]', ...(card.querySelector('del') ? ['del'] : []), ...(card.querySelector('[data-cash-price]') ? ['[data-cash-price]'] : [])].every((selector) => visible(card.querySelector(selector), card))),
          ctaVisible: footer.top >= 0 && footer.bottom <= innerHeight + 1,
          text: dialog.textContent,
        };
      });
      assert.ok(result.atStart, 'product visibility checked before any scrolling');
      assert.ok(result.compact, 'popup cards use portrait images, capped width and content height without reserved gaps');
      assert.ok(result.visible, `first product images, names and final prices visible without footer overlap at ${page.viewport().width}x${page.viewport().height}`);
      assert.ok(result.ctaVisible, 'single primary action remains visible');
      assert.ok(!result.text.includes('Podés reabrir') && !result.text.includes('Seguir recorriendo'), 'redundant instructions removed');
    };
    const assertBanner09 = async () => {
      await page.waitForFunction(() => {
        const img = document.querySelector('section[aria-label="Banner principal"] picture img');
        return img?.complete && img.naturalWidth > 0 && img.currentSrc.endsWith(`/images/home/hero/${innerWidth <= 767 ? "mobile" : "desktop"}/09.jpg`);
      });
      assert.equal(await page.$eval('section[aria-label="Banner principal"] picture img', (img) => img.getAttribute("src")), "/images/home/hero/desktop/09.jpg", "banner 09 remains first");
    };
    const assertStickyHeader = async () => {
      await page.evaluate(() => window.scrollTo({ top: 1000, behavior: "instant" }));
      await page.waitForFunction(() => {
        const header = document.querySelector("[data-store-header]").getBoundingClientRect();
        const bar = document.querySelector("[data-promotion-bar]").getBoundingClientRect();
        const nav = document.querySelector("[data-store-header] nav").getBoundingClientRect();
        return scrollY > 100 && Math.abs(header.top) < 2 && Math.abs(bar.top - nav.bottom) < 2 && bar.bottom <= innerHeight;
      });
      assert.ok(await page.$eval("[data-promotion-bar] button", (el) => {
        const rect = el.getBoundingClientRect();
        return document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)?.closest("button") === el;
      }), "fixed counter action stays visible and clickable without menu overlap");
      await page.waitForFunction(() => {
        const bar = document.querySelector('[data-promotion-bar]');
        const inner = bar.firstElementChild;
        const bounds = inner.getBoundingClientRect();
        const nav = document.querySelector('[data-store-header] nav > div').getBoundingClientRect();
        const boxes = [...inner.children].map((el) => el.getBoundingClientRect());
        return bar.dataset.detached === 'true' && bounds.left > 0 && bounds.right < innerWidth
          && Math.abs(bounds.left - nav.left) < 2 && Math.abs(bounds.right - nav.right) < 2
          && Math.abs((boxes[0].left + boxes.at(-1).right) / 2 - innerWidth / 2) < 2
          && parseFloat(getComputedStyle(inner).borderRadius) > 100
          && getComputedStyle(inner).backgroundColor === 'rgb(0, 0, 0)'
          && [...bar.querySelectorAll('[role="timer"] [aria-hidden="true"] > span:first-child')].every((digit) => Number(getComputedStyle(digit).fontWeight) >= 800 && getComputedStyle(digit).color === 'rgb(255, 255, 255)');
      });
    };
    const assertFullWidthAtRest = async () => {
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
      await page.waitForFunction(() => {
        const bar = document.querySelector('[data-promotion-bar]');
        const inner = bar.firstElementChild;
        const bounds = inner.getBoundingClientRect();
        const boxes = [...inner.children].map((el) => el.getBoundingClientRect());
        return scrollY === 0 && bar.dataset.detached === 'false'
          && Math.abs(bounds.left) < 1 && Math.abs(bounds.right - document.documentElement.clientWidth) < 1
          && parseFloat(getComputedStyle(inner).borderRadius) === 0
          && Math.abs((boxes[0].left + boxes.at(-1).right) / 2 - document.documentElement.clientWidth / 2) < 2
          && getComputedStyle(inner).backgroundColor === 'rgb(0, 0, 0)'
          && [...bar.querySelectorAll('[role="timer"] [aria-hidden="true"] > span:first-child')].every((digit) => Number(getComputedStyle(digit).fontWeight) >= 800 && getComputedStyle(digit).color === 'rgb(255, 255, 255)');
      });
    };
    const screenshot = async (name) => {
      if (!process.env.CYBER_TEST_SCREENSHOT_DIR) return;
      fs.mkdirSync(process.env.CYBER_TEST_SCREENSHOT_DIR, { recursive: true });
      await page.screenshot({ path: path.join(process.env.CYBER_TEST_SCREENSHOT_DIR, name) });
    };

    await page.setViewport({ width: 1440, height: 1000 });
    await visit();
    await assertBanner09();
    await page.waitForSelector('[role="dialog"]', { timeout: 15000 });
    await assertProductsInitiallyVisible();
    assert.deepEqual(await popupProducts(), ["/shop/product/cyber-a", "/shop/product/cyber-b"]);
    const popup = await page.$eval('[role="dialog"]', (el) => ({
      text: el.textContent, color: getComputedStyle(el).color,
      button: getComputedStyle(el.querySelector('a[href="/shop?filter=cyberMonday"]')).backgroundColor,
      logo: el.querySelector('img[alt="CyberMonday"]').getAttribute("src"),
    }));
    assert.ok(popup.text.includes("75.000"), "uses authoritative final price, no double discount");
    assert.ok(popup.text.includes("81.000"), "equal base/final still applies separate discount");
    assert.equal(await page.$$eval('[role="dialog"] del', (nodes) => nodes.length), 2, 'original prices struck through');
    assert.equal(await page.$$eval('[role="dialog"] [data-card-variant="popup"]', (nodes) => nodes.length), 2, 'reuses real catalog ProductCard');
    assert.ok(popup.text.includes('adicional por transferencia') && !popup.text.includes('en efectivo en depósito'), 'popup retains transfer benefit without cash block');
    assert.equal(await page.$('[role="dialog"] [data-cash-price]'), null);
    const prices = await page.$$eval('[role="dialog"] [data-product-card]', (cards) => cards.map((card) => Number(card.querySelector('[data-transfer-price]').dataset.transferPrice)));
    assert.deepEqual(prices, [67500, 72900], 'product discount plus transfer remains unchanged');
    assert.ok(!popup.text.includes("Producto sin stock") && !popup.text.includes("Producto fuera de promoción"));
    assert.equal(popup.color, "rgb(41, 24, 26)");
    assert.equal(popup.button, "rgb(101, 62, 65)");
    assert.ok(popup.logo.endsWith("/2026/imgs/icons/cybermonday.svg"));
    await closePopup();
    await assertCatalogDesign();
    assert.equal((await page.$$('[role="timer"]')).length, 1, "only the fixed bar timer remains after closing");
    const seconds = () => page.$$eval('[data-promotion-bar] [role="timer"] [aria-hidden="true"] > span:first-child', (digits) => digits.reduce((total, digit, i) => total + Number(digit.textContent) * [86400, 3600, 60, 1][i], 0));
    const before = await seconds();
    await new Promise((resolve) => setTimeout(resolve, 1500));
    assert.ok(await seconds() < before, "closing does not reset or stop countdown");
    assert.ok(await page.evaluate(() => localStorage.getItem("nativa:cyber:test-cyber")));
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForSelector("[data-promotion-bar]");
    await new Promise((resolve) => setTimeout(resolve, 4000));
    assert.equal(await page.$('[role="dialog"]'), null, "popup cooldown survives reload");

    for (const [width, height] of [[320, 480], [375, 568], [390, 664], [430, 740], [667, 375], [768, 900], [1440, 900]]) {
      await page.setViewport({ width, height });
      await assertFullWidthAtRest();
      if (width === 375 || width === 1440) await screenshot(`full_width_counter_${width}.png`);
      await assertStickyHeader();
      assert.equal(await page.$eval("[data-promotion-bar]", (el) => el.scrollWidth > el.clientWidth), false, `compact bar fits ${width}px`);
      if (width === 375 || width === 1440) await screenshot(`fixed_counter_${width}.png`);
      await openPopup();
      await assertProductsInitiallyVisible();
      await screenshot(`popup_products_visible_${width}x${height}.png`);
      for (let tab = 0; tab < 8; tab++) await page.keyboard.press("Tab");
      assert.ok(await page.evaluate(() => Boolean(document.activeElement?.closest('[role="dialog"]'))), "focus stays in popup");
      const bounds = await page.$eval('[role="dialog"]', (el) => { const r = el.getBoundingClientRect(); return { x: r.x, right: r.right, scroll: el.scrollWidth, client: el.clientWidth }; });
      assert.ok(bounds.x >= 0 && bounds.right <= width + 1 && bounds.scroll <= bounds.client + 1);
      await closePopup();
    }

    await page.setViewport({ width: 375, height: 568 });
    await assertStickyHeader();
    await openPopup();
    await assertProductsInitiallyVisible();
    await page.$eval('[role="dialog"] > div', (el) => { el.scrollTop = el.scrollHeight; });
    for (const selector of ['[role="dialog"] a[href="/shop?filter=cyberMonday"]', 'button[aria-label="Cerrar promoción"]']) {
      assert.ok(await page.$eval(selector, (el) => { const r = el.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight && document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.closest("a,button") === el; }), "popup primary action and close stay visible on short screens");
    }
    await closePopup();

    products.push({ ...products[0], id: 'cyber-c', name: 'Deck WPC con terminaciones para exterior' });
    campaign = { ...defaults, id: 'three-products', type: 'custom', name: 'Ofertas especiales para renovar todos tus espacios Nativa', logoUrl: '', title: 'Aprovechá nuestros precios especiales para renovar tus espacios con productos seleccionados de Nativa.', description: 'Descripción larga de la promoción. '.repeat(7), terms: 'Condiciones completas de la promoción. '.repeat(12), selectionMode: 'manual', productIds: ['cyber-a', 'cyber-b', 'cyber-c'], popupEnabled: false };
    await page.setViewport({ width: 390, height: 664 });
    await visit(); await openPopup();
    await assertProductsInitiallyVisible();
    assert.equal((await popupProducts()).length, 3);
    await page.setViewport({ width: 390, height: 540 });
    await assertProductsInitiallyVisible();
    await page.$eval('[role="dialog"] [role="region"]', (el) => { el.scrollLeft = el.scrollWidth; });
    await page.waitForFunction(() => document.querySelector('[role="dialog"] [role="region"]').scrollLeft > 0);
    assert.ok(await page.$eval('[role="dialog"] [role="region"]', (el) => el.lastElementChild.getBoundingClientRect().right <= el.getBoundingClientRect().right + 1), 'third product reachable by horizontal scrolling');
    await page.$eval('[role="dialog"] details', (el) => { el.open = true; });
    await page.$eval('[role="dialog"] > div', (el) => { el.scrollTop = el.scrollHeight; });
    assert.ok(await page.$eval('[role="dialog"] a[href^="/shop?"]', (el) => { const r = el.getBoundingClientRect(); return r.bottom <= innerHeight && r.top >= 0; }), 'expanded conditions do not cover primary action');
    await closePopup();

    campaign = { ...defaults, popupEnabled: false, extended: true, selectionMode: "manual", productIds: ["cyber-b", "cyber-empty", "not-cyber", "cyber-a"] };
    await visit(); await openPopup();
    assert.deepEqual(await popupProducts(), ["/shop/product/cyber-b", "/shop/product/cyber-a"]);
    assert.ok((await page.$eval('[role="dialog"]', (el) => el.textContent)).includes("EXTENDIMOS"));
    await closePopup();

    campaign = { ...defaults, type: "blackFriday", name: "Black Friday", logoUrl: "", popupEnabled: false };
    await visit(); await assertBanner09(); await openPopup();
    assert.deepEqual(await popupProducts(), ["/shop/product/not-cyber"]);
    assert.ok(await page.$('[role="dialog"] a[href="/shop?filter=blackFriday"]'));
    assert.equal(await page.$('[role="dialog"] img[alt="CyberMonday"]'), null);
    await closePopup();
    for (const width of [320, 375, 768]) {
      await page.setViewport({ width, height: 812 }); await assertStickyHeader();
      assert.equal(await page.$eval("[data-promotion-bar]", (el) => el.scrollWidth > el.clientWidth), false);
    }

    campaign = { ...defaults, type: "custom", name: "Semana Nativa", logoUrl: "https://logo.example.test/brand.png", selectionMode: "manual", productIds: ["not-cyber", "cyber-b"], popupEnabled: false };
    await visit(); await openPopup();
    assert.deepEqual(await popupProducts(), ["/shop/product/not-cyber", "/shop/product/cyber-b"]);
    assert.ok(await page.$('[role="dialog"] a[href="/shop?promotion=test-cyber"]'));
    assert.ok(await page.$('[role="dialog"] img[alt="Semana Nativa"][src="https://logo.example.test/brand.png"]'));
    await closePopup();
    await page.goto(`${base}/shop?promotion=test-cyber`, { waitUntil: "domcontentloaded", timeout: 120000 });
    await page.waitForFunction(() => document.querySelector("h1")?.textContent === "Semana Nativa");
    await assertCatalogDesign();
    assert.ok(!(await page.$eval("main", (el) => el.textContent)).includes("Wall Panel WPC Roble"));
    await assertStickyHeader();
    await page.goto(`${base}/shop?promotion=another-campaign`, { waitUntil: "domcontentloaded", timeout: 120000 });
    await page.waitForFunction(() => document.body.textContent.includes("Esta promoción no está disponible"));
    assert.ok(!(await page.$eval("main", (el) => el.textContent)).includes("Wall Panel WPC Roble"));
    campaign = { ...campaign, logoUrl: "https://logo.example.test/missing.png" };
    await visit();
    await page.waitForFunction(() => !document.querySelector('[data-promotion-bar] img[alt="Semana Nativa"]'));
    assert.ok((await page.$eval("[data-promotion-bar]", (el) => el.textContent)).includes("Semana Nativa"));

    for (const override of [{ enabled: false }, { startsAt: new Date(Date.now() + 3600000).toISOString() }, { endsAt: new Date(Date.now() - 1000).toISOString() }]) {
      campaign = { ...defaults, ...override };
      await page.reload({ waitUntil: "domcontentloaded" });
      await page.waitForSelector('section[aria-label="Banner principal"]');
      await new Promise((resolve) => setTimeout(resolve, 1500));
      assert.equal(await page.$("[data-promotion-bar]"), null);
      assert.equal(await page.$("#promociones"), null);
      await assertBanner09();
    }
    campaign = null;
    await page.reload({ waitUntil: "domcontentloaded" });
    await new Promise((resolve) => setTimeout(resolve, 1500));
    assert.equal(await page.$("[data-promotion-bar]"), null);
    await assertBanner09();
    campaign = { ...defaults, id: "expiry-test", endsAt: new Date(Date.now() + 5000).toISOString(), popupEnabled: false };
    await visit();
    await page.waitForFunction(() => !document.querySelector("[data-promotion-bar]"), { timeout: 15000 });
    campaign = { ...defaults, popupEnabled: false };
    await page.goto(`${base}/checkout`, { waitUntil: "domcontentloaded", timeout: 120000 });
    await new Promise((resolve) => setTimeout(resolve, 2000));
    assert.equal(await page.$("[data-promotion-bar]"), null);
    assert.deepEqual(errors, [], "no browser runtime errors");
    console.log("Promotions storefront: product images/names/prices visible immediately in 7 viewport sizes; short-screen/landscape layout, 3-product swipe, dynamic height, conditions, sticky counter, cooldown, logos, prices, catalog links and banner 09 passed.");
  } finally { await browser.close(); }
})().catch((error) => { console.error(error); process.exitCode = 1; });
