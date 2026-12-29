import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { createServer as createNetServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const edgePath = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";

async function freeLoopbackPort() {
  const probe = createNetServer();
  await new Promise((done) => probe.listen(0, "127.0.0.1", done));
  const port = probe.address().port;
  await new Promise((done) => probe.close(done));
  return port;
}

async function cdp(target) {
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((done, fail) => {
    socket.addEventListener("open", done, { once: true });
    socket.addEventListener("error", fail, { once: true });
  });
  let nextId = 0;
  return {
    async command(method, params = {}) {
      const id = ++nextId;
      const result = new Promise((done, fail) => {
        const received = (event) => {
          const message = JSON.parse(event.data);
          if (message.id !== id) return;
          socket.removeEventListener("message", received);
          if (message.error || message.result?.exceptionDetails) fail(new Error(JSON.stringify(message.error ?? message.result.exceptionDetails)));
          else done(message.result?.result?.value);
        };
        socket.addEventListener("message", received);
      });
      socket.send(JSON.stringify({ id, method, params }));
      return result;
    },
    evaluate(expression) { return this.command("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); },
    close() { socket.close(); },
  };
}

test("real Front Stripe return uses private guest proof and releases completed checkout only", { timeout: 120_000 }, async (t) => {
  if (process.platform !== "win32") return t.skip("Windows Edge test");
  const orderId = "synthetic-a5-order";
  const proof = "synthetic-a5-private-proof";
  const paymentIntent = "pi_a5_synthetic";
  let confirmationCalls = 0;
  let completed = false;
  let wrongPayload = false;
  let leakedProofInURL = false;
  let leakedProofInReferrer = false;
  const apiServer = createServer(async (req, res) => {
    leakedProofInURL ||= (req.url || "").includes(proof);
    leakedProofInReferrer ||= (req.headers.referer || "").includes(proof);
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    res.setHeader("Cache-Control", "no-store");
    if (req.method === "OPTIONS") { res.statusCode = 204; res.end(); return; }
    if (req.url !== `/v1/orders/${orderId}/confirmation` || req.method !== "POST") {
      res.statusCode = 404; res.end("{}"); return;
    }
    let body = "";
    for await (const chunk of req) body += chunk;
    confirmationCalls++;
    const data = JSON.parse(body);
    if (data.checkout_proof !== proof || data.payment_intent_id !== paymentIntent) wrongPayload = true;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({
      orderId, orderStatus: completed ? "completed" : "pending", paymentStatus: completed ? "paid" : "pending",
      customerEmail: "guest@example.invalid", customerName: "Synthetic Guest", totalAmount: 10, currency: "MXN",
      items: [{ ticketTypeId: "synthetic-type", ticketTypeName: "Test Ticket", quantity: 1,
        unitPrice: 10, totalPrice: 10, eventName: "Isolated Event" }],
    }));
  });
  await new Promise((done) => apiServer.listen(0, "127.0.0.1", done));
  const apiPort = apiServer.address().port;
  const frontPort = await freeLoopbackPort();
  const debugPort = await freeLoopbackPort();
  const profile = await mkdtemp(join(tmpdir(), "osmi-a5-browser-"));
  const front = spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev", "-H", "127.0.0.1", "-p", String(frontPort)], {
    cwd: process.cwd(), windowsHide: true, stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, NEXT_PUBLIC_API_URL: `http://127.0.0.1:${apiPort}`,
      NEXT_TELEMETRY_DISABLED: "1", NEXT_PUBLIC_STRIPE_KEY: "pk_test_a5_isolated",
      ...(process.env.OSMI_A55_CHECK_SUCCESS_HELP === "1" ? { NEXT_PUBLIC_OSMI_BUYER_SUPPORT_ENABLED: "true",
        NEXT_PUBLIC_OSMI_GUEST_PURCHASE_RECOVERY_ENABLED: "true" } : {}) },
  });
  let frontLog = "";
  front.stdout.on("data", (part) => { frontLog += part.toString(); });
  front.stderr.on("data", (part) => { frontLog += part.toString(); });
  let edge;
  let browser;
  let page;
  try {
    let ready = false;
    for (let i = 0; i < 200 && !ready; i++) {
      if (front.exitCode !== null) break;
      try { ready = (await fetch(`http://127.0.0.1:${frontPort}/success`)).ok; }
      catch { await sleep(100); }
    }
    assert.ok(ready, `isolated Front did not start: ${frontLog.slice(-500)}`);
    edge = spawn(edgePath, ["--headless=new", "--no-first-run", "--no-default-browser-check", "--disable-spell-checking", "--disable-background-networking",
      "--remote-debugging-address=127.0.0.1", `--remote-debugging-port=${debugPort}`,
      `--user-data-dir=${profile}`, "about:blank"], { windowsHide: true, stdio: "ignore" });
    let endpointReady = false;
    for (let i = 0; i < 100 && !endpointReady; i++) {
      try { endpointReady = (await fetch(`http://127.0.0.1:${debugPort}/json/version`)).ok; }
      catch { await sleep(100); }
    }
    assert.ok(endpointReady, "Edge loopback debugger did not start");
    browser = await cdp(await (await fetch(`http://127.0.0.1:${debugPort}/json/version`)).json());
    const newTab = await fetch(`http://127.0.0.1:${debugPort}/json/new?about:blank`, { method: "PUT" });
    assert.equal(newTab.status, 200);
    page = await cdp(await newTab.json());
    await page.command("Page.enable");
    await page.command("Page.addScriptToEvaluateOnNewDocument", { source: `
      sessionStorage.setItem('osmi_order_id', ${JSON.stringify(orderId)});
      sessionStorage.setItem('osmi_payment_intent_id', ${JSON.stringify(paymentIntent)});
      sessionStorage.setItem('osmi_checkout_proof', ${JSON.stringify(proof)});
      sessionStorage.setItem('osmi_checkout_email', 'guest@example.invalid');
      sessionStorage.setItem('osmi_checkout_name', 'Synthetic Guest');
      sessionStorage.setItem('osmi_checkout_attempt_id', 'synthetic-attempt');
      localStorage.setItem('osmi_checkout_attempt', JSON.stringify({id:'synthetic-attempt'}));
    ` });
    await page.command("Page.navigate", { url: `http://127.0.0.1:${frontPort}/success?order_id=${orderId}&payment_intent=${paymentIntent}` });
    for (let i = 0; i < 200 && confirmationCalls === 0; i++) await sleep(100);
    assert.ok(confirmationCalls > 0, "real success page did not call isolated confirmation API");
    assert.equal(wrongPayload, false, "Front sent wrong or missing private proof");
    assert.equal(await page.evaluate("location.search"), "", "return query remained in browser history");
    assert.equal(await page.evaluate("sessionStorage.getItem('osmi_checkout_proof')"), proof,
      "pending purchase proof was discarded");
    completed = true;
    for (let i = 0; i < 200; i++) {
      if ((await page.evaluate("document.body?.innerText?.includes('COMPRA CONFIRMADA')")) === true) break;
      await sleep(100);
    }
    assert.equal(await page.evaluate("document.body?.innerText?.includes('COMPRA CONFIRMADA')"), true);
    assert.equal(wrongPayload, false);
    for (let i = 0; i < 200; i++) {
      if ((await page.evaluate("sessionStorage.getItem('osmi_checkout_proof')")) === null) break;
      await sleep(100);
    }
    assert.equal(await page.evaluate("sessionStorage.getItem('osmi_checkout_proof')"), null);
    assert.equal(await page.evaluate("sessionStorage.getItem('osmi_checkout_email')"), null);
    assert.equal(await page.evaluate("sessionStorage.getItem('osmi_checkout_name')"), null);
    assert.equal(await page.evaluate("localStorage.getItem('osmi_checkout_email')"), null);
    assert.equal(await page.evaluate("sessionStorage.getItem('osmi_completed_checkout_proof')"), proof);
    assert.equal(await page.evaluate("localStorage.getItem('osmi_checkout_attempt')"), null);
    assert.equal(await page.evaluate("location.search"), "");
    assert.equal(leakedProofInURL, false, "private proof appeared in a request URL");
    assert.equal(leakedProofInReferrer, false, "private proof appeared in a referrer");
    assert.equal(frontLog.includes(proof), false, "private proof appeared in Front logs");
    if (process.env.OSMI_A55_CHECK_SUCCESS_HELP === "1") {
      const support = 'main a[href="/ayuda/boletos"]';
      assert.equal(await page.evaluate(`!!document.querySelector(${JSON.stringify(support)})`), true);
      await page.evaluate(`document.querySelector(${JSON.stringify(support)}).click()`);
      for (let i = 0; i < 200; i++) {
        if (await page.evaluate("location.pathname === '/ayuda/boletos' && document.body.innerText.includes('Ayuda con mis boletos')")) break;
        await sleep(100);
      }
      assert.equal(await page.evaluate("location.pathname === '/ayuda/boletos' && document.body.innerText.includes('Ayuda con mis boletos')"), true);
      t.diagnostic("A55_SUCCESS_SUPPORT_LINK=PASS");
    }
    t.diagnostic(`real Front return confirmed after ${confirmationCalls} isolated API checks`);
  } finally {
    if (browser) await Promise.race([browser.command("Browser.close").catch(() => {}), sleep(500)]);
    page?.close(); browser?.close(); edge?.kill();
    front.kill();
    apiServer.closeAllConnections(); apiServer.close();
    const expectedPrefix = resolve(tmpdir(), "osmi-a5-browser-");
    assert.ok(resolve(profile).startsWith(expectedPrefix));
    await rm(profile, { recursive: true, force: true, maxRetries: 15, retryDelay: 400 });
  }
});
