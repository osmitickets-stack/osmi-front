import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createServer as createNetServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import jsQR from "jsqr";

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const edgePath = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const syntheticImage = "iVBORw0KGgoAAAANSUhEUgAAAQAAAAEAAQMAAABmvDolAAAABlBMVEX///8AAABVwtN+AAABmElEQVR42uyZPZLsIAyEm5rAIUfwUTgaHI2j+AiEBC76lSTs55ndTbfWKivYH+ZLhITU0uCxxx77sxYp1uXXjsgK+5vsvoANwKtHlrAv3FIJfR45AxKH/ifOb8C4HLkDYs1hB1YWeAaArD9TYfcJWAonyeoGC/c3aX93YNYoCffS1prDD0Xs3sDB1TxebEhfPvEBSAoHsiXixbbqnWzIgf1OAFbS0nVoaIuGsrgDtPiQFQPaN+1sXAPqAFDX94VmGzIldYt0F08A1poln8116ZsS+kxnQNyS3EOTC+g4G8pV03oA5B5UBUExZAP+ywMnACAyTwArwtSC/NZTnABSo44ze7y8PF4ngFbfyDI1baBoIToD7KVaxzF6adprfQGYdTfZ9oAci/Ydb8Cqmuh4vCoNBbsUsTsA1zlEHAx9+uwKOOcs7SErbWp+l0kegHOjJa7rOGmFqDsDbOEhPcQWdx9Z7QqInPNmMXnwpmkdASLge2TNY6r57gyY66tz1fOhgpwAx3cHBTZWz+2BM+Cxxx77dfsXAAD//3yZMB9JloNCAAAAAElFTkSuQmCC";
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
          else done(method === "Runtime.evaluate" ? message.result?.result?.value : message.result);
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

test("registration, private paid tickets, recoverable failures and session expiry in Edge", { timeout: 240_000 }, async (t) => {
  if (process.platform !== "win32") return t.skip("Windows Edge test");
  let starts = 0, confirms = 0, logins = 0, logouts = 0;
  let issuedToken = "";
  let effectiveRole = "customer";
  let expired = false;
  let profileUnavailable = false;
  let history = [];
  let readFailure = "";
  let unavailable = "";
  let detailReads = 0;
  const code = "a".repeat(43);
  const userId = "11111111-1111-4111-8111-111111111111";
  const api = createServer(async (req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    const path = url.pathname;
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Content-Type", "application/json");
    if (req.method === "OPTIONS") { res.statusCode = 204; res.end(); return; }
    if (req.method === "GET" && path === "/v1/events") {
      res.end(JSON.stringify({ events: [{
        publicId: "44444444-4444-4444-8444-444444444444",
        name: "Sesión con Desfragmentado",
        category: "",
        tags: ["musica", "grabacion"],
        description: "Una colaboración de producción musical.",
        location: "Estudio de prueba",
        startDate: "2027-01-09T01:00:00Z",
        status: "published",
      }] })); return;
    }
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
    if ([`/v1/users/${userId}`, "/v1/tickets", "/v1/organizers/me", "/v1/check-in/events", "/v1/auth/logout"].includes(path) || path.startsWith("/v1/tickets/")) {
      if (!issuedToken || expired || req.headers.authorization !== `Bearer ${issuedToken}`) {
        res.statusCode = 401; res.end('{"message":"private synthetic session detail"}'); return;
      }
      if (req.method === "POST" && req.url === "/v1/auth/logout") {
        let body = ""; for await (const part of req) body += part;
        if (JSON.parse(body).token !== issuedToken) { res.statusCode = 403; res.end("{}"); return; }
        logouts++; issuedToken = ""; res.end("{}"); return;
      }
      if (req.url === `/v1/users/${userId}`) {
        if (profileUnavailable) {
          res.removeHeader("Access-Control-Allow-Origin");
          res.statusCode = 503; res.end(JSON.stringify({ code: "OSMI_MAINTENANCE" })); return;
        }
        res.end(JSON.stringify({ userId, name: "Synthetic Buyer", status: "active", role: effectiveRole })); return;
      }
      if (req.url === "/v1/organizers/me") { res.end('{"organizers":[]}'); return; }
      if (req.url === "/v1/check-in/events") { res.end('{"events":[{"id":"synthetic-event"}]}'); return; }
      if (path === "/v1/tickets") {
        if (readFailure === "offline") { req.socket.destroy(); return; }
        if (readFailure === "api") { res.statusCode = 500; res.end('{"message":"private synthetic failure"}'); return; }
        const status = url.searchParams.get("status");
        const items = status ? history.filter(ticket => ticket.status === status) : history;
        const size = Number(url.searchParams.get("page_size") || 12);
        const page = Number(url.searchParams.get("page") || 1);
        res.end(JSON.stringify({ tickets: items.slice((page - 1) * size, page * size), totalPages: Math.ceil(items.length / size) }));
        return;
      }
      const ticket = history.find(item => path === "/v1/tickets/" + item.ticketId);
      detailReads++;
      if (!ticket || ticket.ticketId === unavailable) { res.statusCode = 404; res.end("{}"); return; }
      res.end(JSON.stringify({
        ...ticket, customerName: "Titular de prueba",
        ...(ticket.status === "sold" && !ticket.accessOnHold ? { qrPngBase64: syntheticImage } : {}),
      }));
      return;
    }
    res.statusCode = 404; res.end("{}");
  });
  await new Promise((done) => api.listen(0, "127.0.0.1", done));
  const frontPort = await freePort();
  const debugPort = await freePort();
  const profile = await mkdtemp(join(tmpdir(), "osmi-a5-register-"));
  const front = spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev", "--webpack", "-H", "127.0.0.1", "-p", String(frontPort)], {
    cwd: process.cwd(), windowsHide: true, stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, NEXT_PUBLIC_API_URL: `http://127.0.0.1:${api.address().port}`, NEXT_TELEMETRY_DISABLED: "1" },
  });
  let log = "";
  front.stdout.on("data", (chunk) => { log += chunk.toString(); });
  front.stderr.on("data", (chunk) => { log += chunk.toString(); });
  let edge, browser, page, companion;
  try {
    let ready = false;
    for (let i = 0; i < 400 && !ready; i++) {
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
    const takeTicket = "[...document.querySelectorAll('button')].find(button => button.textContent.includes('Tomar mi boleto'))";
    await until(page, `Object.keys(${takeTicket} || {}).some(key => key.startsWith('__reactFiber$'))`);
    assert.equal(await page.eval("document.querySelector('form input[type=email]')"), null);
    await page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
    await page.send("Emulation.setDeviceMetricsOverride", { width: 375, height: 812, deviceScaleFactor: 1, mobile: true });
    await page.eval(`${takeTicket}.focus()`);
    await until(page, `document.activeElement === ${takeTicket}`);
    await page.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter",
      text: "\r", unmodifiedText: "\r", nativeVirtualKeyCode: 13, windowsVirtualKeyCode: 13 });
    await page.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
    await until(page, "document.activeElement?.id === 'registration-name'");
    const fits = `(() => {
      const form = document.querySelector('form');
      if (!form || document.documentElement.scrollWidth > innerWidth) return false;
      const {left, right} = form.getBoundingClientRect();
      if (left < 0 || right > innerWidth) return false;
      return [...form.querySelectorAll('label + div')].every(row => {
        const [icon, input, toggle] = row.children;
        if (icon?.tagName.toLowerCase() !== 'svg' || input?.tagName !== 'INPUT') return false;
        return icon.getBoundingClientRect().right < input.getBoundingClientRect().left &&
          (!toggle || input.getBoundingClientRect().right <= toggle.getBoundingClientRect().left);
      });
    })()`;
    const sizes = [[320, 568, true], [375, 667, true], [390, 844, true], [768, 1024, true], [844, 390, true], [1024, 600, false], [1280, 820, false], [1440, 900, false]];
    const checkAccountLayout = async (mode) => {
      for (const [width, height, mobile] of sizes) {
        await page.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile });
        await until(page, `innerWidth === ${width} && innerHeight === ${height}`);
        assert.equal(await page.eval(fits), true, `${mode} fields overlap or overflow at ${width} × ${height}`);
        assert.equal(await page.eval("document.querySelector('a[aria-label=\"OSMI, inicio\"]')?.textContent.trim()"), "OSMI");
        if (mode === "login" && width >= 1280 && height >= 820) {
          assert.equal(await page.eval("document.scrollingElement.scrollHeight <= innerHeight + 1"), true,
            `login should fit vertically at ${width} × ${height}`);
        }
        if (width <= 768 || height <= 390) {
          await page.eval("window.scrollTo({ top: 0, behavior: 'instant' })");
          assert.equal(await page.eval("(() => { const {top, bottom} = document.querySelector('#account-title').getBoundingClientRect(); return top >= 0 && top < 160 && bottom < innerHeight; })()"), true,
            `${mode} should keep the headline above the form at ${width} × ${height}`);
        }
      }
    };
    await checkAccountLayout("register");
    await page.eval("document.querySelector('button[aria-label=\"Mostrar contraseña\"]').click()");
    assert.equal(await page.eval("document.querySelector('#registration-password').type"), "text");
    await page.eval("document.querySelector('button[aria-label=\"Ocultar contraseña\"]').click()");
    assert.equal(await page.eval("document.querySelector('#registration-password').type"), "password");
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
    await until(page, "document.body?.innerText?.includes('No pudimos confirmar el código')");
    assert.equal(logins, 0, "wrong code logged in");
    assert.equal(await page.eval("document.body?.innerText?.includes('private synthetic detail')"), false);
    await page.eval(`var field=document.querySelector('#registration-code');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(field,'${code}');field.dispatchEvent(new Event('input',{bubbles:true}))`);
    await page.eval("document.querySelector('#registration-code').closest('form').querySelector('button[type=submit]')?.click()");
    await until(page, "location.pathname === '/dashboard'");
    await until(page, "document.body?.innerText.includes('No tienes boletos') && !!document.querySelector('button[aria-label=\"Cerrar sesión\"]')");
    assert.equal(confirms, 2);
    assert.equal(logins, 1);

    await page.eval("[...document.querySelectorAll('button')].find(b=>b.textContent.includes('Personalizar perfil')).click()");
    await until(page, "!!document.querySelector('input[autocomplete=nickname]')");
    await page.eval("document.querySelector('input[autocomplete=nickname]').focus()");
    await page.send("Input.insertText", { text: "Comprador de prueba" });
    await page.eval("var avatarCanvas=document.createElement('canvas');avatarCanvas.width=avatarCanvas.height=64;avatarCanvas.getContext('2d').fillRect(0,0,64,64);new Promise(resolve=>avatarCanvas.toBlob(blob=>{var transfer=new DataTransfer();transfer.items.add(new File([blob],'perfil.png',{type:'image/png'}));var upload=document.querySelector('input[type=file]');upload.files=transfer.files;upload.dispatchEvent(new Event('change',{bubbles:true}));resolve()},'image/png'))");
    await until(page, "document.querySelector('img[alt=\"Tu foto de perfil\"]')?.complete");
    await page.eval("document.querySelector('input[autocomplete=nickname]').form.querySelector('button[type=submit]').click()");
    await until(page, "document.body.innerText.includes('Cambios guardados en este navegador')");
    await page.send("Page.reload");
    await until(page, "document.querySelector('section[aria-label=\"Mi perfil\"]')?.innerText.includes('Comprador de prueba')");
    assert.equal(await page.eval("!!document.querySelector('img[alt=\"Tu foto de perfil\"]')"), true);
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

    const shadowTab = await fetch("http://127.0.0.1:" + debugPort + "/json/new?about:blank", { method: "PUT" });
    companion = await cdp(await shadowTab.json());
    await companion.send("Page.navigate", { url: "http://127.0.0.1:" + frontPort + "/dashboard" });
    await until(companion, "location.pathname === '/dashboard' && document.body.innerText.includes('No tienes boletos')");
    await page.send("Page.bringToFront");
    await page.eval("document.querySelector('button[aria-label=\"Cerrar sesión\"]').click()");
    try {
      await until(page, "location.pathname === '/' && !document.cookie.includes('token=')");
    } catch (error) {
      throw new Error("Logout did not reach home: " + await page.eval("location.pathname + location.search") + ", logout calls: " + logouts, { cause: error });
    }
    assert.equal(logouts, 1);
    await until(page, "!!document.querySelector('header a[aria-label=\"Iniciar sesión\"]')");
    const captures = process.env.OSMI_PORTADA_CAPTURAS;
    if (captures) await mkdir(captures, { recursive: true });
    await page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
    for (const width of [320, 360, 390, 768, 1024, 1440, 1920]) {
      const height = width <= 390 ? 844 : 960;
      await page.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
      await until(page, "innerWidth === " + width);
      assert.equal(await page.eval("document.documentElement.scrollWidth <= innerWidth"), true, "home overflow at " + width);
      assert.equal(await page.eval("[...document.querySelectorAll('header form input, header form button')].every(item=>{const r=item.getBoundingClientRect();return r.width>0&&r.left>=0&&r.right<=innerWidth})"), true);
      if (captures && [390, 768, 1440].includes(width)) {
        const image = await page.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
        await writeFile(join(captures, "portada-" + width + ".png"), Buffer.from(image.data, "base64"));
      }
    }
    await page.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: false });
    await page.eval("document.querySelector('button[aria-controls=mobile-navigation]').click()");
    await until(page, "document.querySelector('button[aria-controls=mobile-navigation]').getAttribute('aria-expanded') === 'true'");
    await page.eval("window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}))");
    await until(page, "document.querySelector('button[aria-controls=mobile-navigation]').getAttribute('aria-expanded') === 'false'");
    await page.eval("document.querySelector('button[aria-label=\"Destacado siguiente\"]').click()");
    await until(page, "document.querySelector('#inicio h1')?.textContent.includes('novedades')");
    await page.eval("document.querySelector('button[aria-label=\"Destacado anterior\"]').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowLeft',bubbles:true}))");
    await until(page, "document.querySelector('#inicio h1')?.textContent.includes('momentos')");
    assert.equal(await page.eval("!!document.querySelector('button[aria-label=\"Pausar carrusel\"]')"), false);
    assert.equal(await page.eval("document.querySelector('[aria-label=\"Cuenta regresiva del evento exclusivo\"]').textContent.includes('Fecha por confirmar')"), true);
    await page.eval("document.querySelector('header input[name=search]').focus()");
    await page.send("Input.insertText", { text: "sesion estudio" });
    await page.eval("document.querySelector('header form[role=search]').requestSubmit()");
    await until(page, "location.pathname === '/events' && new URLSearchParams(location.search).get('search') === 'sesion estudio' && document.querySelector('main')?.innerText.includes('Sesión con Desfragmentado')");
    await page.eval("[...document.querySelectorAll('#categorias a')].find(item => item.textContent.trim()==='Música').click()");
    await until(page, "new URLSearchParams(location.search).get('category') === 'conciertos' && document.querySelector('main')?.innerText.includes('Sesión con Desfragmentado')");
    await page.eval("document.querySelector('main a[aria-label=\"Quitar búsqueda\"]').click()");
    await until(page, "!new URLSearchParams(location.search).has('search') && new URLSearchParams(location.search).get('category') === 'conciertos'");
    await page.eval("[...document.querySelectorAll('#categorias a')].find(item => item.textContent.trim()==='Todos').click()");
    await until(page, "!new URLSearchParams(location.search).has('category') && document.querySelector('main')?.innerText.includes('Sesión con Desfragmentado')");
    await page.send("Emulation.clearDeviceMetricsOverride");
    await until(companion, "location.pathname === '/login' && !document.cookie.includes('token=')");
    profileUnavailable = true;
    await page.send("Page.navigate", { url: `http://127.0.0.1:${frontPort}/login` });
    await until(page, "Object.keys(document.querySelector('#login-email')||{}).some(k=>k.startsWith('__reactFiber$'))");
    assert.equal(await page.eval("document.querySelector('#account-title').textContent.trim()"), "Qué gusto verte de nuevo");
    await checkAccountLayout("login");
    for (const [id, value] of [["login-email", inputs[1]], ["login-password", inputs[2]]]) {
      await page.eval(`document.querySelector('#${id}').focus()`);
      await page.send("Input.insertText", { text: value });
    }
    await page.eval("document.querySelector('#login-email').closest('form').querySelector('button[type=submit]').click()");
    await until(page, "location.pathname === '/dashboard' && document.body?.innerText.includes('No tienes boletos')");
    assert.equal(logins, 2);
    await page.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    await page.eval("document.querySelector('button[aria-controls=mobile-navigation]').click()");
    await until(page, "!!document.querySelector('#mobile-navigation a[href=\"/dashboard\"]')");
    assert.equal(await page.eval("!!document.querySelector('#mobile-navigation a[href=\"/register\"],#mobile-navigation a[href=\"/login\"]')"), false);
    await page.send("Emulation.clearDeviceMetricsOverride");
    await page.send("Page.navigate", { url: "http://127.0.0.1:" + frontPort + "/" });
    await until(page, "!!document.querySelector('header a[aria-label=\"Abrir mi cuenta\"][href=\"/dashboard\"]')");
    assert.equal(await page.eval("!!document.querySelector('header a[href=\"/login\"]')"), false);
    await page.send("Page.navigate", { url: "http://127.0.0.1:" + frontPort + "/dashboard" });
    await until(page, "location.pathname === '/dashboard' && document.body.innerText.includes('No tienes boletos')");

    history = ["sold", "checked_in", "cancelled", "refunded", ...Array(9).fill("sold")].map((status, index) => ({
      ticketId: "synthetic-ticket-" + index, code: "LOCAL-" + index, status,
      eventName: "Evento de prueba " + (index + 1), ticketTypeName: "General",
      eventDate: "2027-01-09T01:00:00Z", eventTimezone: "America/Mexico_City", location: "Sala de prueba",
      currency: "MXN", price: 75, accessOnHold: index === 4,
    }));
    readFailure = "offline";
    await page.send("Page.reload");
    await until(page, "document.body?.innerText.includes('No pudimos conectar')");
    const retry = "[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='Intentar de nuevo').click()";
    readFailure = "api";
    await page.eval(retry);
    await until(page, "document.body?.innerText.includes('No pudimos mostrar tus boletos')");
    assert.equal(await page.eval("document.body.innerText.includes('private synthetic failure')"), false);
    readFailure = "";
    await page.eval(retry);
    await until(page, "document.querySelectorAll('main article').length === 12");
    assert.equal(detailReads, 0);
    assert.equal(await page.eval("document.querySelector('main img[alt=\"Código QR del boleto\"]')"), null);
    const button = index => `document.querySelectorAll('main article') [${index}].querySelector('button').click()`;
    const qr = "document.querySelector('img[alt=\"Código QR del boleto\"]')";
    await page.eval(button(0));
    await until(page, `!!${qr}?.complete && ${qr}.naturalWidth === 256`);
    const pixels = await page.eval(`var c=document.createElement('canvas'); c.width=c.height=256; var ctx=c.getContext('2d'); ctx.drawImage(${qr},0,0); Array.from(ctx.getImageData(0,0,256,256).data)`);
    assert.equal(jsQR(Uint8ClampedArray.from(pixels), 256, 256)?.data, "A53 synthetic scanner payload");
    assert.equal(await page.eval("document.querySelector('[aria-label=\"Detalle del boleto\"] time').dateTime"), "2027-01-09T01:00:00.000Z");
    assert.match(await page.eval("document.querySelector('[aria-label=\"Detalle del boleto\"]').innerText"), /General[\s\S]*8 de enero[\s\S]*Sala de prueba[\s\S]*LOCAL-0[\s\S]*Titular de prueba/);
    assert.equal(await page.eval("location.search"), "");
    await page.eval(button(0));
    await until(page, `!${qr}`);
    await page.eval(button(0));
    await until(page, `!!${qr}`);
    assert.equal(detailReads, 2);

    await page.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    await until(page, "window.innerWidth <= 390");
    assert.equal(await page.eval(`${qr}.getBoundingClientRect().right <= innerWidth && document.documentElement.scrollWidth <= innerWidth`), true);
    await page.send("Emulation.clearDeviceMetricsOverride");
    for (const [index, state] of [[1, "Utilizado"], [2, "Cancelado"], [3, "Reembolsado"], [4, "Acceso en revisión"]]) {
      await page.eval(button(index));
      await until(page, "document.querySelector('[aria-label=\"Detalle del boleto\"]')?.innerText.includes('QR de acceso no disponible')");
      assert.equal(await page.eval(`document.querySelector('[aria-label="Detalle del boleto"]').innerText.includes(${JSON.stringify(state)}) && !${qr}`), true);
    }
    unavailable = history[0].ticketId;
    await page.eval(button(0));
    await until(page, "document.body?.innerText.includes('Este boleto no está disponible en tu cuenta.')");
    assert.equal(await page.eval(`!${qr}`), true);
    const next = "[...document.querySelectorAll('nav button')].find(x=>x.textContent.trim()==='Siguiente').click()";
    await page.eval(next);
    await until(page, "document.querySelectorAll('main article').length===1 && document.querySelector('main article').innerText.includes('LOCAL-12')");
    await page.eval("var filter=document.querySelector('select[aria-label=\"Estado del boleto\"]');filter.value='refunded';filter.dispatchEvent(new Event('change',{bubbles:true}))");
    await until(page, "document.querySelectorAll('main article').length===1 && document.querySelector('main article').innerText.includes('LOCAL-3')");
    await page.send("Page.reload");
    await until(page, "document.querySelectorAll('main article').length===12");
    const codes = await page.eval("[...document.querySelectorAll('main article')].map(x=>x.innerText.match(/LOCAL-\\d+/)?.[0])");
    assert.equal(new Set(codes).size, 12);
    expired = true;
    await page.send("Page.reload");
    await until(page, "location.pathname === '/login' && document.body?.innerText.includes('Tu sesión venció') && !document.cookie.includes('token=')");
    assert.equal(await page.eval("document.body.innerText.includes('private synthetic session detail')"), false);
  } finally {
    if (browser) await Promise.race([browser.send("Browser.close").catch(() => {}), sleep(500)]);
    companion?.close(); page?.close(); browser?.close(); edge?.kill(); front.kill();
    api.closeAllConnections(); api.close();
    await rm(profile, { recursive: true, force: true, maxRetries: 15, retryDelay: 300 });
  }
});
