import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmdirSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { verifyCheckoutDocuments } from "../scripts/verify-checkout-documents.mjs";

test("the release branch preserves both existing public PDF links while acceptance is dormant", () => {
  assert.doesNotThrow(() => verifyCheckoutDocuments("/unused", {}));
  for (const name of ["terminos.pdf", "privacidad.pdf"]) {
    const file = new URL(`../public/docs/${name}`, import.meta.url);
    assert.equal(readFileSync(file).subarray(0, 5).toString("ascii"), "%PDF-");
  }
});

test("activation requires both versioned PDFs to match the registered archive checksums", (t) => {
  const root = mkdtempSync(join(tmpdir(), "osmi-document-check-"));
  const publicDir = join(root, "public");
  const docsDir = join(publicDir, "docs");
  const versionDir = join(docsDir, "synthetic-v1");
  mkdirSync(versionDir, { recursive: true });
  const termsPath = join(versionDir, "terminos.pdf");
  const noticePath = join(versionDir, "privacidad.pdf");
  t.after(() => {
    for (const file of [termsPath, noticePath]) {
      try { unlinkSync(file); } catch (error) { if (error.code !== "ENOENT") throw error; }
    }
    for (const directory of [versionDir, docsDir, publicDir, root]) rmdirSync(directory);
  });
  const terms = Buffer.from("%PDF-1.4\nsynthetic test terms");
  const notice = Buffer.from("%PDF-1.4\nsynthetic test notice");
  const checksum = (content) => createHash("sha256").update(content).digest("hex");
  const env = {
    NEXT_PUBLIC_OSMI_CHECKOUT_POLICY_VERSION: "synthetic-v1",
    OSMI_CHECKOUT_TERMS_SHA256: checksum(terms),
    OSMI_CHECKOUT_PRIVACY_NOTICE_SHA256: checksum(notice),
  };
  assert.throws(() => verifyCheckoutDocuments(root, { ...env, NEXT_PUBLIC_OSMI_CHECKOUT_POLICY_VERSION: "../draft" }), /Invalid checkout document version/);
  assert.throws(() => verifyCheckoutDocuments(root, { ...env, OSMI_CHECKOUT_TERMS_SHA256: undefined }), /checksum/);
  assert.throws(() => verifyCheckoutDocuments(root, env), /terms PDF is unavailable/);
  writeFileSync(termsPath, terms);
  assert.throws(() => verifyCheckoutDocuments(root, env), /privacy notice PDF is unavailable/);
  writeFileSync(noticePath, notice);
  assert.doesNotThrow(() => verifyCheckoutDocuments(root, env));
  writeFileSync(noticePath, terms);
  assert.throws(() => verifyCheckoutDocuments(root, env), /does not match/);
});
