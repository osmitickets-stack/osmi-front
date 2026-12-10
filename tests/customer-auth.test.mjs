import assert from "node:assert/strict";
import { test } from "node:test";
import { AccountCreatedLoginError, registerCustomerAndLogin } from "../src/lib/customer-auth.ts";

const input = { name: "Comprador de prueba", email: "buyer@example.test", password: "local-only-password" };

test("a new customer receives a session after registration", async () => {
  const calls = [];
  const client = { async post(endpoint, body) {
    calls.push({ endpoint, body });
    return endpoint === "/v1/users" ? { role: "customer" } : { token: "local-test-token", user: { role: "customer" } };
  } };
  assert.equal(await registerCustomerAndLogin(client, input), "local-test-token");
  assert.deepEqual(calls.map(call => call.endpoint), ["/v1/users", "/v1/auth/login"]);
  assert.equal(calls[0].body.role, "customer");
});

test("an existing account is never registered or logged in again automatically", async () => {
  const calls = [];
  const client = { async post(endpoint) { calls.push(endpoint); throw new Error("email already registered"); } };
  await assert.rejects(registerCustomerAndLogin(client, input), /email already registered/);
  assert.deepEqual(calls, ["/v1/users"]);
});

test("a created account with failed automatic login is reported separately", async () => {
  const client = { async post(endpoint) {
    if (endpoint === "/v1/users") return { role: "customer" };
    throw new Error("authentication failed");
  } };
  await assert.rejects(registerCustomerAndLogin(client, input), AccountCreatedLoginError);
});

test("public registration refuses an unexpected role", async () => {
  const calls = [];
  const client = { async post(endpoint) { calls.push(endpoint); return { role: "staff" }; } };
  await assert.rejects(registerCustomerAndLogin(client, input), AccountCreatedLoginError);
  assert.deepEqual(calls, ["/v1/users"]);
});
