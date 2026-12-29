import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { api, ApiError, readPublic } from "../src/lib/api.ts";

const originalFetch = globalThis.fetch;
const originalConsoleError = console.error;

afterEach(() => {
  globalThis.fetch = originalFetch;
  console.error = originalConsoleError;
});

test("a registration rejection does not expose the API body or log it", async () => {
  const logged = [];
  console.error = (...args) => logged.push(args);
  globalThis.fetch = async () => new Response(JSON.stringify({
    message: "email already registered",
    private_data: "DO_NOT_EXPOSE",
  }), { status: 400, headers: { "content-type": "application/json" } });

  await assert.rejects(api.post("/v1/users", { email: "example@example.com" }), (error) => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.status, 400);
    assert.doesNotMatch(error.message, /email already registered|DO_NOT_EXPOSE|API Error|\{"code"/);
    return true;
  });
  assert.deepEqual(logged, []);
});

test("a server failure returns a safe message and preserves the status", async () => {
  globalThis.fetch = async () => new Response("internal trace DO_NOT_EXPOSE", { status: 500 });
  await assert.rejects(api.get("/v1/tickets"), (error) => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.status, 500);
    assert.doesNotMatch(error.message, /internal trace|DO_NOT_EXPOSE/);
    return true;
  });
});

test("public reads keep maintenance, permission and upstream errors separate", async () => {
  for (const [status, body, issue] of [
    [404, { message: "DO_NOT_EXPOSE" }, "not-found"],
    [401, null, "sign-in"],
    [403, null, "forbidden"],
    [503, { code: "OSMI_MAINTENANCE", message: "DO_NOT_EXPOSE" }, "maintenance"],
    [503, { code: 14, message: "DO_NOT_EXPOSE" }, "unavailable"],
    [504, null, "unavailable"],
    [500, { code: "OSMI_MAINTENANCE", message: "DO_NOT_EXPOSE" }, "server"],
  ]) {
    globalThis.fetch = async () => new Response(JSON.stringify(body), { status });
    assert.deepEqual(await readPublic("/v1/events", (data) => data), { ok: false, issue });
  }
});

test("public reads distinguish connection failure, invalid response and a successful empty result", async () => {
  globalThis.fetch = async () => { throw new TypeError("DO_NOT_EXPOSE"); };
  assert.deepEqual(await readPublic("/v1/events", (data) => data), { ok: false, issue: "connection" });

  globalThis.fetch = async () => new Response("unexpected response");
  assert.deepEqual(await readPublic("/v1/events", (data) => data), { ok: false, issue: "server" });

  globalThis.fetch = async (_, options) => {
    assert.equal(options.cache, "no-store");
    assert.equal(options.headers.Authorization, undefined);
    return Response.json([]);
  };
  assert.deepEqual(await readPublic("/v1/events", (data) => data), { ok: true, data: [] });
});

test("a canceled API request retains its abort signal and error type", async () => {
  const controller = new AbortController();
  controller.abort();
  const canceled = new DOMException("synthetic cancellation", "AbortError");
  globalThis.fetch = async (_, options) => {
    assert.equal(options.signal, controller.signal);
    throw canceled;
  };
  await assert.rejects(api.get("/v1/events", undefined, { signal: controller.signal }), (error) => error === canceled);
});
