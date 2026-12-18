export function validateActivitySnapshot(payload) {
  const errors = [];
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return { valid: false, errors: ["Snapshot must be a JSON object."] };
  }
  if (payload.schema_version !== 1) errors.push("Unsupported schema_version.");
  if (!isIsoDateTime(payload.generated_at)) errors.push("generated_at must be a valid ISO timestamp.");
  if (typeof payload.owner !== "string" || !/^[A-Za-z0-9-]+$/.test(payload.owner)) errors.push("owner must be a valid GitHub owner.");
  if (!payload.window || typeof payload.window !== "object") {
    errors.push("window is required.");
  } else {
    if (!isIsoDateTime(payload.window.since)) errors.push("window.since must be a valid ISO timestamp.");
    if (!isIsoDateTime(payload.window.until)) errors.push("window.until must be a valid ISO timestamp.");
    if (isIsoDateTime(payload.window.since) && isIsoDateTime(payload.window.until) && Date.parse(payload.window.since) > Date.parse(payload.window.until)) {
      errors.push("window.since must not be after window.until.");
    }
    if (typeof payload.window.timezone !== "string" || !payload.window.timezone.trim()) errors.push("window.timezone is required.");
  }
  if (!Array.isArray(payload.events)) {
    errors.push("events must be an array.");
  } else {
    const ids = new Set();
    payload.events.forEach((event, index) => {
      const prefix = "events[" + index + "]";
      if (!event || typeof event !== "object" || Array.isArray(event)) {
        errors.push(prefix + " must be an object.");
        return;
      }
      if (typeof event.id !== "string" || !event.id.trim()) errors.push(prefix + ".id is required.");
      else if (ids.has(event.id)) errors.push(prefix + ".id is duplicated.");
      else ids.add(event.id);
      if (!["commit", "pull_request", "issue", "release"].includes(event.type)) errors.push(prefix + ".type is unsupported.");
      if (typeof event.repository !== "string" || !/^[^/]+\/[^/]+$/.test(event.repository)) errors.push(prefix + ".repository must be owner/repository.");
      if (typeof event.title !== "string") errors.push(prefix + ".title must be a string.");
      if (!isIsoDateTime(event.occurred_at)) errors.push(prefix + ".occurred_at must be a valid ISO timestamp.");
      if (event.url != null && (typeof event.url !== "string" || !/^https:\/\//.test(event.url))) errors.push(prefix + ".url must be an HTTPS URL or null.");
    });
    if (payload.total_events !== payload.events.length) errors.push("total_events must equal events.length.");
  }
  return { valid: errors.length === 0, errors };
}

function isIsoDateTime(value) {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}T/.test(value) && Number.isFinite(Date.parse(value));
}
