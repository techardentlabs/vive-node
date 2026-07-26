/**
 * Runs the package the way a customer does: as an installed ES module.
 *
 * This exists because 1.0.0 shipped a require() inside an ESM build. It typechecked, packed,
 * and published cleanly — and then threw ERR_AMBIGUOUS_MODULE_SYNTAX the first time anyone
 * verified a webhook. Nothing short of importing the built artifact would have caught it.
 *
 *   npm run build && node smoke.mjs
 */
import { createHmac } from "node:crypto";
import {
  Vive,
  ViveError,
  ViveRateLimitError,
  parseWebhook,
  verifyWebhookSignature,
} from "./dist/index.js";

let failures = 0;
function check(label, ok) {
  console.log(`${ok ? "ok  " : "FAIL"} ${label}`);
  if (!ok) failures++;
}

try {
  new Vive({ apiKey: "" });
  check("a missing API key is rejected at construction", false);
} catch {
  check("a missing API key is rejected at construction", true);
}

const secret = "whsec_test_secret";
const body = '{"event":"message.received","data":{"body":"Hi Vive!"}}';
const sig = "sha256=" + createHmac("sha256", secret).update(body).digest("hex");

check("a valid signature is accepted", verifyWebhookSignature(body, sig, secret) === true);
check("a forged signature is rejected", verifyWebhookSignature(body, "sha256=deadbeef", secret) === false);
check("another secret's signature is rejected", verifyWebhookSignature(body, sig, "whsec_other") === false);
check("a missing header is rejected", verifyWebhookSignature(body, undefined, secret) === false);
check("a Buffer body verifies like a string", verifyWebhookSignature(Buffer.from(body), sig, secret) === true);

check("parseWebhook decodes a verified event", parseWebhook(body, sig, secret).event === "message.received");
try {
  parseWebhook(body, "sha256=bad", secret);
  check("parseWebhook throws on a bad signature", false);
} catch (e) {
  check("parseWebhook throws on a bad signature", e instanceof ViveError);
}

check("the error hierarchy is intact", new ViveRateLimitError(429, "x") instanceof ViveError);

process.exit(failures === 0 ? 0 : 1);
