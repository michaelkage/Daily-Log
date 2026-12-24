import test from "node:test";
import assert from "node:assert/strict";
import { decodeGitHubContent } from "../lib/content.mjs";

test("decodes base64 GitHub contents and preserves Unicode", () => {
  const source = "# Daily-Log\n\nLagos 🇳🇬 — café\n";
  const data = { encoding: "base64", content: Buffer.from(source, "utf8").toString("base64") };
  assert.equal(decodeGitHubContent(data), source);
});

test("decodes UTF-8 Git blob content", () => {
  assert.equal(decodeGitHubContent({ encoding: "utf-8", content: "hello" }), "hello");
});

test("rejects missing content and unsupported encoding instead of crashing in Buffer", () => {
  assert.throws(() => decodeGitHubContent({ encoding: "none", content: "" }), /Unsupported GitHub file content encoding/);
  assert.throws(() => decodeGitHubContent({ encoding: "base64" }), /does not contain readable content/);
});
