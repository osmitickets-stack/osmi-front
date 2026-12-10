import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { api, ApiError } from "../src/lib/api.ts";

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
