// Render the actual shared card prices without checkout, authentication or writes.
const assert = require('node:assert/strict');
const path = require('node:path');
const { createRequire } = require('node:module');
const { buildSync } = require('esbuild');
const storeRoot = path.resolve(__dirname, '../../tienda');
const storeRequire = createRequire(path.join(storeRoot, 'package.json'));
const React = storeRequire('react');
const { renderToStaticMarkup } = storeRequire('react-dom/server');

function loadPrices(transferPct, component = 'ProductPrices') {
  const bundle = buildSync({
    entryPoints: [path.join(storeRoot, `src/components/common/${component}.tsx`)],
    bundle: true, write: false, outfile: 'prices.cjs', platform: 'node', format: 'cjs', jsx: 'automatic',
    alias: { '@': path.join(storeRoot, 'src') },
    external: ['react', 'react/jsx-runtime'],
    define: { 'process.env.NEXT_PUBLIC_TRANSFERENCIA_DESCUENTO_PCT': JSON.stringify(transferPct) },
  });
  const module = { exports: {} };
  new Function('require', 'module', 'exports', bundle.outputFiles.find((file) => file.path.endsWith('.cjs')).text)(storeRequire, module, module.exports);
  return module.exports.default;
}

const product = { price: 100000, finalPrice: 100000, discount: { percentage: 20, amount: 20000 }, cyberMonday: true, unidad: 'M2' };
for (const pct of ['10', '0.10', '10%']) {
  const Prices = loadPrices(pct);
  const html = renderToStaticMarkup(React.createElement(Prices, { data: product }));
  assert.match(html, /80\.000/);
  assert.match(html, /20% producto/);
  assert.match(html, /adicional por transferencia/);
  assert.match(html, /en efectivo en depósito/);
  assert.match(html, /data-transfer-price="72000"/);
  assert.match(html, /data-cash-price="72000"/);
  const popup = renderToStaticMarkup(React.createElement(Prices, { data: product, showCash: false }));
  assert.ok(!popup.includes('data-cash-price') && !popup.includes('en efectivo en depósito'), 'popup hides cash block without changing catalog default');
  assert.match(popup, /data-transfer-price="72000"/);
  assert.ok(!html.includes('70000') && !html.includes('64800'), 'does not add percentage points or stack cash on transfer');
  const plain = renderToStaticMarkup(React.createElement(Prices, { data: { price: 100000, discount: { percentage: 0, amount: 0 }, cyberMonday: false } }));
  assert.match(plain, /Precio regular/);
  assert.ok(!plain.includes('adicional') && !plain.includes('data-cash-price'), 'no fake product/cash discount for untagged products');
}
for (const variant of ['shop', 'carousel']) {
  const CatalogPrices = loadPrices('10', 'CatalogProductPrices');
  for (const data of [product, { ...product, finalPrice: 80000 }, { ...product, discount: { percentage: 0, amount: 20000 } }]) {
    const catalog = renderToStaticMarkup(React.createElement(CatalogPrices, { data, variant }));
    assert.match(catalog, /data-catalog-prices/);
    assert.match(catalog, /80\.000/);
    assert.match(catalog, /data-transfer-price="72000"/);
    assert.match(catalog, /c\/u/);
    assert.match(catalog, /TRANSFERENCIA ·/);
    assert.ok(!catalog.includes('data-cash-price') && !catalog.includes('adicional') && !catalog.includes('% producto'), 'original catalog labels, not popup presentation');
    assert.ok(catalog.includes(variant === 'shop' ? 'text-2xl' : 'text-xl'), 'original catalog price typography');
  }
}
const DisabledTransfer = loadPrices('0');
const html = renderToStaticMarkup(React.createElement(DisabledTransfer, { data: product }));
assert.ok(!html.includes('data-transfer-price'), 'zero transfer setting hides transfer claim');
assert.match(html, /data-cash-price="72000"/, 'preserves separate existing in-person cash offer');
console.log('Shared card payment labels: product + one payment discount, CyberMonday cash conditions, 10/10%/0.10 configuration, zero-transfer and regular products passed.');
