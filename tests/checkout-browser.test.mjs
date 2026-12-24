import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { createServer as createNetServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import ts from "typescript";

const sleep = (ms) => new Promise((resolveSleep) => setTimeout(resolveSleep, ms));
const edgePath = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";

async function cdp(tab) {
  const socket = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((resolveOpen, rejectOpen) => {
    socket.addEventListener("open", resolveOpen, { once: true });
    socket.addEventListener("error", rejectOpen, { once: true });
  });
  let nextId = 0;
  return {
    id: tab.id,
    async command(method, params = {}) {
      const id = ++nextId;
      const result = new Promise((resolveResult, rejectResult) => {
        const onMessage = (event) => {
          const message = JSON.parse(event.data);
          if (message.id !== id) return;
          socket.removeEventListener("message", onMessage);
          if (message.error || message.result?.exceptionDetails) rejectResult(new Error(JSON.stringify(message.error ?? message.result.exceptionDetails)));
          else resolveResult(message.result.result?.value);
        };
        socket.addEventListener("message", onMessage);
      });
      socket.send(JSON.stringify({ id, method, params }));
      return result;
    },
    evaluate(expression) { return this.command("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); },
    async close() {
      if (socket.readyState === WebSocket.CLOSED) return;
      const closed = new Promise((resolveClose) => {
        socket.addEventListener("close", resolveClose, { once: true });
        setTimeout(resolveClose, 500).unref();
      });
      socket.close();
      await closed;
    },
  };
}

test("actual browser serializes independent checkout tabs with Web Locks", { timeout: 45_000 }, async (t) => {
  if (process.platform !== "win32") return t.skip("Windows Edge test");
  const source = readFileSync(resolve("src/lib/checkout-flow.ts"), "utf8");
  const moduleCode = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
  let orderCalls = 0;
  let intentCalls = 0;
  let failIntentOnce = false;
  let safeRelease = false;
  const page = `<!doctype html><script type="module">
    import { prepareCheckout, browserCheckoutCoordinator, clearCompletedCheckoutAttempt, reviewAbandonedCheckout } from '/checkout-flow.js';
    const input = { email:'guest@example.test', name:'Browser Guest', tickets:[{ticketTypeId:'synthetic-type',quantity:1}] };
    const api = { async post(path, body) {
      const response = await fetch(path === '/v1/orders' ? '/fake-order' : path === '/v1/payments/intent' ? '/fake-intent' : '/fake-release', {
        method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body)
      });
      if (!response.ok) throw new Error('Synthetic provider failure');
      return response.json();
    }};
    window.runCheckout = async () => {
      try { return {status:'ok', result:await prepareCheckout(api, sessionStorage, input, browserCheckoutCoordinator())}; }
      catch (error) { return {status:'error', name:error.name}; }
    };
    window.reviewCheckout = () => reviewAbandonedCheckout(api, sessionStorage, browserCheckoutCoordinator());
    window.finishVerifiedCheckout = async () => {
      await clearCompletedCheckoutAttempt(sessionStorage, browserCheckoutCoordinator());
      for (const key of ['osmi_order_id','osmi_client_secret','osmi_checkout_proof','osmi_order_email','osmi_order_name','osmi_order_cart']) sessionStorage.removeItem(key);
    };
    window.readyForTest = true;
  </script>`;
  const server = createServer(async (req, res) => {
    if (req.url === "/checkout-flow.js") {
      res.setHeader("Content-Type", "text/javascript");
      res.end(moduleCode);
    } else if (req.url === "/fake-order" && req.method === "POST") {
      let body = "";
      for await (const chunk of req) body += chunk;
      orderCalls++;
      await sleep(100);
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ public_id: `synthetic-order-${orderCalls}`, checkout_proof: JSON.parse(body).checkout_proof }));
    } else if (req.url === "/fake-intent" && req.method === "POST") {
      intentCalls++;
      res.setHeader("Content-Type", "application/json");
      if (failIntentOnce) {
        failIntentOnce = false;
        res.statusCode = 503;
        res.end("{}");
        return;
      }
      res.end(JSON.stringify({ client_secret: "synthetic-client-secret" }));
    } else if (req.url === "/fake-release" && req.method === "POST") {
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ safe_to_start_new: safeRelease }));
    } else {
      res.setHeader("Content-Type", "text/html");
      res.end(page);
    }
  });
  await new Promise((resolveListen) => server.listen(0, "127.0.0.1", resolveListen));
  const site = `http://127.0.0.1:${server.address().port}`;
  const profile = await mkdtemp(join(tmpdir(), "osmi-a5-browser-"));
  const probe = createNetServer();
  await new Promise((resolveListen) => probe.listen(0, "127.0.0.1", resolveListen));
  const debugPort = probe.address().port;
  await new Promise((resolveClose) => probe.close(resolveClose));
  const edge = spawn(edgePath, [
    "--headless=new", "--no-first-run", "--no-default-browser-check",
    "--remote-debugging-address=127.0.0.1", `--remote-debugging-port=${debugPort}`,
    `--user-data-dir=${profile}`, "about:blank",
  ], { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
  edge.unref();
  let stderr = "";
  edge.stderr.on("data", (chunk) => { stderr += chunk.toString(); });
  const connections = [];
  let browserConnection;
  try {
    let ready = false;
    const endpoint = `http://127.0.0.1:${debugPort}`;
    for (let i = 0; i < 100 && !ready; i++) {
      try { ready = (await fetch(`${endpoint}/json/version`)).ok; }
      catch { await sleep(100); }
    }
    assert.ok(ready, `Edge did not start its loopback debugging endpoint: ${stderr.slice(-300)}`);
    browserConnection = await cdp(await (await fetch(`${endpoint}/json/version`)).json());
    t.diagnostic("Edge loopback debugging started");
    const waitPageReady = async (connection) => {
      let pageReady = false;
      for (let i = 0; i < 100 && !pageReady; i++) {
        try { pageReady = await connection.evaluate("window.readyForTest === true"); }
        catch { /* Navigation can replace the first execution context. */ }
        if (!pageReady) await sleep(50);
      }
      assert.ok(pageReady, "checkout module did not load in isolated Edge tab");
    };
    const newTab = async () => {
      const response = await fetch(`${endpoint}/json/new?${encodeURIComponent(site)}`, { method: "PUT" });
      assert.equal(response.status, 200);
      const connection = await cdp(await response.json());
      connections.push(connection);
      await waitPageReady(connection);
      return connection;
    };
    const first = await newTab();
    t.diagnostic("First tab ready");
    const second = await newTab();
    t.diagnostic("Second tab ready");
    const results = await Promise.all([first.evaluate("window.runCheckout()"), second.evaluate("window.runCheckout()")]);
    t.diagnostic(`Browser result statuses: ${results.map((value) => value.status).join(",")}`);
    assert.deepEqual(results.map((value) => value.status).sort(), ["error", "ok"]);
    assert.equal(results.find((value) => value.status === "error").name, "Error");
    assert.equal(orderCalls, 1);
    assert.equal(intentCalls, 1);
    const shared = await first.evaluate("JSON.parse(localStorage.getItem('osmi_checkout_attempt'))");
    assert.equal(typeof shared.id, "string");
    assert.equal(Object.hasOwn(shared, "checkoutProof"), false);
    assert.equal(typeof shared.recoveryKey, "string");
    const losingTab = results[0].status === "error" ? first : second;
    const winningTab = results[0].status === "ok" ? first : second;
    assert.notEqual(shared.recoveryKey, await winningTab.evaluate("sessionStorage.getItem('osmi_checkout_proof')"));
    assert.equal(await losingTab.evaluate("sessionStorage.getItem('osmi_checkout_proof') === null"), true);
    await winningTab.command("Page.reload", { ignoreCache: true });
    await sleep(150);
    await waitPageReady(winningTab);
    const repeated = await winningTab.evaluate("window.runCheckout()");
    assert.equal(repeated.status, "ok");
    assert.equal(orderCalls, 1);
    assert.equal(intentCalls, 1);
    await winningTab.evaluate("window.finishVerifiedCheckout()");
    failIntentOnce = true;
    const failedIntent = await winningTab.evaluate("window.runCheckout()");
    assert.equal(failedIntent.status, "error");
    assert.equal(orderCalls, 2);
    assert.equal(intentCalls, 2);
    const deliberate = await winningTab.evaluate("window.runCheckout()");
    assert.equal(deliberate.status, "ok");
    assert.equal(orderCalls, 2);
    assert.equal(intentCalls, 3);
    const closed = await fetch(`${endpoint}/json/close/${winningTab.id}`);
    assert.equal(closed.status, 200);
    const replacement = await newTab();
    const stranded = await replacement.evaluate("window.runCheckout()");
    assert.equal(stranded.status, "error");
    assert.equal(orderCalls, 2);
    assert.equal(intentCalls, 3);
    assert.equal(await replacement.evaluate("sessionStorage.getItem('osmi_checkout_proof') === null"), true);
    assert.equal(await replacement.evaluate("window.reviewCheckout()"), "blocked");
    assert.equal(orderCalls, 2);
    safeRelease = true; // Synthetic Server has verified the old payment is final.
    assert.equal(await replacement.evaluate("window.reviewCheckout()"), "ready");
    const afterRelease = await replacement.evaluate("window.runCheckout()");
    assert.equal(afterRelease.status, "ok");
    assert.equal(orderCalls, 3);
    assert.equal(intentCalls, 4);
  } finally {
    if (browserConnection) {
      await Promise.race([browserConnection.command("Browser.close").catch(() => {}), sleep(500)]);
      await browserConnection.close();
    }
    await Promise.all(connections.map((connection) => connection.close()));
    edge.kill();
    edge.stdout.destroy();
    edge.stderr.destroy();
    server.closeAllConnections();
    server.close();
    const expectedPrefix = resolve(tmpdir(), "osmi-a5-browser-");
    assert.ok(resolve(profile).startsWith(expectedPrefix), "unexpected temporary Edge profile path");
    await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
});
