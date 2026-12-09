// Raw backend fixtures through every storefront mapper, with no API/DB writes.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { transformSync } = require('esbuild');
const root = path.resolve(__dirname, '../..');

function load(relative, resolver, exportMapper = false) {
  let source = fs.readFileSync(path.join(root, relative), 'utf8');
  if (exportMapper) source = source.replace(/^import .*;\r?$/gm, '') + '\nexport { mapPrecioToProduct };';
  const code = transformSync(source, { loader: 'ts', format: 'cjs' }).code;
  const module = { exports: {} };
  new Function('module', 'exports', 'resolveProductPricing', code)(module, module.exports, resolver);
  return module.exports;
}

const store = load('tienda/src/lib/product-pricing.js').resolveProductPricing;
const admin = load('sistema/lib/product-pricing.js').resolveProductPricing;
const mappers = [
  'tienda/src/app/api/products/route.ts',
  'tienda/src/app/api/products/[id]/route.ts',
  'tienda/src/services/productService.ts',
].map((file) => load(file, store, true).mapPrecioToProduct);

const cases = [
  [{ discount: { percentage: 25, amount: 25000 } }, 100000, 75000],
  [{ discount: { percentage: '25', amount: '25000' } }, 100000, 75000],
  [{ descuentoPorcentaje: '12,5' }, 100000, 87500],
  [{ descuentoMonto: '12.345,67' }, 100000, 87654.33],
  [{ descuentoImporte: '12345.67' }, 100000, 87654.33],
  [{ discount: { percentage: 25, amount: 25000 } }, 75000, 75000],
  [{ discount: { percentage: 25 } }, 70000, 70000],
  [{}, 87654.33, 87654.33],
  [{}, 100000, 100000],
  [{ discount: { amount: 200000 } }, 100000, 0],
  [{ discount: { percentage: 150 } }, 100000, 0],
  [{ discount: { percentage: -10, amount: 'invalid' } }, 100000, 100000],
  [{ discount: { percentage: 25 } }, 0, 0],
];

for (const [fields, apiFinal, expected] of cases) {
  const raw = { producto: { id: 'fixture', nombre: 'Producto', estadoTienda: 'Activo', ...fields },
    pricing: { precioUnitarioBase: 100000, precioUnitarioFinal: apiFinal } };
  const resolved = store(raw);
  assert.equal(resolved.finalPrice, expected, JSON.stringify(raw));
  assert.deepEqual(admin(raw), resolved, 'admin/storefront parity');
  assert.equal(store(resolved).finalPrice, expected, 'idempotent, no double discount');
  for (const map of mappers) {
    const mapped = map(raw);
    assert.equal(mapped.price, 100000);
    assert.equal(mapped.finalPrice, expected);
    assert.equal(store(mapped).finalPrice, expected);
    const cartPrice = Math.max(0, mapped.price * (1 - mapped.discount.percentage / 100));
    assert.ok(Math.abs(cartPrice - expected) < 0.001, 'cart discount fields retain exact final');
  }
}
assert.equal(store({ precioVenta: '100000', descuentoPorcentaje: '10' }).finalPrice, 90000);
assert.equal(store({ price: 100000, finalPrice: 100000, discount: { percentage: 25 } }).finalPrice, 75000);
assert.equal(store({ price: 100000, transferDiscount: 10 }).finalPrice, 100000, 'transfer is not a general discount');
assert.equal(store({}).finalPrice, 0);
assert.equal(store({ price: 13.8 }).finalPrice, 13.8, 'does not reinterpret decimals as thousands');
assert.equal(store({ precioLista: 100000, valorVenta: 80000 }).finalPrice, 80000, 'legacy base/final fields');
const utilsSource = fs.readFileSync(path.join(root, 'tienda/src/lib/utils.ts'), 'utf8').replace(/^import .*;\r?$/gm, '');
const utilsModule = { exports: {} };
new Function('module', 'exports', 'parsePaymentDiscountPct', transformSync(utilsSource, { loader: 'ts', format: 'cjs' }).code)(utilsModule, utilsModule.exports, load('tienda/src/lib/product-pricing.js').parsePaymentDiscountPct);
const { parseDiscountPct } = utilsModule.exports;
for (const value of [0.1, 10, '10', '10%', '0,1']) assert.equal(parseDiscountPct(value, 0.1), 0.1);
for (const value of [undefined, null, '', 'invalid']) assert.equal(parseDiscountPct(value, 0.1), 0.1);
assert.equal(parseDiscountPct(0, 0.1), 0);
assert.equal(parseDiscountPct(-10, 0.1), 0);
assert.equal(parseDiscountPct(200, 0.1), 0.9);
assert.equal(parseDiscountPct('1%', 0.1), 0.01);
assert.equal(parseDiscountPct('0,5%', 0.1), 0.005);
const adminParser = load('sistema/lib/product-pricing.js').parsePaymentDiscountPct;
for (const value of [0, 10, '10%', '1%', '0,1', undefined, 'invalid', -1, 200]) {
  assert.equal(adminParser(value), parseDiscountPct(value, 0.1), 'same payment normalization in preview and storefront');
}
const discounted = store({ price: 100000, discount: { percentage: 20, amount: 20000 } }).finalPrice;
assert.equal(discounted - Math.round(discounted * parseDiscountPct(10, 0.1) * 100) / 100, 72000, '20% product + 10% payment = 28% total, not 30%');
console.log('Product pricing: 3 real mappers, admin parity, separate discounts, explicit finals, numeric strings, fixed amounts, zero, clamping and no double discount passed.');
