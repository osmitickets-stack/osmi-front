import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { createServer as createNetServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const edgePath = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
async function port() {
  const server = createNetServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const value = server.address().port;
  await new Promise((resolve) => server.close(resolve));
  return value;
}
async function cdp(target) {
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener("open", resolve, { once: true });
    socket.addEventListener("error", reject, { once: true });
  });
  let next = 0;
  return {
    async send(method, params = {}) {
      const id = ++next;
      const result = new Promise((resolve, reject) => {
        const received = ({ data }) => {
          const message = JSON.parse(data);
          if (message.id !== id) return;
          socket.removeEventListener("message", received);
          if (message.error || message.result?.exceptionDetails) reject(new Error(JSON.stringify(message.error ?? message.result.exceptionDetails)));
          else resolve(message.result?.result?.value);
        };
        socket.addEventListener("message", received);
      });
      socket.send(JSON.stringify({ id, method, params }));
      return result;
    },
    eval(expression) { return this.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); },
    close() { socket.close(); },
  };
}

test("organizer panel renders the real Gateway shape and removes access after revocation", { timeout: 120_000 }, async (t) => {
  if (process.platform !== "win32") return t.skip("Windows Edge test");
  const token = "synthetic-organizer-token";
  let approved = true;
  let eventReads = 0;
  const event = {
    publicId: "synthetic-event", name: "A5 Evento Aislado",
    startDate: "2027-01-08T21:32:00Z", endDate: "2027-01-08T23:32:00Z",
    location: "Sala A", status: "published", ticketsSold: 2,
    maxAttendees: 20, description: "Sólo datos sintéticos",
  };
  const api = createServer((req, res) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Content-Type", "application/json");
    if (req.method === "OPTIONS") { res.statusCode = 204; res.end(); return; }
    if (req.headers.authorization !== `Bearer ${token}`) { res.statusCode = 401; res.end("{}"); return; }
    if (req.url === "/v1/organizers/me") {
      res.end(JSON.stringify({ organizers: approved ? [{ publicUuid: "synthetic-organizer" }] : [] })); return;
    }
    if (req.url?.startsWith("/v1/events?")) {
      eventReads++;
      res.end(JSON.stringify({ events: [event], totalPages: 1 })); return;
    }
    if (req.url === "/v1/events/synthetic-event") { res.end(JSON.stringify(event)); return; }
    res.statusCode = 404; res.end("{}");
  });
  await new Promise((resolve) => api.listen(0, "127.0.0.1", resolve));
  const frontPort = await port();
  const debugPort = await port();
  const profile = await mkdtemp(join(tmpdir(), "osmi-a5-organizer-"));
  const front = spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev", "-H", "127.0.0.1", "-p", String(frontPort)], {
    cwd: process.cwd(), windowsHide: true, stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, NEXT_PUBLIC_API_URL: `http://127.0.0.1:${api.address().port}`, NEXT_TELEMETRY_DISABLED: "1" },
  });
  let log = "";
  front.stdout.on("data", (chunk) => { log += chunk.toString(); });
  front.stderr.on("data", (chunk) => { log += chunk.toString(); });
  let edge, browser, page;
  try {
    let ready = false;
    for (let i = 0; i < 200 && !ready; i++) {
      try { ready = (await fetch(`http://127.0.0.1:${frontPort}/login`)).ok; }
      catch { await sleep(100); }
    }
    assert.ok(ready, `isolated Front did not start: ${log.slice(-400)}`);
    edge = spawn(edgePath, ["--headless=new", "--no-first-run", "--no-default-browser-check",
      "--remote-debugging-address=127.0.0.1", `--remote-debugging-port=${debugPort}`,
      `--user-data-dir=${profile}`, "about:blank"], { windowsHide: true, stdio: "ignore" });
    let debugReady = false;
    for (let i = 0; i < 100 && !debugReady; i++) {
      try { debugReady = (await fetch(`http://127.0.0.1:${debugPort}/json/version`)).ok; }
      catch { await sleep(100); }
    }
    assert.ok(debugReady, "Edge debugger did not start on loopback");
    browser = await cdp(await (await fetch(`http://127.0.0.1:${debugPort}/json/version`)).json());
    const tab = await fetch(`http://127.0.0.1:${debugPort}/json/new?about:blank`, { method: "PUT" });
    page = await cdp(await tab.json());
    await page.send("Page.enable");
    await page.send("Network.setCookie", { name: "token", value: token, url: `http://127.0.0.1:${frontPort}/` });
    await page.send("Page.navigate", { url: `http://127.0.0.1:${frontPort}/organizador` });
    for (let i = 0; i < 200 && eventReads === 0; i++) await sleep(100);
    for (let i = 0; i < 100; i++) {
      if (await page.eval("document.body?.innerText?.includes('A5 Evento Aislado')")) break;
      await sleep(100);
    }
    const text = await page.eval("document.body?.innerText");
    assert.ok(text.includes("A5 Evento Aislado"), `event not rendered: ${log.slice(-400)}`);
    assert.ok(text.includes("2 boletos vigentes"), "real ticket count not rendered");
    assert.ok(text.includes("No disponibles"), "unavailable revenue not disclosed clearly");
    assert.ok(!text.includes("$0"), "invented zero revenue shown");
    assert.equal(await page.eval("document.querySelector('a[href*=\"/editar\"]') === null"), true);
    await page.send("Page.navigate", { url: `http://127.0.0.1:${frontPort}/organizador/eventos/synthetic-event` });
    for (let i = 0; i < 100; i++) {
      if (await page.eval("document.body?.innerText?.includes('Sólo datos sintéticos')")) break;
      await sleep(100);
    }
    assert.equal(await page.eval("document.body?.innerText?.includes('Sólo datos sintéticos')"), true);
    approved = false;
    const denied = await fetch(`http://127.0.0.1:${frontPort}/organizador/eventos/synthetic-event`, {
      headers: { Cookie: `token=${token}` }, redirect: "manual", cache: "no-store",
    });
    assert.equal(denied.headers.get("location"), "/dashboard", "revoked organizer retained detail navigation");
  } finally {
    if (browser) await Promise.race([browser.send("Browser.close").catch(() => {}), sleep(500)]);
    page?.close(); browser?.close();
    edge?.kill(); front.kill();
    api.closeAllConnections(); api.close();
    await rm(profile, { recursive: true, force: true, maxRetries: 15, retryDelay: 300 });
  }
});
