import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const sleep = ms => new Promise(done => setTimeout(done, ms));
const edgePath = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";

async function freePort() {
  const server = createServer();
  await new Promise(done => server.listen(0, "127.0.0.1", done));
  const port = server.address().port;
  await new Promise(done => server.close(done));
  return port;
}

async function cdp(target) {
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((done, fail) => {
    socket.addEventListener("open", done, { once: true });
    socket.addEventListener("error", fail, { once: true });
  });
  let counter = 0;
  const send = (method, params = {}) => new Promise((done, fail) => {
    const id = ++counter;
    const listener = ({ data }) => {
      const reply = JSON.parse(data);
      if (reply.id !== id) return;
      socket.removeEventListener("message", listener);
      if (reply.error || reply.result?.exceptionDetails) fail(new Error("Edge command failed: " + method));
      else done(reply.result);
    };
    socket.addEventListener("message", listener);
    socket.send(JSON.stringify({ id, method, params }));
  });
  return {
    send,
    async eval(expression) {
      return (await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })).result.value;
    },
    close() { socket.close(); },
  };
}

async function until(check, description) {
  for (let i=0;i<200;i++) {
    if (await check()) return;
    await sleep(100);
  }
  throw new Error("A5.4 browser condition failed: " + description);
}

test("invited purchase recovery in Edge through the real isolated Gateway", { timeout: 140_000 }, async t => {
  const upstream = process.env.OSMI_A54_LIVE_API;
  if (!upstream) return t.skip("Run from the A5.4 isolated Gateway integration");
  assert.match(upstream, /^http:\/\/127\.0\.0\.1:\d+$/);
  const email = process.env.OSMI_A54_BROWSER_ADDRESS;
  const outbox = process.env.OSMI_A54_BROWSER_OUTBOX;
  assert.ok(/^a54-browser-[a-f0-9-]+@example\.invalid$/.test(email) && /^http:\/\/127\.0\.0\.1:\d+$/.test(outbox));

  const frontPort = await freePort(), debugPort = await freePort();
  const frontURL = "http://127.0.0.1:" + frontPort;
  const pageURL = frontURL + "/recuperar-boletos";
  const debug = "http://127.0.0.1:" + debugPort;
  const profile = await mkdtemp(join(tmpdir(), "osmi-a54-edge-"));
  const front = spawn(process.execPath, ["node_modules/next/dist/bin/next","dev","-H","127.0.0.1","-p",String(frontPort)], {
    cwd: process.cwd(), windowsHide: true, stdio: "ignore",
    env: { ...process.env, NEXT_TELEMETRY_DISABLED: "1", NEXT_PUBLIC_API_URL: upstream,
      NEXT_PUBLIC_OSMI_GUEST_PURCHASE_RECOVERY_ENABLED: "true", NEXT_PUBLIC_OSMI_TICKET_REFUNDS_ENABLED: "false" },
  });
  let edge, browser;
  const tabs = [];
  try {
    await until(async () => {
      try { return (await fetch(pageURL)).ok; } catch { return false; }
    }, "Next listening on loopback");
    const rejectedOrigin = await fetch(frontURL + "/api/guest-recovery/start", {
      method: "POST", headers: { Origin: "http://127.0.0.1:1", "Content-Type": "application/json" },
      body: JSON.stringify({ email }),
    });
    assert.equal(rejectedOrigin.status,403);
    const oversized = await fetch(frontURL + "/api/guest-recovery/start", {
      method: "POST", headers: { Origin: frontURL, "Content-Type": "application/json" },
      body: JSON.stringify({ email: "x".repeat(4096) }),
    });
    assert.equal(oversized.status,413);
    const neutral = await fetch(frontURL + "/api/guest-recovery/start", {
      method: "POST", headers: { Origin: frontURL, "Content-Type": "application/json" },
      body: JSON.stringify({ email: "" }),
    });
    assert.equal(neutral.status,200,"same-origin relay with neutral empty input");
    edge = spawn(edgePath, ["--headless=new","--no-first-run","--no-default-browser-check",
      "--remote-debugging-address=127.0.0.1","--remote-debugging-port="+debugPort,
      "--user-data-dir="+profile,"about:blank"], { windowsHide:true, stdio:"ignore" });
    await until(async () => {
      try { return (await fetch(debug + "/json/version")).ok; } catch { return false; }
    }, "Edge debugger on loopback");
    browser = await cdp(await (await fetch(debug + "/json/version")).json());
    async function openTab() {
      const target = await fetch(debug+"/json/new?about:blank",{method:"PUT"});
      const tab = await cdp(await target.json());
      tabs.push(tab);
      await tab.send("Page.enable");
      await tab.send("Page.navigate",{url:pageURL});
      return tab;
    }
    const first = await openTab();
    const start = "document.querySelector('form[aria-label=\"Solicitar código de recuperación\"]')";
    const verify = "document.querySelector('form[aria-label=\"Verificar código de recuperación\"]')";
    const recovered = "document.querySelector('section[aria-label=\"Boletos de invitado recuperados\"]')";
    await until(() => first.eval("!!"+start),"empty browser starts without a folio");
    assert.equal(await first.eval(start+".querySelectorAll('input:not([type=hidden])').length"),1);
    assert.equal(await first.eval("!!"+recovered),false);
    await first.eval(start+".querySelector('input[type=email]').focus()");
    await first.send("Input.insertText",{text:email});
    await until(() => first.eval(start+".querySelector('input').checkValidity()"),"valid synthetic email in focused form");
    await first.eval(start+".requestSubmit()");
    try {
      await until(() => first.eval("!!"+verify),"neutral request enters code step");
    } catch (error) {
      const notice = await first.eval("[...document.querySelectorAll('main [role=status]')].map(x=>x.innerText).filter(x=>!!x).join(' | ')");
      throw new Error(error.message+" ("+notice+")");
    }
    assert.equal(await first.eval("!!"+recovered),false);
    let code;
    await until(async () => {
      const sent = await fetch(outbox+"/browser-code");
      if (!sent.ok) return false;
      code = await sent.text();
      return /^[A-Za-z0-9_-]{43}$/.test(code);
    },"Worker delivered the code for the browser request to the synthetic mailbox");
    await first.eval(verify+".querySelector('input[autocomplete=one-time-code]').focus()");
    await first.send("Input.insertText",{text:code});
    await until(() => first.eval(verify+".querySelector('input').value.length === 43"),"synthetic code in focused form");
    await first.eval(verify+".requestSubmit()");

    const history = "document.body?.innerText.includes('Evento invitado A54')";
    await until(() => first.eval(history),"verified original purchase visible");
    const { cookies } = await first.send("Network.getCookies",{urls:[frontURL+"/api/guest-recovery/tickets"]});
    const sessionCookie = cookies.find(value => value.name==="osmi-guest-purchases");
    assert.ok(sessionCookie?.httpOnly && sessionCookie.sameSite==="Strict" && sessionCookie.path==="/api/guest-recovery");
    assert.equal(await first.eval("sessionStorage.length"),0);
    assert.equal(await first.eval("localStorage.length"),0);
    const open = recovered+".querySelector('article button').click()";
    const image = "document.querySelector('img[alt=\"Código QR del boleto\"]')";
    await first.eval(open);
    await until(() => first.eval("!!"+image+"?.complete && "+image+".naturalWidth===256"),"authorized QR from PostgreSQL");
    assert.equal(await first.eval("location.search + location.hash"),"");
    await first.send("Page.reload");
    await until(() => first.eval(history),"refresh keeps the temporary cookie");

    const second = await openTab();
    await until(() => second.eval(history),"second tab uses the same temporary session");
    await second.eval(open);
    await until(() => second.eval("!!"+image+"?.complete && "+image+".naturalWidth===256"),"second tab opens the same ticket");
    await second.eval("[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='Cerrar acceso temporal').click()");
    await until(() => second.eval("!!"+start+" && !"+recovered),"revoked session clears private data");
    await first.send("Page.bringToFront");
    await until(() => first.eval("document.visibilityState === 'visible'"),"older tab is active again");
    await until(() => first.eval("!!"+start+" && !"+recovered),"older tab clears the ended session on return");
    await first.send("Page.reload");
    await until(() => first.eval("!!"+start+" && !"+recovered),"older tab cannot read after logout");
  } finally {
    if (browser) await Promise.race([browser.send("Browser.close").catch(()=>{}),sleep(600)]);
    tabs.forEach(tab=>tab.close());
    browser?.close();
    edge?.kill();
    front.kill();
    await rm(profile,{recursive:true,force:true,maxRetries:15,retryDelay:300});
  }
});
