const HOUSE_SESSION_COOKIE_NAMES = Object.freeze({
  house_owner_session: 'house_client_owner_session',
  house_user_session: 'house_client_user_session',
});

const CLIENT_SESSION_COOKIE_NAMES = Object.freeze(
  Object.fromEntries(
    Object.entries(HOUSE_SESSION_COOKIE_NAMES).map(([houseName, clientName]) => [clientName, houseName]),
  ),
);

/**
 * Translate only the standalone client's session cookies for the upstream
 * House API. Cookies belonging to the admin WebUI are deliberately stripped:
 * ports do not partition browser cookies, so both apps may otherwise send
 * each other's credentials when they share a hostname.
 */
export function rewriteClientSessionCookiesForHouse(cookieHeader) {
  if (typeof cookieHeader !== 'string' || !cookieHeader.trim()) return '';

  const forwarded = [];
  for (const rawPair of cookieHeader.split(';')) {
    const pair = rawPair.trim();
    if (!pair) continue;
    const separator = pair.indexOf('=');
    if (separator <= 0) {
      forwarded.push(pair);
      continue;
    }

    const name = pair.slice(0, separator).trim();
    if (Object.hasOwn(HOUSE_SESSION_COOKIE_NAMES, name)) {
      // This is the admin WebUI's canonical credential; never let the client
      // proxy authenticate as, or revoke, the admin browser session.
      continue;
    }

    const houseName = CLIENT_SESSION_COOKIE_NAMES[name];
    forwarded.push(houseName ? `${houseName}${pair.slice(separator)}` : pair);
  }
  return forwarded.join('; ');
}

/**
 * Rename House's session Set-Cookie headers before returning them to the
 * standalone client origin. Attributes (HttpOnly, SameSite, Path, Secure,
 * Max-Age) are preserved exactly as supplied by House.
 */
export function namespaceHouseSessionCookiesForClient(setCookieHeaders, secure = false) {
  const headers = Array.isArray(setCookieHeaders)
    ? setCookieHeaders
    : typeof setCookieHeaders === 'string' ? [setCookieHeaders] : [];

  return headers.map(header => {
    if (typeof header !== 'string') return header;
    const separator = header.indexOf('=');
    if (separator <= 0) return header;
    const name = header.slice(0, separator).trim();
    const clientName = HOUSE_SESSION_COOKIE_NAMES[name];
    let rewritten = clientName ? `${clientName}${header.slice(separator)}` : header;
    if (secure && !/;\\s*secure(?:;|$)/i.test(rewritten)) rewritten += '; Secure';
    return rewritten;
  });
}
