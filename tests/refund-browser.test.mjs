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
  const socket = createNetServer();
  await new Promise((done) => socket.listen(0, "127.0.0.1", done));
  const value = socket.address().port;
  await new Promise((done) => socket.close(done));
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

test("gated refund buyer and admin panels use only synthetic routes and do not blindly retry", { timeout: 120_000 }, async (t) => {
  if (process.platform !== "win32") return t.skip("Windows Edge test");
  const buyerID = "11111111-1111-4111-8111-111111111111";
  const adminID = "22222222-2222-4222-8222-222222222222";
  const tokenFor = (id, role) => `x.${Buffer.from(JSON.stringify({ user_id: id, role })).toString("base64url")}.x`;
  const buyerToken = tokenFor(buyerID, "customer");
  const adminToken = tokenFor(adminID, "admin");
  const ticketID = "33333333-3333-4333-8333-333333333333";
  const orderID = "44444444-4444-4444-8444-444444444444";
  const folio = "55555555-5555-4555-8555-555555555555";
  let submits = 0, approvals = 0, processes = 0, resolutions = 0, linkedReviews = 0, guestStarts = 0, guestVerifies = 0;
  let externalResolved = false, externalClaimed = false;
  let refundStatus = "requested";
  const receipt = () => ({ folio, orderId: orderID, status: refundStatus, reasonCode: "voluntary",
    requestedMinor: "1000", approvedMinor: refundStatus === "requested" ? "0" : "1000",
    currency: "MXN", tickets: [{ ticketId: ticketID, amountMinor: "1000" }],
    history: [{ status: "requested", changedAt: "2026-12-18T00:00:00Z" }] });
  const api = createServer(async (req, res) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Content-Type", "application/json");
    if (req.method === "OPTIONS") { res.statusCode = 204; res.end(); return; }
    const auth = req.headers.authorization;
    if (req.url === `/v1/users/${buyerID}` && auth === `Bearer ${buyerToken}`) {
      res.end(JSON.stringify({ user_id: buyerID, role: "customer", status: "active" })); return;
    }
    if (req.url === `/v1/users/${adminID}` && auth === `Bearer ${adminToken}`) {
      res.end(JSON.stringify({ user_id: adminID, role: "admin", status: "active" })); return;
    }
    if (req.method === "GET" && req.url === "/v1/tickets?page=1&page_size=12" && auth === `Bearer ${buyerToken}`) { res.end('{"tickets":[],"totalPages":0}'); return; }
    if (req.url === "/v1/organizers" && auth === `Bearer ${adminToken}`) { res.end('{"organizers":[]}'); return; }
    if (req.url === "/v1/refund-requests/queue" && auth === `Bearer ${adminToken}` && req.method === "POST") {
      res.end(JSON.stringify({ requests: [{ folio, orderId: orderID, status: refundStatus,
        requestedMinor: "1000", currency: "MXN", ticketCount: 1, requestedAt: "2026-12-18T00:00:00Z",
        reviewOwner: "Administrador asignado", reviewDueAt: "2026-12-18T01:00:00Z", reviewOverdue: true }],
        exceptions: externalResolved ? [] : [{ providerRefundId: "re_synthetic", orderId: orderID, providerStatus: "succeeded",
          amountMinor: "500", currency: "MXN", createdAt: "2026-12-18T00:00:00Z",
          reviewOwner: externalClaimed ? "Administrador asignado" : "Equipo administrador", reviewDueAt: "2026-12-18T01:00:00Z", reviewOverdue: true }],
        openReviewCases: externalResolved ? "0" : "1", overdueReviewCases: externalResolved ? "0" : "1",
        unassignedReviewCases: externalResolved || externalClaimed ? "0" : "1" })); return;
    }
    if (req.url === "/v1/refund-requests/external/claim" && auth === `Bearer ${adminToken}` && req.method === "POST") {
      let body = ""; for await (const part of req) body += part;
      const submitted = JSON.parse(body);
      assert.equal(submitted.provider_refund_id, "re_synthetic");
      assert.ok(submitted.reason.length >= 10);
      externalClaimed = true; res.end("{}"); return;
    }
    if (req.url === "/v1/refund-requests/external/resolve" && auth === `Bearer ${adminToken}` && req.method === "POST") {
      assert.equal(externalClaimed, true, "external case was resolved without an individual claim");
      let body = ""; for await (const part of req) body += part;
      const submitted = JSON.parse(body);
      assert.equal(submitted.provider_refund_id, "re_synthetic");
      assert.deepEqual(submitted.ticket_ids, [ticketID]);
      assert.equal(typeof submitted.explanation, "string");
      resolutions++; externalResolved = true; res.end("{}"); return;
    }
    if (req.url === "/v1/refund-requests/guest-access/start" && req.method === "POST") {
      guestStarts++; res.end("{}"); return;
    }
    if (req.url === "/v1/refund-requests/guest-access/verify" && req.method === "POST") {
      let body = ""; for await (const part of req) body += part;
      const submitted = JSON.parse(body);
      guestVerifies++;
      if (submitted.folio !== folio || submitted.code !== "synthetic-code") { res.statusCode = 404; res.end("{}"); return; }
      res.end('{"accessToken":"synthetic-scoped-token"}'); return;
    }
    if (req.url === "/v1/refund-eligible-tickets" && auth === `Bearer ${buyerToken}` && req.method === "POST") {
      res.end(JSON.stringify({ tickets: [{ ticketId: ticketID, orderId: orderID, eventName: "Evento sintético",
        paidMinor: "1000", currency: "MXN", voluntaryAvailable: true }] })); return;
    }
    if (req.url === "/v1/refund-requests" && auth === `Bearer ${buyerToken}` && req.method === "POST") {
      let body = ""; for await (const part of req) body += part;
      const submitted = JSON.parse(body);
      assert.deepEqual(submitted.ticket_ids, [ticketID]);
      assert.equal(submitted.order_id, orderID);
      assert.equal(submitted.reason_code, "voluntary");
      assert.equal(submitted.amount, undefined);
      submits++;
      res.end(JSON.stringify(receipt())); return;
    }
    if (req.url === `/v1/refund-requests/${folio}/status` && req.method === "POST") {
      let body = ""; for await (const part of req) body += part;
      const submitted = JSON.parse(body || "{}");
      if (auth === `Bearer ${buyerToken}` || auth === `Bearer ${adminToken}` ||
          submitted.guest_access_token === "synthetic-scoped-token") { res.end(JSON.stringify(receipt())); return; }
      res.statusCode = 404; res.end("{}"); return;
    }
    if (req.url === `/v1/refund-requests/${folio}/approve` && auth === `Bearer ${adminToken}` && req.method === "POST") {
      approvals++; refundStatus = "approved"; res.end(JSON.stringify(receipt())); return;
    }
    if (req.url === `/v1/refund-requests/${folio}/process` && auth === `Bearer ${adminToken}` && req.method === "POST") {
      processes++; refundStatus = "processing"; res.statusCode = 503; res.end('{"message":"outcome uncertain"}'); return;
    }
    if (req.url === `/v1/refund-requests/${folio}/resolve` && auth === `Bearer ${adminToken}` && req.method === "POST") {
      linkedReviews++; res.statusCode = 409; res.end('{"message":"provider outcome still unknown"}'); return;
    }
    res.statusCode = 404; res.end("{}");
  });
  await new Promise((done) => api.listen(0, "127.0.0.1", done));
  const frontPort = await freePort(), debugPort = await freePort();
  const profile = await mkdtemp(join(tmpdir(), "osmi-a5-refund-"));
  const front = spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev", "-H", "127.0.0.1", "-p", String(frontPort)], {
    cwd: process.cwd(), windowsHide: true, stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, NEXT_PUBLIC_API_URL: `http://127.0.0.1:${api.address().port}`,
      NEXT_PUBLIC_OSMI_TICKET_REFUNDS_ENABLED: "true", NEXT_TELEMETRY_DISABLED: "1" },
  });
  let log = "";
  front.stdout.on("data", (part) => { log += part.toString(); });
  front.stderr.on("data", (part) => { log += part.toString(); });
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
    page = await cdp(await (await fetch(`http://127.0.0.1:${debugPort}/json/new?about:blank`, { method: "PUT" })).json());
    await page.send("Page.enable");
    await page.send("Network.setCookie", { name: "token", value: buyerToken, url: `http://127.0.0.1:${frontPort}/` });
    await page.send("Page.navigate", { url: `http://127.0.0.1:${frontPort}/dashboard` });
    await until(page, "document.body?.innerText?.includes('Evento sintético')");
    assert.equal(await page.eval("document.body?.innerText?.includes('$10.00')"), true);
    await page.eval("document.querySelector('input[type=checkbox]')?.click()");
    await page.eval("[...document.querySelectorAll('button')].find(b=>b.textContent?.includes('Enviar solicitud'))?.click()");
    await until(page, `document.body?.innerText?.includes('${folio}')`);
    assert.equal(submits, 1, "browser submitted a duplicate request");
    assert.equal(await page.eval("document.body?.innerText?.includes('Seguimiento')"), true);
    await page.send("Network.setCookie", { name: "token", value: adminToken, url: `http://127.0.0.1:${frontPort}/` });
    await page.send("Page.navigate", { url: `http://127.0.0.1:${frontPort}/admin` });
    await until(page, "document.body?.innerText?.includes('Solicitudes de devolución')");
    await until(page, "document.body?.innerText?.includes('re_synthetic')");
    assert.equal(await page.eval("document.body?.innerText?.includes('Excepciones financieras sin boleto identificado: 1')"), true);
    assert.equal(await page.eval("document.body?.innerText?.includes('Casos financieros abiertos: 1. Vencidos: 1. Sin administrador asignado: 1.')"), true);
    await page.eval(`document.querySelector('[aria-label="Bandeja de reembolsos"] button.underline')?.click()`);
    await page.eval("[...document.querySelectorAll('button')].find(b=>b.textContent?.includes('Consultar'))?.click()");
    await until(page, "document.body?.innerText?.includes('Aprobar sin procesar')");
    await page.eval("[...document.querySelectorAll('button')].find(b=>b.textContent?.includes('Aprobar sin procesar'))?.click()");
    await until(page, "document.body?.innerText?.includes('Procesar devolución aprobada')");
    await page.eval("window.confirm=()=>true; [...document.querySelectorAll('button')].find(b=>b.textContent?.includes('Procesar devolución aprobada'))?.click()");
    await until(page, "document.body?.innerText?.includes('resultado financiero necesita conciliación')");
    assert.equal(approvals, 1);
    assert.equal(processes, 1, "uncertain provider response caused a blind retry");
    await page.eval("[...document.querySelectorAll('button')].find(b=>b.textContent?.includes('Consultar'))?.click()");
    await until(page, "document.body?.innerText?.includes('Consultar proveedor y conciliar')");
    await page.eval("var field=[...document.querySelectorAll('textarea')].find(x=>x.closest('label')?.textContent?.includes('Motivo y evidencia')); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(field,'Synthetic provider check'); field.dispatchEvent(new Event('input',{bubbles:true}))");
    await page.eval("window.confirm=()=>true; [...document.querySelectorAll('button')].find(b=>b.textContent?.includes('Consultar proveedor y conciliar'))?.click()");
    await until(page, "document.body?.innerText?.includes('El proveedor aún no permite una conciliación segura')");
    assert.equal(linkedReviews, 1);
    assert.equal(processes, 1, "manual provider inspection created another refund");
    await page.eval("[...document.querySelectorAll('button')].find(b=>b.textContent?.includes('Revisar caso'))?.click()");
    await until(page, "document.querySelector('[aria-label=\"Conciliación externa\"]') !== null");
    await page.eval(`var inputs=document.querySelectorAll('[aria-label="Conciliación externa"] textarea'); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(inputs[0],'${ticketID}'); inputs[0].dispatchEvent(new Event('input',{bubbles:true})); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(inputs[1],'Synthetic verified provider record'); inputs[1].dispatchEvent(new Event('input',{bubbles:true}))`);
    await page.eval("[...document.querySelectorAll('button')].find(b=>b.textContent?.includes('Asignarme este caso'))?.click()");
    await until(page, "document.body?.innerText?.includes('Caso asignado a tu revisión')");
    assert.equal(externalClaimed, true, "external case was not claimed by the administrator");
    await page.eval("[...document.querySelectorAll('button')].find(b=>b.textContent?.includes('Verificar y conciliar boletos'))?.click()");
    await until(page, "document.body?.innerText?.includes('Excepciones financieras sin boleto identificado: 0')");
    assert.equal(resolutions, 1, "manual case was submitted more than once");
    await page.send("Network.deleteCookies", { name: "token", url: `http://127.0.0.1:${frontPort}/` });
    await page.send("Page.navigate", { url: `http://127.0.0.1:${frontPort}/refunds/follow-up` });
    await until(page, "document.body?.innerText?.includes('Seguimiento de tu devolución')");
    await sleep(1000);
    assert.equal(await page.eval(`document.body?.innerText?.includes('${ticketID}')`), false, "folio alone exposed a ticket");
    await until(page, "document.querySelectorAll('main section form input').length === 2");
    await page.eval("document.querySelectorAll('main section form input')[0]?.focus()");
    await page.send("Input.insertText", { text: folio });
    await until(page, `document.querySelectorAll('main section form input')[0]?.value === '${folio}'`);
    await page.eval("document.querySelectorAll('main section form input')[1]?.focus()");
    await page.send("Input.insertText", { text: "guest@example.invalid" });
    await until(page, "document.querySelectorAll('main section form input')[1]?.value === 'guest@example.invalid'");
    await page.eval("document.querySelector('main section form button')?.click()");
    await until(page, "document.body?.innerText?.includes('recibirás un código')");
    assert.equal(guestStarts, 1);
    assert.equal(await page.eval(`document.body?.innerText?.includes('${ticketID}')`), false, "email plus folio exposed a ticket");
    for (const invalidCode of ["wrong-code", "expired-code", "used-code"]) {
      const before = guestVerifies;
      await page.eval("document.querySelector('main section form input')?.focus()");
      await page.send("Input.insertText", { text: invalidCode });
      await page.eval("document.querySelector('main section form button')?.click()");
      for (let i = 0; i < 100 && guestVerifies === before; i++) await sleep(20);
      assert.equal(guestVerifies, before + 1, `${invalidCode} did not reach the isolated verifier`);
      await until(page, "document.body?.innerText?.includes('El código no es válido o ha vencido')");
      assert.equal(await page.eval(`document.body?.innerText?.includes('${ticketID}')`), false, `${invalidCode} exposed a ticket`);
    }
    await page.eval("document.querySelector('main section form input')?.focus()");
    await page.send("Input.insertText", { text: "synthetic-code" });
    await page.eval("document.querySelector('main section form button')?.click()");
    await until(page, `document.body?.innerText?.includes('${ticketID}')`);
    assert.equal(guestVerifies, 4);
    assert.equal(await page.eval("location.href.includes('synthetic-scoped-token')"), false, "guest token entered URL history");
  } finally {
    if (browser) await Promise.race([browser.send("Browser.close").catch(() => {}), sleep(500)]);
    page?.close(); browser?.close(); edge?.kill(); front.kill();
    api.closeAllConnections(); api.close();
    await rm(profile, { recursive: true, force: true, maxRetries: 15, retryDelay: 300 });
  }
});
