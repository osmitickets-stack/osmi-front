import assert from "node:assert/strict";
import { test } from "node:test";
import { PendingOrderConflict, clearCompletedCheckoutAttempt, prepareCheckout, reviewAbandonedCheckout } from "../src/lib/checkout-flow.ts";

const input = {
  email: " guest@example.test ", name: "Guest Buyer",
  tickets: [{ ticketTypeId: "ticket-type-1", quantity: 2 }],
};

function fixture(shared = new Map(), lock = { tail: Promise.resolve() }) {
  const data = new Map();
  const store = {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
    removeItem: (key) => data.delete(key),
  };
	const sharedStore = {
		getItem: (key) => shared.get(key) ?? null,
		setItem: (key, value) => shared.set(key, value),
		removeItem: (key) => shared.delete(key),
	};
	const coordinator = { run(fn) {
		const result = lock.tail.then(() => fn(sharedStore));
		lock.tail = result.catch(() => {});
		return result;
	} };
  const calls = [];
  const api = { async post(path, body, token) {
    calls.push({ path, body, token });
    if (path === "/v1/orders") return { public_id: "order-1", checkout_proof: body.checkout_proof };
    if (path === "/v1/payments/intent") return { client_secret: "secret-1" };
    throw new Error(`unexpected request: ${path}`);
  } };
  return { data, store, shared, lock, coordinator, calls, api };
}

test("accepted document version is sent once and cannot change across retries", async () => {
  const f = fixture();
  const accepted = { ...input, acceptedPolicyVersion: "release-1" };
  const first = await prepareCheckout(f.api, f.store, accepted, f.coordinator);
  assert.equal(f.calls[0].body.checkout_policy_version, "release-1");
  assert.equal(f.calls[0].body.checkout_terms_accepted, true);
  assert.deepEqual(await prepareCheckout(f.api, f.store, accepted, f.coordinator), first);
  await assert.rejects(() => prepareCheckout(f.api, f.store, {
    ...input, acceptedPolicyVersion: "release-2",
  }, f.coordinator), PendingOrderConflict);
  await assert.rejects(() => prepareCheckout(f.api, f.store, input, f.coordinator), PendingOrderConflict);
  assert.deepEqual(f.calls.map(call => call.path), ["/v1/orders", "/v1/payments/intent"]);
});

test("guest checkout creates only an order and one payment intent, without a customer lookup", async () => {
  const f = fixture();
  const result = await prepareCheckout(f.api, f.store, input, f.coordinator);
  assert.deepEqual(result, { orderId: "order-1", clientSecret: "secret-1" });
  assert.deepEqual(f.calls.map(call => call.path), ["/v1/orders", "/v1/payments/intent"]);
  assert.equal(f.calls[0].body.customer_id, undefined);
  assert.equal(f.calls[0].token, undefined);
  assert.equal(f.calls[1].body.checkout_proof, f.calls[0].body.checkout_proof);
  assert.equal(f.calls[0].body.checkout_attempt_id, f.store.getItem("osmi_checkout_attempt_id"));
  assert.equal(f.calls[0].body.checkout_recovery_key.length, 43);
  assert.notEqual(f.calls[0].body.checkout_recovery_key, f.calls[0].body.checkout_proof);
});

test("refresh and back reuse the same order and intent", async () => {
  const f = fixture();
  await prepareCheckout(f.api, f.store, input, f.coordinator);
  const result = await prepareCheckout(f.api, f.store, input, f.coordinator);
  assert.equal(result.orderId, "order-1");
  assert.equal(f.calls.length, 2);
});

test("private checkout revalidates a cached intent without creating another order", async () => {
  const f = fixture();
  const pilotInput = { ...input, requireFreshIntent: true };
  const first = await prepareCheckout(f.api, f.store, pilotInput, f.coordinator);
  const second = await prepareCheckout(f.api, f.store, pilotInput, f.coordinator);
  assert.deepEqual(first, second);
  assert.deepEqual(f.calls.map(call => call.path), ["/v1/orders", "/v1/payments/intent", "/v1/payments/intent"]);
  assert.deepEqual(f.calls[1].body, f.calls[2].body);
});

test("two checkout clicks in one tab serialize to one order and one intent", async () => {
  const f = fixture();
  const [first, second] = await Promise.all([
    prepareCheckout(f.api, f.store, input, f.coordinator),
    prepareCheckout(f.api, f.store, input, f.coordinator),
  ]);
  assert.deepEqual(first, second);
  assert.deepEqual(f.calls.map(call => call.path), ["/v1/orders", "/v1/payments/intent"]);
});

test("failed intent request retries against the existing order", async () => {
  const f = fixture();
  let failOnce = true;
  const originalPost = f.api.post.bind(f.api);
  f.api.post = async (path, body, token) => {
    if (path === "/v1/payments/intent" && failOnce) {
      failOnce = false;
      throw new Error("temporary network failure");
    }
    return originalPost(path, body, token);
  };
  await assert.rejects(prepareCheckout(f.api, f.store, input, f.coordinator));
  assert.equal(f.store.getItem("osmi_order_id"), "order-1");
  assert.equal(f.store.getItem("osmi_checkout_proof"), f.calls[0].body.checkout_proof);
  await prepareCheckout(f.api, f.store, input, f.coordinator);
  assert.deepEqual(f.calls.map(call => call.path), ["/v1/orders", "/v1/payments/intent"]);
});

test("a pending order cannot silently be reused for another buyer or cart", async () => {
  const f = fixture();
  await prepareCheckout(f.api, f.store, input, f.coordinator);
  await assert.rejects(prepareCheckout(f.api, f.store, { ...input, email: "other@example.test" }, f.coordinator), PendingOrderConflict);
  await assert.rejects(prepareCheckout(f.api, f.store, { ...input, tickets: [{ ticketTypeId: "other", quantity: 1 }] }, f.coordinator), PendingOrderConflict);
  assert.equal(f.calls.length, 2);
});

test("signed-in checkout forwards the session; guest checkout never invents one", async () => {
  const f = fixture();
  await prepareCheckout(f.api, f.store, { ...input, token: "local-test-token" }, f.coordinator);
  assert.deepEqual(f.calls.map(call => call.token), ["local-test-token", "local-test-token"]);
});

test("an old pending order without a checkout proof cannot request a payment intent", async () => {
  const f = fixture();
  f.store.setItem("osmi_order_id", "legacy-order");
  f.store.setItem("osmi_order_email", "guest@example.test");
  f.store.setItem("osmi_order_name", "Guest Buyer");
  f.store.setItem("osmi_order_cart", JSON.stringify([{ ticketTypeId: "ticket-type-1", quantity: 2 }]));
  await assert.rejects(prepareCheckout(f.api, f.store, input, f.coordinator), PendingOrderConflict);
  assert.equal(f.calls.length, 0);
});

test("a second tab opened after preparation reuses its copied private checkout reference", async () => {
  const first = fixture();
  await prepareCheckout(first.api, first.store, input, first.coordinator);
  // Browsers clone sessionStorage into a newly opened tab; the copies then
  // diverge. The cloned tab must resume rather than create another order.
  const cloned = fixture(first.shared, first.lock);
  for (const [key, value] of first.data) cloned.store.setItem(key, value);
  const result = await prepareCheckout(cloned.api, cloned.store, input, cloned.coordinator);
  assert.deepEqual(result, { orderId: "order-1", clientSecret: "secret-1" });
  assert.equal(cloned.calls.length, 0);
});

test("independent tabs serialize one attempt without sharing its private proof", async () => {
  let orders = 0;
  const api = { async post(path, body) {
    if (path === "/v1/orders") {
      orders++;
      return { public_id: `order-${orders}`, checkout_proof: body.checkout_proof };
    }
    if (path === "/v1/payments/intent") return { client_secret: `secret-${orders}` };
    throw new Error(`unexpected request: ${path}`);
  } };
  const shared = new Map();
  const lock = { tail: Promise.resolve() };
  const a = fixture(shared, lock);
  const b = fixture(shared, lock);
  const [first, second] = await Promise.allSettled([
    prepareCheckout(api, a.store, input, a.coordinator),
    prepareCheckout(api, b.store, input, b.coordinator),
  ]);
  assert.equal(orders, 1);
  assert.equal(first.status, "fulfilled");
  assert.equal(second.status, "rejected");
  assert.ok(second.reason instanceof PendingOrderConflict);
  assert.equal(b.store.getItem("osmi_checkout_proof"), null);
  assert.equal(JSON.parse(shared.get("osmi_checkout_attempt")).id, a.store.getItem("osmi_checkout_attempt_id"));
  assert.equal(shared.get("osmi_checkout_proof"), undefined);
});

test("lost-tab recovery stays blocked until Server attests safe terminal state", async () => {
  const shared = new Map(), lock = { tail: Promise.resolve() };
  const first = fixture(shared, lock), later = fixture(shared, lock);
  await prepareCheckout(first.api, first.store, input, first.coordinator);
  let safe = false;
  let checked;
  const api = { async post(path, body) {
    if (path === "/v1/checkout-attempts/release-check") {
      checked = body;
      return { safe_to_start_new: safe };
    }
    return later.api.post(path, body);
  } };
  assert.equal(await reviewAbandonedCheckout(api, later.store, later.coordinator), "blocked");
  assert.equal(shared.has("osmi_checkout_attempt"), true);
  assert.equal(checked.checkout_attempt_id, first.store.getItem("osmi_checkout_attempt_id"));
  assert.equal(checked.checkout_recovery_key, JSON.parse(shared.get("osmi_checkout_attempt")).recoveryKey);
  safe = true;
  assert.equal(await reviewAbandonedCheckout(api, later.store, later.coordinator), "ready");
  assert.equal(shared.has("osmi_checkout_attempt"), false);
  const next = await prepareCheckout(later.api, later.store, input, later.coordinator);
  assert.equal(next.orderId, "order-1");
  assert.notEqual(later.store.getItem("osmi_checkout_attempt_id"), checked.checkout_attempt_id);
});

test("lost order response retries the same attempt and proof", async () => {
  const f = fixture();
  const original = f.api.post.bind(f.api);
  let firstRequest;
  let attempts = 0;
  f.api.post = async (path, body, token) => {
    if (path === "/v1/orders") {
      attempts++;
      if (!firstRequest) {
        firstRequest = body;
        throw new Error("synthetic lost response after server commit");
      }
      assert.equal(body.checkout_attempt_id, firstRequest.checkout_attempt_id);
      assert.equal(body.checkout_proof, firstRequest.checkout_proof);
    }
    return original(path, body, token);
  };
  await assert.rejects(prepareCheckout(f.api, f.store, input, f.coordinator));
  const resumed = await prepareCheckout(f.api, f.store, input, f.coordinator);
  assert.equal(resumed.orderId, "order-1");
  assert.equal(attempts, 2);
});

test("a completed purchase releases its shared attempt so identical cart may be purchased deliberately", async () => {
  const f = fixture();
  await prepareCheckout(f.api, f.store, input, f.coordinator);
  const firstId = f.store.getItem("osmi_checkout_attempt_id");
  await clearCompletedCheckoutAttempt(f.store, f.coordinator);
  for (const key of ["osmi_order_id", "osmi_client_secret", "osmi_checkout_proof", "osmi_order_email", "osmi_order_name", "osmi_order_cart"]) f.store.removeItem(key);
  await prepareCheckout(f.api, f.store, input, f.coordinator);
  assert.notEqual(f.store.getItem("osmi_checkout_attempt_id"), firstId);
  assert.equal(f.calls.filter((call) => call.path === "/v1/orders").length, 2);
});

test("cross-tab marker contains no contact, cart, order or payment data", async () => {
  const f = fixture();
  await prepareCheckout(f.api, f.store, { ...input, acceptedPolicyVersion: "release-1" }, f.coordinator);
  const marker = JSON.parse(f.shared.get("osmi_checkout_attempt"));
  assert.deepEqual(Object.keys(marker).sort(), ["id", "recoveryKey"]);
  assert.equal(marker.id, f.calls[0].body.checkout_attempt_id);
  assert.notEqual(marker.recoveryKey, f.calls[0].body.checkout_proof);
});

test("a different session cannot reuse an existing checkout in the same tab", async () => {
  const f = fixture();
  await prepareCheckout(f.api, f.store, { ...input, token: "first-test-session" }, f.coordinator);
  await assert.rejects(prepareCheckout(f.api, f.store, { ...input, token: "other-test-session" }, f.coordinator), PendingOrderConflict);
  await assert.rejects(prepareCheckout(f.api, f.store, input, f.coordinator), PendingOrderConflict);
  assert.deepEqual(f.calls.map(call => call.path), ["/v1/orders", "/v1/payments/intent"]);
});
