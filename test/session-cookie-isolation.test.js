import test from 'node:test';
import assert from 'node:assert/strict';

import {
  namespaceHouseSessionCookiesForClient,
  rewriteClientSessionCookiesForHouse,
} from '../src/server/session-cookies.js';

test('client proxy forwards only its namespaced sessions to House', () => {
  const forwarded = rewriteClientSessionCookiesForHouse(
    'house_owner_session=admin-token; house_client_user_session=client-user-token; theme=dark; house_user_session=admin-user-token',
  );

  assert.equal(
    forwarded,
    'house_user_session=client-user-token; theme=dark',
  );
});

test('client proxy never forwards an admin-only session when no client session exists', () => {
  assert.equal(
    rewriteClientSessionCookiesForHouse('house_owner_session=admin-token; house_user_session=admin-user-token'),
    '',
  );
  assert.equal(rewriteClientSessionCookiesForHouse(undefined), '');
  assert.equal(rewriteClientSessionCookiesForHouse(''), '');
});

test('client proxy namespaces owner and user Set-Cookie headers without changing attributes', () => {
  const headers = namespaceHouseSessionCookiesForClient([
    'house_owner_session=owner-token; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800',
    'house_user_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0',
    'theme=dark; Path=/; SameSite=Lax',
  ]);

  assert.deepEqual(headers, [
    'house_client_owner_session=owner-token; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800',
    'house_client_user_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0',
    'theme=dark; Path=/; SameSite=Lax',
  ]);
});

test('client login cannot clear or revoke the admin WebUI cookie', () => {
  const adminCookie = 'house_owner_session=admin-token';
  const clientCookies = rewriteClientSessionCookiesForHouse(
    `${adminCookie}; house_client_user_session=client-token`,
  );
  const loginResponse = namespaceHouseSessionCookiesForClient([
    'house_owner_session=client-owner-token; HttpOnly; Path=/; Max-Age=28800',
    'house_user_session=; HttpOnly; Path=/; Max-Age=0',
  ]);

  assert.equal(clientCookies, 'house_user_session=client-token');
  assert.equal(loginResponse[0], 'house_client_owner_session=client-owner-token; HttpOnly; Path=/; Max-Age=28800');
  assert.equal(loginResponse[1], 'house_client_user_session=; HttpOnly; Path=/; Max-Age=0');
  assert.equal(adminCookie, 'house_owner_session=admin-token');
});
