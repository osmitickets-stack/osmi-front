import assert from "node:assert/strict";
import { test } from "node:test";
import { AccountCreatedLoginError, startCustomerRegistration, confirmCustomerRegistrationAndLogin } from "../src/lib/customer-auth.ts";

const input = { name: "Comprador de prueba", email: "buyer@example.test", password: "local-only-password" };
const code = "a".repeat(43);

test("registration requires mailbox proof before login", async () => {
  const calls = [];
  const client = { async post(endpoint, body) {
    calls.push({ endpoint, body });
    if (endpoint === "/v1/users") return { status: "verification_required" };
    if (endpoint === "/v1/users/confirm") return { status: "active", role: "customer" };
    return { token: "local-test-token", user: { role: "customer" } };
  } };
  await startCustomerRegistration(client, input);
  assert.deepEqual(calls.map(call => call.endpoint), ["/v1/users"]);
  assert.equal(await confirmCustomerRegistrationAndLogin(client, input, code), "local-test-token");
  assert.deepEqual(calls.map(call => call.endpoint), ["/v1/users", "/v1/users/confirm", "/v1/auth/login"]);
  assert.deepEqual(calls[1].body, { email: input.email, code });
});

test("verified existing mailbox is sent to login without creating another account", async () => {
  const calls = [];
  const client = { async post(endpoint) {
    calls.push(endpoint);
    return endpoint === "/v1/users" ? { status: "verification_required" } : { status: "already_registered" };
  } };
  await startCustomerRegistration(client, input);
  assert.equal(await confirmCustomerRegistrationAndLogin(client, input, code), null);
  assert.deepEqual(calls, ["/v1/users", "/v1/users/confirm"]);
});

test("failed login after verified creation has a separate recovery path", async () => {
  const client = { async post(endpoint) {
    if (endpoint === "/v1/users/confirm") return { status: "active", role: "customer" };
    throw new Error("authentication failed");
  } };
  await assert.rejects(confirmCustomerRegistrationAndLogin(client, input, code), AccountCreatedLoginError);
});

test("registration refuses unexpected API role and never logs in", async () => {
  const calls = [];
  const client = { async post(endpoint) { calls.push(endpoint); return { status: "active", role: "staff" }; } };
  await assert.rejects(confirmCustomerRegistrationAndLogin(client, input, code), AccountCreatedLoginError);
  assert.deepEqual(calls, ["/v1/users/confirm"]);
});
