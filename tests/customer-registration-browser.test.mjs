import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { createServer as createNetServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const edgePath = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
async function freePort() {
  const server = createNetServer();
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  const value = server.address().port;
  await new Promise((done) => server.close(done));
  return value;
}
async function cdp(target) {
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((done, fail) => {
    socket.addEventListener("open", done, { once: true });
    socket.addEventListener("error", fail, { once: true });
  });
  let sequence = 0;
  return {
    async send(method, params = {}) {
      const id = ++sequence;
      const response = new Promise((done, fail) => {
        const handler = ({ data }) => {
          const message = JSON.parse(data);
          if (message.id !== id) return;
          socket.removeEventListener("message", handler);
          if (message.error || message.result?.exceptionDetails) fail(new Error(JSON.stringify(message.error ?? message.result.exceptionDetails)));
          else done(message.result?.result?.value);
        };
        socket.addEventListener("message", handler);
      });
      socket.send(JSON.stringify({ id, method, params }));
      return response;
    },
    eval(expression) { return this.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); },
    close() { socket.close(); },
  };
}
async function until(page, expression) {
  for (let i = 0; i < 120; i++) {
    if (await page.eval(expression)) return;
    await sleep(100);
  }
  throw new Error(`browser condition was not met: ${expression}`);
}

test("registration hides account state until mailbox proof and redirects only after login", { timeout: 120_000 }, async (t) => {
  if (process.platform !== "win32") return t.skip("Windows Edge test");
  let starts = 0, confirms = 0, logins = 0, logouts = 0;
  let issuedToken = "";
  let effectiveRole = "customer";
  let expired = false;
  const code = "a".repeat(43);
  const userId = "11111111-1111-4111-8111-111111111111";
  const api = createServer(async (req, res) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Content-Type", "application/json");
    if (req.method === "OPTIONS") { res.statusCode = 204; res.end(); return; }
    if (req.method === "POST" && req.url === "/v1/users") {
      starts++; res.end('{"status":"verification_required"}'); return;
    }
    if (req.method === "POST" && req.url === "/v1/users/confirm") {
      confirms++;
      let body = ""; for await (const part of req) body += part;
      if (JSON.parse(body).code !== code) { res.statusCode = 412; res.end('{"message":"private synthetic detail"}'); return; }
      res.end('{"status":"active","role":"customer"}'); return;
    }
    if (req.method === "POST" && req.url === "/v1/auth/login") {
      logins++;
      const payload = Buffer.from(JSON.stringify({ user_id: userId })).toString("base64url");
      issuedToken = `fixture.${payload}.session-${logins}`;
      res.end(JSON.stringify({ token: issuedToken, user: { role: "customer" } })); return;
    }
    if ([`/v1/users/${userId}`, "/v1/tickets", "/v1/organizers/me", "/v1/check-in/events", "/v1/auth/logout"].includes(req.url)) {
      if (!issuedToken || expired || req.headers.authorization !== `Bearer ${issuedToken}`) {
        res.statusCode = 401; res.end('{"message":"private synthetic session detail"}'); return;
      }
      if (req.method === "POST" && req.url === "/v1/auth/logout") {
        let body = ""; for await (const part of req) body += part;
        if (JSON.parse(body).token !== issuedToken) { res.statusCode = 403; res.end("{}"); return; }
        logouts++; issuedToken = ""; res.end("{}"); return;
      }
      if (req.url === `/v1/users/${userId}`) {
        res.end(JSON.stringify({ userId, name: "Synthetic Buyer", status: "active", role: effectiveRole })); return;
      }
      if (req.url === "/v1/organizers/me") { res.end('{"organizers":[]}'); return; }
      if (req.url === "/v1/check-in/events") { res.end('{"events":[{"id":"synthetic-event"}]}'); return; }
      res.end('{"tickets":[]}'); return;
    }
    res.statusCode = 404; res.end("{}");
  });
  await new Promise((done) => api.listen(0, "127.0.0.1", done));
  const frontPort = await freePort();
  const debugPort = await freePort();
  const profile = await mkdtemp(join(tmpdir(), "osmi-a5-register-"));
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
      try { ready = (await fetch(`http://127.0.0.1:${frontPort}/register`)).ok; }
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
    await page.send("Page.navigate", { url: `http://127.0.0.1:${frontPort}/register` });
    await until(page, "document.querySelector('form input[type=email]') !== null");
	await until(page, "Object.keys(document.querySelector('form')||{}).some(k=>k.startsWith('__reactFiber$'))");
    const inputs = ["Synthetic Buyer", "buyer@example.invalid", "synthetic-password", "synthetic-password"];
    for (let i = 0; i < inputs.length; i++) {
      await page.eval(`document.querySelectorAll('form input')[${i}]?.focus()`);
      await page.send("Input.insertText", { text: inputs[i] });
	  await until(page, `document.querySelectorAll('form input')[${i}]?.value?.length === ${inputs[i].length}`);
    }
	for (let i = 0; i < 30 && !(await page.eval("document.querySelector('form button[type=submit]')?.disabled === false")); i++) await sleep(100);
	assert.equal(await page.eval("document.querySelector('form button[type=submit]')?.disabled"), false,
	  JSON.stringify(await page.eval("[...document.querySelectorAll('form input')].map(x=>[x.type,x.value.length])")));
    await page.eval("document.querySelector('form button[type=submit]')?.click()");
    await until(page, "document.querySelector('#registration-code') !== null");
    assert.equal(starts, 1);
    assert.equal(logins, 0, "unverified registration logged in");
    assert.equal(await page.eval("document.cookie.includes('token=')"), false);
    await page.eval("document.querySelector('#registration-code')?.focus()");
    await page.send("Input.insertText", { text: "b".repeat(43) });
    await page.eval("document.querySelector('#registration-code').closest('form').querySelector('button[type=submit]')?.click()");
    await until(page, "document.body?.innerText?.includes('El código no está disponible')");
    assert.equal(logins, 0, "wrong code logged in");
    assert.equal(await page.eval("document.body?.innerText?.includes('private synthetic detail')"), false);
    await page.eval(`var field=document.querySelector('#registration-code');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(field,'${code}');field.dispatchEvent(new Event('input',{bubbles:true}))`);
    await page.eval("document.querySelector('#registration-code').closest('form').querySelector('button[type=submit]')?.click()");
    await until(page, "location.pathname === '/dashboard'");
    await until(page, "document.body?.innerText.includes('No tienes boletos') && !!document.querySelector('button[aria-label=\"Cerrar sesión\"]')");
    assert.equal(confirms, 2);
    assert.equal(logins, 1);

    const scanner = "document.querySelector('a[href=\"/dashboard/scanner\"]')";
    const admin = "document.querySelector('a[href=\"/admin\"]')";
    const organizer = "document.querySelector('a[href=\"/organizador\"]')";
    assert.equal(await page.eval(`!!(${scanner} || ${admin} || ${organizer})`), false);
    effectiveRole = "staff";
    await page.eval("window.dispatchEvent(new Event('focus'))");
    await until(page, `!!${scanner}`);
    assert.equal(await page.eval(`!!${admin}`), false);
    effectiveRole = "admin";
    await page.eval("window.dispatchEvent(new Event('focus'))");
    await until(page, `!!${scanner} && !!${admin}`);
    effectiveRole = "customer";
    await page.eval("window.dispatchEvent(new Event('focus'))");
    await until(page, `!${scanner} && !${admin} && !!document.querySelector('button[aria-label="Cerrar sesión"]')`);

    await page.eval("document.querySelector('button[aria-label=\"Cerrar sesión\"]').click()");
    await until(page, "location.pathname === '/' && !document.cookie.includes('token=')");
    assert.equal(logouts, 1);
    await page.send("Page.navigate", { url: `http://127.0.0.1:${frontPort}/login` });
    await until(page, "Object.keys(document.querySelector('#login-email')||{}).some(k=>k.startsWith('__reactFiber$'))");
    for (const [id, value] of [["login-email", inputs[1]], ["login-password", inputs[2]]]) {
      await page.eval(`document.querySelector('#${id}').focus()`);
      await page.send("Input.insertText", { text: value });
    }
    await page.eval("document.querySelector('#login-email').closest('form').querySelector('button[type=submit]').click()");
    await until(page, "location.pathname === '/dashboard' && document.body?.innerText.includes('No tienes boletos')");
    assert.equal(logins, 2);
    expired = true;
    await page.send("Page.reload");
    await until(page, "document.body?.innerText.includes('Tu sesión venció') && !document.cookie.includes('token=')");
    assert.equal(await page.eval("document.body.innerText.includes('private synthetic session detail')"), false);
  } finally {
    if (browser) await Promise.race([browser.send("Browser.close").catch(() => {}), sleep(500)]);
    page?.close(); browser?.close(); edge?.kill(); front.kill();
    api.closeAllConnections(); api.close();
    await rm(profile, { recursive: true, force: true, maxRetries: 15, retryDelay: 300 });
  }
});
