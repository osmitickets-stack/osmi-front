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
