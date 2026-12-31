import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { checkoutPolicyPaths } from "../src/lib/checkout-policy.ts";

/**
 * Keep the acceptance dormant when there is no approved version. When a
 * version is configured, fail the build if either public file differs from
 * the archive fingerprints registered for that version.
 * @param {string} root
 * @param {NodeJS.ProcessEnv} env
 */
export function verifyCheckoutDocuments(root, env) {
  const version = env.NEXT_PUBLIC_OSMI_CHECKOUT_POLICY_VERSION;
  if (!version) return;
  const paths = checkoutPolicyPaths(version);
  if (!paths) throw new Error("Invalid checkout document version.");

  const files = [
    { url: paths.terms, expected: env.OSMI_CHECKOUT_TERMS_SHA256, label: "terms" },
    { url: paths.privacy, expected: env.OSMI_CHECKOUT_PRIVACY_NOTICE_SHA256, label: "privacy notice" },
  ];
  for (const { url, expected, label } of files) {
    if (!expected || !/^[a-f0-9]{64}$/.test(expected)) {
      throw new Error(`Missing or invalid archived checksum for checkout ${label}.`);
    }
    let content;
    try {
      content = readFileSync(join(root, "public", url.slice(1)));
    } catch {
      throw new Error(`Checkout ${label} PDF is unavailable for the configured version.`);
    }
    if (content.subarray(0, 5).toString("ascii") !== "%PDF-" ||
        createHash("sha256").update(content).digest("hex") !== expected) {
      throw new Error(`Checkout ${label} PDF does not match the approved archive.`);
    }
  }
}
