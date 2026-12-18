/**
 * Normalize the resident-list response envelope shared by owner and human-user
 * sessions. Refuse malformed success responses instead of rendering them as an
 * empty House.
 */
export function parseResidentListPage(result) {
  if (!result || typeof result !== "object" || result.success !== true) {
    throw new Error(result?.error || "House returned an unsuccessful resident-list response.");
  }
  const payload = result.data;
  const residents = Array.isArray(payload?.data)
    ? payload.data
    : Array.isArray(payload) ? payload : null;
  if (!residents) {
    throw new Error("House returned an unexpected resident-list response.");
  }
  const totalPagesValue = Number(payload?.pagination?.total_pages);
  const totalPages = Number.isSafeInteger(totalPagesValue) && totalPagesValue >= 1
    ? totalPagesValue : null;
  return { residents, totalPages };
}

export function describeResidentConnectionError(status, detail = "") {
  if (status === 401) {
    return "House authentication is missing or expired. Sign in again to load residents.";
  }
  if (status === 403 && /origin/i.test(detail)) {
    return "The standalone client rejected this browser origin before the request reached House Core. Add this page's exact public URL to Client Settings → Additional allowed browser origins.";
  }
  if (status === 403) {
    return "The signed-in House account is not allowed to view the resident list.";
  }
  if (status === 502 || status === 503 || status === 0) {
    return "The standalone client cannot reach House Core. Check the House Core API origin in Client Settings and confirm the House server is running.";
  }
  if (typeof detail === "string" && detail.trim()) return detail.trim();
  return `The House resident request failed (HTTP ${status}).`;
}

export function getResidentEmptyState(role, connectionError = null) {
  if (connectionError) return connectionError;
  if (role === "user") {
    return "Connected to House as a human-user account, but no residents are shared with this account. Grant resident access in House admin, or switch accounts and sign in with the owner key.";
  }
  if (role === "owner") {
    return "Connected to House as owner, but House returned no residents. Create residents in the House admin panel.";
  }
  return "No authenticated House session is available yet. Sign in with a House owner key or human-user key.";
}
