import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, basename, join } from "node:path";
import { test } from "node:test";

const edgePath = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const pause = ms => new Promise(done => setTimeout(done, ms));
const loopback = /^http:\/\/127\.0\.0\.1:\d+$/;

async function debugPort() {
  const server = createServer();
  await new Promise((done, fail) => { server.once("error", fail); server.listen(0, "127.0.0.1", done); });
  const { port } = server.address();
  await new Promise(done => server.close(done));
  return port;
}

async function until(check, condition) {
  for (let retry = 0; retry < 180; retry++) {
    if (await check()) return;
    await pause(120);
  }
  throw new Error("Browser condition not reached: " + condition);
}

async function connect(target) {
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((done, fail) => {
    socket.addEventListener("open", done, { once: true });
    socket.addEventListener("error", fail, { once: true });
  });
  let id = 0;
  function send(method, params = {}) {
    const current = ++id;
    return new Promise((done, fail) => {
      const receive = ({ data }) => {
        const result = JSON.parse(data);
        if (result.id !== current) return;
        socket.removeEventListener("message", receive);
        if (result.error || result.result?.exceptionDetails) fail(new Error("Edge command failed: " + method));
        else done(result.result);
      };
      socket.addEventListener("message", receive);
      socket.send(JSON.stringify({ id: current, method, params }));
    });
  }
  return {
    send,
    async evaluate(expression) {
      return (await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })).result.value;
    },
    close() { socket.close(); },
  };
}

async function stopFixture(child) {
  if (!child?.pid || child.exitCode !== null || child.signalCode !== null) return;
  const exited = once(child, "exit").catch(() => {});
  if (process.platform === "win32") {
    const tree = spawn("taskkill.exe", ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" });
    await Promise.race([once(tree, "close").catch(() => {}), pause(3000)]);
  } else {
    child.kill();
  }
  await Promise.race([exited, pause(3000)]);
}

test("buyer support portal and authorized queue cross the isolated live stack", { timeout: 135_000 }, async t => {
  const upstream = process.env.OSMI_A55_LIVE_API;
  if (!upstream) return t.skip("Run with the guarded A5.5 Gateway fixture");
  const bridge = process.env.OSMI_A55_BROWSER_BRIDGE;
  const mailbox = process.env.OSMI_A55_BROWSER_MAILBOX;
  const port = process.env.OSMI_A55_BROWSER_PORT;
  assert.ok(loopback.test(upstream) && loopback.test(bridge) && /^\d+$/.test(port));
  assert.match(mailbox, /^a55-verified-[a-f0-9-]+@example\.invalid$/);
  const front = "http://127.0.0.1:" + port;
  const debug = "http://127.0.0.1:" + await debugPort();
  const profile = await mkdtemp(join(tmpdir(), "osmi-a55-edge-"));
  const next = spawn(process.execPath,
    ["node_modules/next/dist/bin/next", "dev", "-H", "127.0.0.1", "-p", port],
    { cwd: process.cwd(), windowsHide: true, stdio: "ignore", env: {
      ...process.env, NEXT_TELEMETRY_DISABLED: "1", NEXT_PUBLIC_API_URL: upstream,
      NEXT_PUBLIC_OSMI_GUEST_PURCHASE_RECOVERY_ENABLED: "true", NEXT_PUBLIC_OSMI_BUYER_SUPPORT_ENABLED: "true",
      NEXT_PUBLIC_OSMI_TICKET_REFUNDS_ENABLED: "false",
    } });
  let edge, browser, tab;
  const isUp = async url => { try { return (await fetch(url)).ok; } catch { return false; } };
  try {
    await until(() => isUp(front + "/ayuda"), "Next help available");
    const crossOrigin = await fetch(front + "/api/buyer-support/start", {
      method: "POST", headers: { Origin: "http://127.0.0.1:1", "Content-Type": "application/json" },
      body: '{"reason":"wrong_email"}',
    });
    assert.equal(crossOrigin.status, 403);
    const oversized = await fetch(front + "/api/buyer-support/start", {
      method: "POST", headers: { Origin: front, "Content-Type": "application/json" },
      body: JSON.stringify({ reason: "x".repeat(4096) }),
    });
    assert.equal(oversized.status, 413);
    edge = spawn(edgePath, ["--headless=new", "--no-first-run", "--no-default-browser-check",
      "--disable-background-networking", "--disable-spell-checking",
      "--remote-debugging-address=127.0.0.1", "--remote-debugging-port=" + new URL(debug).port,
      "--user-data-dir=" + profile, "about:blank"], { windowsHide: true, stdio: "ignore" });
    await until(() => isUp(debug + "/json/version"), "Edge debugger");
    browser = await connect(await (await fetch(debug + "/json/version")).json());
    tab = await connect(await (await fetch(debug + "/json/new?about:blank", { method: "PUT" })).json());
    const value = (selector, data) => tab.evaluate(`(() => {
      const field=document.querySelector(${JSON.stringify(selector)});
      const setter=Object.getOwnPropertyDescriptor(field instanceof HTMLSelectElement?HTMLSelectElement.prototype:HTMLInputElement.prototype,"value").set;
      setter.call(field,${JSON.stringify(data)});field.dispatchEvent(new Event("input",{bubbles:true}));field.dispatchEvent(new Event("change",{bubbles:true}));
    })()`);
    const clickText = name => tab.evaluate(
      `[...document.querySelectorAll("main button")].find(b=>b.textContent.trim()===${JSON.stringify(name)})?.click()`);
    await tab.send("Page.enable");
    await tab.send("Page.navigate", { url: front + "/ayuda" });
    await until(() => tab.evaluate('!!document.querySelector("main a[href=\'/ayuda/boletos\']")'), "official help link");
    await tab.evaluate('document.querySelector("main a[href=\'/ayuda/boletos\']").click()');
    const intake = 'form[aria-label="Abrir una solicitud de atención"]';
    await until(() => tab.evaluate(`!!document.querySelector(${JSON.stringify(intake)})`), "anonymous intake");
    await value("select[name=reason]", "mailbox_lost");
    await tab.evaluate(`document.querySelector(${JSON.stringify(intake)}).requestSubmit()`);
    await until(() => tab.evaluate("document.querySelector('main').innerText.includes('Solicitud recibida')"), "case written");
    assert.equal(await tab.evaluate("!!document.querySelector('main input[name=code]')"), false);
    const folio = await tab.evaluate("document.querySelector('main').innerText.match(/Folio ([0-9a-f-]{36})/)[1]");
    const receipt = (await tab.send("Network.getCookies", { urls: [front + "/api/buyer-support/status"] })).cookies
      .find(cookie => cookie.name === "osmi-buyer-support");
    assert.ok(receipt.httpOnly && receipt.sameSite === "Strict");
    assert.equal(await tab.evaluate("document.cookie.includes('osmi-buyer-support')"), false);
    assert.equal((await fetch(bridge + "/prepare", { method: "POST", body: JSON.stringify({ folio }) })).status, 200);
    await clickText("Actualizar estado");
    await until(() => tab.evaluate("!!document.querySelector('main input[name=email]')"), "approved case displays email verification");
    await value("main input[name=email]", mailbox);
    await clickText("Solicitar código");
    await until(() => tab.evaluate("document.querySelector('main').innerText.includes('Si se pudo preparar')"), "neutral send request");
    const delivery = await fetch(bridge + "/dispatch", { method: "POST", body: "{}" });
    assert.equal(delivery.status, 200);
    const code = await delivery.text();
    assert.match(code, /^[A-Za-z0-9_-]{43}$/);
    await value("main input[name=code]", code);
    await clickText("Verificar y abrir boletos");
    await until(() => tab.evaluate("location.pathname === '/recuperar-boletos' && document.querySelector('main').innerText.includes('Evento A55')"), "recovered ticket listed");
    assert.equal(await tab.evaluate("[...document.querySelectorAll('main button')].filter(b=>b.textContent.trim()==='Abrir boleto').length"), 1);
    await clickText("Abrir boleto");
    const qrSelector = 'main img[src^="data:image/png"]';
    await until(() => tab.evaluate(`!!document.querySelector(${JSON.stringify(qrSelector)})?.naturalWidth`), "private QR rendered");
    const decoder = await readFile(createRequire(import.meta.url).resolve("jsqr"), "utf8");
    await tab.evaluate(decoder + "\n; void 0");
    const shownCredential = await tab.evaluate(`(() => {
      const image = document.querySelector(${JSON.stringify(qrSelector)});
      const canvas = document.createElement("canvas");
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(image, 0, 0);
      const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
      return window.jsQR(pixels.data, canvas.width, canvas.height)?.data;
    })()`);
    assert.ok(typeof shownCredential === "string" && shownCredential.startsWith("OSMI-SUPPORT1."));
    assert.equal((await fetch(bridge + "/scan", {
      method: "POST", body: JSON.stringify({ credential: shownCredential }),
    })).status, 200);
    assert.equal(await tab.evaluate("localStorage.length + sessionStorage.length"), 0);
    const grant = (await tab.send("Network.getCookies", { urls: [front + "/api/guest-recovery/tickets"] })).cookies
      .find(cookie => cookie.name === "osmi-guest-purchases");
    assert.ok(grant.httpOnly && grant.sameSite === "Strict");
    await tab.send("Network.setCookie", { url: front, name: "token", value: process.env.OSMI_A55_BROWSER_STAFF, path: "/" });
    await tab.send("Page.navigate", { url: front + "/soporte/bandeja" });
    await until(() => tab.evaluate("document.querySelector('main').innerText.includes('Actualizar bandeja')"), "authorized staff queue");
  } finally {
    tab?.close();
    if (browser) {
      await Promise.race([browser.send("Browser.close").catch(() => {}), pause(3000)]);
      browser.close();
      if (edge?.exitCode === null && edge.signalCode === null) {
        await Promise.race([once(edge, "exit").catch(() => {}), pause(3000)]);
      }
    }
    await stopFixture(edge);
    await stopFixture(next);
    const resolvedProfile = await realpath(profile);
    const resolvedTemp = await realpath(tmpdir());
    assert.equal(dirname(resolvedProfile).toLowerCase(), resolvedTemp.toLowerCase());
    assert.match(basename(resolvedProfile), /^osmi-a55-edge-[A-Za-z0-9]+$/);
    await rm(resolvedProfile, { recursive: true, force: true, maxRetries: 15, retryDelay: 400 });
  }
});
