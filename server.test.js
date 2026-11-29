const { spawn } = require("node:child_process");
const net = require("node:net");
const path = require("node:path");
const { before, after, test } = require("node:test");
const assert = require("node:assert/strict");

let child;
let baseUrl;

async function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(error => error ? reject(error) : resolve(port));
    });
  });
}

before(async () => {
  const port = await freePort();
  baseUrl = `http://127.0.0.1:${port}`;
  child = spawn(process.execPath, [path.join(__dirname, "server.js")], {
    cwd: __dirname,
    env: { ...process.env, PORT: String(port), OPENAI_API_KEY: "" },
    stdio: "ignore"
  });

  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`Server exited with code ${child.exitCode}`);
    try {
      const response = await fetch(`${baseUrl}/api/health`);
      if (response.ok) return;
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error("Server did not become ready within 10 seconds");
});

after(() => {
  if (child && child.exitCode === null) child.kill("SIGTERM");
});

test("health endpoint reports app status without exposing secrets", async () => {
  const response = await fetch(`${baseUrl}/api/health`);
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.ok, true);
  assert.equal(data.app, "COLLOEXPRES");
  assert.equal(data.ai_configured, false);
  assert.equal(typeof data.model, "string");
  assert.equal("api_key" in data, false);
});

test("list interpretation reports missing API key clearly", async () => {
  const response = await fetch(`${baseUrl}/api/interpret-list`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ prompt: "Leche y pan" })
  });
  assert.equal(response.status, 503);
  const data = await response.json();
  assert.match(data.error, /OPENAI_API_KEY/);
});

test("product analysis rejects unsupported image types", async () => {
  const response = await fetch(`${baseUrl}/api/analyze-product`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ image: "abc", mimeType: "image/gif" })
  });
  assert.equal(response.status, 400);
});
