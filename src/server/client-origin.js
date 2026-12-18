/**
 * Validate a browser Origin at the standalone-client boundary.
 *
 * Explicit allowlist entries represent the browser-visible origin, which may
 * use a public reverse-proxy port (normally 443) different from the client's
 * internal listening port. Unlisted same-origin requests must still match the
 * actual listener port and scheme.
 */
export function isAllowedClientOrigin(origin, {
  port,
  allowedOrigins = new Set(),
  tlsEnabled = false,
  requestHost = null,
} = {}) {
  if (!origin) return true;
  try {
    const parsed = new URL(origin);
    if (parsed.origin !== origin) return false;

    // An exact explicit allowlist entry is authoritative even when TLS is
    // terminated by a reverse proxy on a different public port.
    if (allowedOrigins.has(parsed.origin)) return true;

    const originPort = Number(parsed.port || (parsed.protocol === "https:" ? 443 : 80));
    if (originPort !== port) return false;
    const expectedProtocol = tlsEnabled ? "https:" : "http:";
    if (parsed.protocol !== expectedProtocol) return false;

    if (typeof requestHost === "string" &&
        parsed.host.toLowerCase() === requestHost.toLowerCase()) return true;
    const localHost = ["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname);
    return localHost;
  } catch {
    return false;
  }
}
