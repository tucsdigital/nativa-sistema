const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

async function load(file) {
  const text = fs.readFileSync(path.join(__dirname, "..", file), "utf8");
  return import(`data:text/javascript;base64,${Buffer.from(text).toString("base64")}`);
}

(async () => {
  const { normalizePromotion: normalize, validatePromotion: validate, isPromotionProduct: eligible, CYBER_LOGO_URL } = await load("lib/cyber-campaign.js");
  const { inspectPromotionLogo: inspect, MAX_LOGO_BYTES } = await load("lib/promotion-logo.js");
  const legacy = normalize({ id: "cybermonday-2026", startsAt: "2026-11-01T03:00:00Z", productIds: ["existing"] });
  assert.equal(legacy.type, "cyberMonday");
  assert.equal(legacy.logoUrl, CYBER_LOGO_URL);
  assert.equal(legacy.id, "cybermonday-2026");
  assert.deepEqual(legacy.productIds, ["existing"]);
  assert.equal(normalize({ logoUrl: "" }).logoUrl, "", "removed official logo stays removed");
  assert.equal(normalize({ type: "blackFriday" }).logoUrl, "");
  assert.equal(normalize({ type: "blackFriday" }).name, "Black Friday");
  assert.equal(normalize({ type: "custom", selectionMode: "automatic" }).selectionMode, "manual");
  for (const url of ["javascript:alert(1)", "data:image/svg+xml,hello", "http://example.com/x", "https://user:password@example.com/x"]) assert.equal(normalize({ logoUrl: url }).logoUrl, "");
  assert.equal(normalize({ logoUrl: "https://example.com/my-logo.webp" }).logoUrl, "https://example.com/my-logo.webp");
  const active = { estadoTienda: "Activo", cyberMonday: true, blackFriday: false };
  assert.equal(eligible(legacy, active), true);
  assert.equal(eligible({ type: "blackFriday" }, active), false);
  assert.equal(eligible({ type: "custom" }, active), true);
  assert.equal(eligible({ type: "custom" }, { estadoTienda: "Inactivo", active: true }), false);
  assert.ok(validate(normalize({ enabled: true, type: "custom", name: "", startsAt: new Date().toISOString(), endsAt: new Date(Date.now() + 3600000).toISOString(), productIds: ["one"] })));

  const png = Buffer.alloc(40);
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(png);
  png.write("IHDR", 12); png.writeUInt32BE(300, 16); png.writeUInt32BE(150, 20);
  assert.deepEqual(inspect(png, "image/png"), { width: 300, height: 150, extension: "png" });
  assert.throws(() => inspect(Buffer.from("<svg></svg>"), "image/png"));
  assert.throws(() => inspect(png, "image/webp"));
  assert.throws(() => inspect(png, "image/svg+xml"));
  assert.throws(() => inspect(Buffer.alloc(MAX_LOGO_BYTES + 1), "image/png"));
  png.writeUInt32BE(4097, 16);
  assert.throws(() => inspect(png, "image/png"));
  const webp = Buffer.alloc(30); webp.write("RIFF", 0); webp.write("WEBP", 8); webp.write("VP8X", 12); webp.writeUIntLE(299, 24, 3); webp.writeUIntLE(149, 27, 3);
  assert.deepEqual(inspect(webp, "image/webp"), { width: 300, height: 150, extension: "webp" });
  console.log("Promotions: legacy preservation, event defaults, product eligibility, safe logo URLs, image signatures, MIME types, size and dimension limits passed.");
})().catch((error) => { console.error(error); process.exitCode = 1; });
