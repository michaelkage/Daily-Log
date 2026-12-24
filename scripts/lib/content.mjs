export function decodeGitHubContent(data) {
  if (!data || typeof data.content !== "string") {
    throw new TypeError("GitHub file response does not contain readable content.");
  }
  if (data.encoding !== "base64" && data.encoding !== "utf-8") {
    throw new TypeError("Unsupported GitHub file content encoding: " + String(data.encoding));
  }
  return Buffer.from(data.content, data.encoding).toString("utf8");
}
