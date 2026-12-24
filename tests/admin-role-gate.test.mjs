import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { createServer as createNetServer } from "node:net";
import { test } from "node:test";

async function freePort() {
  const probe = createNetServer();
  await new Promise((done) => probe.listen(0, "127.0.0.1", done));
  const port = probe.address().port;
  await new Promise((done) => probe.close(done));
  return port;
}

test("admin navigation checks current backend role and rejects changed sessions", { timeout: 90000 }, async () => {
  const userId = "11111111-1111-4111-8111-111111111111";
  const token = `x.${Buffer.from(JSON.stringify({ user_id: userId, role: "admin" })).toString("base64url")}.x`;
  let backendRole = "admin";
  let backendStatus = "active";
  let backendCode = 200;
  let scannerAllowed = false;
  let organizerAllowed = false;
  let lookups = 0;
  const backend = createServer((req, res) => {
    lookups++;
    if (req.url === "/v1/check-in/events" && req.headers.authorization === `Bearer ${token}`) {
      const allowed = scannerAllowed && backendStatus === "active" && backendCode === 200;
      res.writeHead(backendCode, { "Content-Type": "application/json", "Cache-Control": "no-store" });
      res.end(JSON.stringify({ events: allowed ? [{ publicId: "synthetic-event", name: "Isolated" }] : [] }));
      return;
    }
    if (req.url === "/v1/organizers/me" && req.headers.authorization === `Bearer ${token}`) {
      const allowed = organizerAllowed && backendStatus === "active" && backendCode === 200;
      res.writeHead(backendCode, { "Content-Type": "application/json", "Cache-Control": "no-store" });
      res.end(JSON.stringify({ organizers: allowed ? [{ public_uuid: "synthetic-organizer" }] : [] }));
      return;
    }
    if (req.url !== `/v1/users/${userId}` || req.headers.authorization !== `Bearer ${token}`) {
      res.writeHead(401).end(); return;
    }
    res.writeHead(backendCode, { "Content-Type": "application/json", "Cache-Control": "no-store" });
    res.end(JSON.stringify({ user_id: userId, role: backendRole, status: backendStatus }));
  });
  await new Promise((done) => backend.listen(0, "127.0.0.1", done));
  const frontPort = await freePort();
  const front = spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev", "-H", "127.0.0.1", "-p", String(frontPort)], {
    cwd: process.cwd(), windowsHide: true, stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, NEXT_PUBLIC_API_URL: `http://127.0.0.1:${backend.address().port}`, NEXT_TELEMETRY_DISABLED: "1" },
  });
  let output = "";
  front.stdout.on("data", (part) => { output += part.toString(); });
  front.stderr.on("data", (part) => { output += part.toString(); });
  try {
    let ready = false;
    for (let i = 0; i < 150 && !ready; i++) {
      try { ready = (await fetch(`http://127.0.0.1:${frontPort}/login`)).ok; }
      catch { await new Promise((done) => setTimeout(done, 100)); }
    }
    assert.ok(ready, `isolated Front did not start: ${output.slice(-400)}`);
    const visit = (cookie) => fetch(`http://127.0.0.1:${frontPort}/admin`, {
      headers: cookie ? { Cookie: `token=${cookie}` } : {}, redirect: "manual", cache: "no-store",
    });
    assert.equal((await visit(null)).headers.get("location"), "/login");
    const authorized = await visit(token);
    assert.equal(authorized.status, 200, "current admin should reach panel");
    assert.ok(lookups > 0, "the backend role was not checked");
    backendRole = "customer";
    assert.equal((await visit(token)).headers.get("location"), "/dashboard", "revoked admin role retained access");
    backendRole = "admin";
    backendStatus = "inactive";
    assert.equal((await visit(token)).headers.get("location"), "/dashboard", "inactive admin retained access");
    backendStatus = "active";
    backendCode = 401;
    assert.equal((await visit(token)).headers.get("location"), "/login", "revoked session retained access");
    backendCode = 200;
    const forged = `x.${Buffer.from(JSON.stringify({ user_id: userId, role: "admin" })).toString("base64url")}.forged`;
    assert.equal((await visit(forged)).headers.get("location"), "/login", "altered token retained access");
    const scanner = (cookie) => fetch(`http://127.0.0.1:${frontPort}/dashboard/scanner`, {
      headers: cookie ? { Cookie: `token=${cookie}` } : {}, redirect: "manual", cache: "no-store",
    });
    assert.equal((await scanner(token)).headers.get("location"), "/dashboard", "unassigned actor reached scanner");
    scannerAllowed = true;
    assert.equal((await scanner(token)).status, 200, "assigned actor could not reach scanner");
    backendStatus = "inactive";
    assert.equal((await scanner(token)).headers.get("location"), "/dashboard", "inactive actor retained scanner");
    backendStatus = "active";
    backendCode = 401;
    assert.equal((await scanner(token)).headers.get("location"), "/login", "revoked scanner session retained access");
    assert.equal((await scanner(null)).headers.get("location"), "/login");
    backendCode = 200;
    const organizer = (cookie) => fetch(`http://127.0.0.1:${frontPort}/organizador`, {
      headers: cookie ? { Cookie: `token=${cookie}` } : {}, redirect: "manual", cache: "no-store",
    });
    assert.equal((await organizer(token)).headers.get("location"), "/dashboard", "unapproved organizer reached panel");
    organizerAllowed = true;
    assert.equal((await organizer(token)).status, 200, "approved organizer could not reach panel");
    assert.equal((await organizer(forged)).headers.get("location"), "/login", "altered token reached organizer panel");
    organizerAllowed = false;
    assert.equal((await organizer(token)).headers.get("location"), "/dashboard", "revoked approval retained panel access");
    organizerAllowed = true;
    backendStatus = "inactive";
    assert.equal((await organizer(token)).headers.get("location"), "/dashboard", "inactive organizer retained panel access");
    backendStatus = "active";
    backendCode = 401;
    assert.equal((await organizer(token)).headers.get("location"), "/login", "revoked organizer session retained access");
    assert.equal((await organizer(null)).headers.get("location"), "/login");
  } finally {
    front.kill();
    backend.closeAllConnections(); backend.close();
  }
});
