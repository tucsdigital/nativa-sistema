// Exercise the actual upload route; auth/storage are isolated fixtures, no bucket writes.
const assert = require("node:assert/strict");
const path = require("node:path");
const Module = require("node:module");
const esbuild = require("esbuild");

(async () => {
  const root = path.resolve(__dirname, "..");
  const result = await esbuild.build({
    entryPoints: [path.join(root, "app/api/promotions/logo/route.js")],
    alias: { "@": root }, platform: "node", format: "cjs", bundle: true, write: false,
    external: ["next/server"],
    plugins: [{
      name: "isolated-upload-dependencies",
      setup(build) {
        build.onResolve({ filter: /^@\/lib\/(firebase-admin|r2-storage)$/ }, (args) => ({ path: args.path, namespace: "fixture" }));
        build.onLoad({ filter: /.*/, namespace: "fixture" }, ({ path: name }) => ({ contents: name.endsWith("firebase-admin")
          ? `export function getAdminAuth() { return { async verifyIdToken(token, checkRevoked) { globalThis.fixtureVerifications.push(checkRevoked); if (!['fixture-admin', 'fixture-viewer'].includes(token)) throw new Error('Invalid token'); return {uid: token, email: 'user@example.com', email_verified: false, role: token === 'fixture-admin' ? 'admin' : 'viewer'}; } }; }`
          : `export async function uploadFileToR2(options) { globalThis.fixtureUploads.push(options); return { url: 'https://logo.example.test/' + options.key }; }`,
        }));
      },
    }],
  });
  const compiled = new Module(path.join(__dirname, "_in_memory_logo_route.cjs"), module);
  compiled.filename = path.join(__dirname, "_in_memory_logo_route.cjs");
  compiled.paths = module.paths;
  compiled._compile(result.outputFiles[0].text, compiled.filename);
  const { POST } = compiled.exports;
  global.fixtureUploads = [];
  global.fixtureVerifications = [];
  const invoke = async (bytes, type, auth = "Bearer fixture-admin", extraHeaders = {}) => {
    const form = new FormData(); form.append("file", new File([bytes], "../../attempted.svg.png", { type }));
    const response = await POST(new Request("http://localhost/api/promotions/logo", { method: "POST", body: form, headers: { ...(auth ? { authorization: auth } : {}), ...extraHeaders } }));
    return { status: response.status, data: await response.json() };
  };
  const png = Buffer.alloc(40);
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(png); png.write("IHDR", 12); png.writeUInt32BE(300, 16); png.writeUInt32BE(150, 20);
  assert.equal((await invoke(png, "image/png", "")).status, 401);
  assert.equal((await invoke(png, "image/png", "Bearer invalid-token")).status, 401);
  assert.equal((await invoke(png, "image/png", "Basic fixture-viewer")).status, 401);
  assert.equal((await invoke(Buffer.from("<svg/>"), "image/svg+xml")).status, 400);
  assert.equal((await invoke(Buffer.from("<svg/>"), "image/png")).status, 400);
  assert.equal((await invoke(Buffer.alloc(2 * 1024 * 1024 + 1), "image/png")).status, 413);
  assert.equal((await invoke(png, "image/png", "Bearer fixture-admin", { "content-length": String(3 * 1024 * 1024) })).status, 413);
  const large = Buffer.from(png); large.writeUInt32BE(4097, 16);
  assert.equal((await invoke(large, "image/png")).status, 400);
  assert.equal(global.fixtureUploads.length, 0, "invalid/unauthorized uploads never reach storage");
  const valid = await invoke(png, "image/png");
  assert.equal(valid.status, 200);
  assert.equal(valid.data.width, 300);
  assert.equal(valid.data.height, 150);
  assert.match(global.fixtureUploads[0].key, /^promociones\/logos\/[0-9a-f-]{36}\.png$/);
  assert.equal(global.fixtureUploads[0].contentType, "image/png");
  assert.equal((await invoke(png, "image/png", "Bearer fixture-viewer")).status, 200, "ordinary authenticated users do not need admin claims, verified email or an allowlist");
  assert.equal(global.fixtureUploads.length, 2);
  assert.ok(global.fixtureVerifications.every((checkRevoked) => checkRevoked === true), "session revocation validation stays enabled");
  delete global.fixtureUploads;
  delete global.fixtureVerifications;
  console.log("Promotion access/upload: authenticated non-admin access, rejection of missing/invalid sessions, revocation validation and image checks passed without real storage writes.");
})().catch((error) => { console.error(error); process.exitCode = 1; });
