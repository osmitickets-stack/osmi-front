import assert from "node:assert/strict";
import test from "node:test";

import { checkoutPolicyPaths } from "../src/lib/checkout-policy.ts";
import { GET, HEAD } from "../src/app/docs/[document]/route.ts";

test("the two public legal links fail closed with an accessible temporary message", async () => {
  for (const document of ["terminos.pdf", "privacidad.pdf"]) {
    const request = new Request(`http://localhost/docs/${document}`);
    const ctx = { params: Promise.resolve({ document }) };
    const response = await GET(request, ctx);
    assert.equal(response.status, 503);
    assert.equal(response.headers.get("Cache-Control"), "no-store");
    assert.equal(response.headers.get("X-Robots-Tag"), "noindex, nofollow");
    assert.match(await response.text(), /Este documento estará disponible pronto/);
    const head = await HEAD(request, ctx);
    assert.equal(head.status, 503);
    assert.equal(await head.text(), "");
  }
  assert.equal((await GET(new Request("http://localhost/docs/other"), {
    params: Promise.resolve({ document: "other" }),
  })).status, 404);
});

test("versioned links stay on OSMI and require a safe document identifier", () => {
  assert.equal(checkoutPolicyPaths(undefined), null);
  assert.equal(checkoutPolicyPaths("../draft"), null);
  assert.deepEqual(checkoutPolicyPaths("release-1"), {
    version: "release-1",
    terms: "/docs/release-1/terminos.pdf",
    privacy: "/docs/release-1/privacidad.pdf",
  });
});
