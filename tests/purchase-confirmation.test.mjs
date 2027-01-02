import assert from "node:assert/strict";
import { test } from "node:test";
import { confirmationReference, isCompletedPurchase, rememberCompletedPurchase } from "../src/lib/purchase-confirmation.ts";

test("success screen waits for both settled payment and completed fulfillment", () => {
  assert.equal(isCompletedPurchase("pending", "pending"), false);
  assert.equal(isCompletedPurchase("pending", "paid"), false);
  assert.equal(isCompletedPurchase("completed", "pending"), false);
  assert.equal(isCompletedPurchase("cancelled", "failed"), false);
  assert.equal(isCompletedPurchase("completed", "paid"), true);
});

test("a completed guest purchase retains its private reference for a same-tab reload", () => {
  const values = new Map([
    ["osmi_order_id", "order-1"],
    ["osmi_payment_intent_id", "intent-1"],
    ["osmi_checkout_proof", "private-proof-1"],
  ]);
  const store = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  };
  const initial = confirmationReference(store, "order-1", "intent-1");
  assert.deepEqual(initial, { orderId: "order-1", paymentIntentId: "intent-1", checkoutProof: "private-proof-1" });
  rememberCompletedPurchase(store, initial);
  values.delete("osmi_order_id");
  values.delete("osmi_payment_intent_id");
  values.delete("osmi_checkout_proof");
  assert.deepEqual(confirmationReference(store, null, null), initial);
  assert.equal(confirmationReference(store, "someone-else-order", "intent-1"), null);
  assert.equal(values.size, 3);
});

test("a fresh tab cannot recover another tab's private checkout from URL identifiers", () => {
  const firstTab = new Map([
    ["osmi_order_id", "order-1"],
    ["osmi_payment_intent_id", "intent-1"],
    ["osmi_checkout_proof", "private-proof-1"],
  ]);
  const store = (values) => ({ getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) });
  assert.deepEqual(confirmationReference(store(firstTab), "order-1", "intent-1"), {
    orderId: "order-1", paymentIntentId: "intent-1", checkoutProof: "private-proof-1",
  });
  assert.equal(confirmationReference(store(new Map()), "order-1", "intent-1"), null);
  assert.equal(confirmationReference(store(firstTab), "order-2", "intent-1"), null);
});

test("only a signed-in buyer can attempt a historical proofless confirmation", () => {
  const emptyStore = { getItem: () => null, setItem: () => {} };
  assert.equal(confirmationReference(emptyStore, "old-order", "old-intent"), null);
  assert.deepEqual(confirmationReference(emptyStore, "old-order", "old-intent", true), {
    orderId: "old-order", paymentIntentId: "old-intent", checkoutProof: "",
  });
  assert.equal(confirmationReference(emptyStore, "old-order", null, true), null);
  // This helper grants no access. Server verifies the token, DB ownership and
  // payment/order pair; the integrated test covers those denials.
});

test("a session mismatch never attaches a local checkout proof to a confirmation", () => {
  const data = new Map([
    ["osmi_order_id", "order-1"],
    ["osmi_payment_intent_id", "intent-1"],
    ["osmi_checkout_proof", "private-local-proof"],
  ]);
  const store = { getItem: key => data.get(key) ?? null };
  assert.equal(confirmationReference(store, null, null, false, false), null);
  const authenticated = confirmationReference(store, null, null, true, false);
  assert.equal(authenticated.checkoutProof, "");
});
