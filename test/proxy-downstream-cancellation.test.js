import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { trackProxyDownstreamClose } from '../src/server/proxy-downstream-close.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const server = await readFile(path.join(root, 'server.js'), 'utf8');

test('an unfinished downstream close cancels upstream and is identified as expected', () => {
  const response = new EventEmitter();
  response.writableFinished = false;
  let cancellations = 0;
  const tracked = trackProxyDownstreamClose(response, () => { cancellations += 1; });

  response.emit('close');

  assert.equal(cancellations, 1);
  assert.equal(tracked.wasClosedBeforeFinish(), true);
});

test('a normally completed downstream response is not treated as a cancellation', () => {
  const response = new EventEmitter();
  response.writableFinished = true;
  let cancellations = 0;
  const tracked = trackProxyDownstreamClose(response, () => { cancellations += 1; });

  response.emit('close');

  assert.equal(cancellations, 0);
  assert.equal(tracked.wasClosedBeforeFinish(), false);
});

test('upstream errors remain unexpected until the downstream closes early', () => {
  const response = new EventEmitter();
  response.writableFinished = false;
  const tracked = trackProxyDownstreamClose(response, () => {});

  assert.equal(tracked.wasClosedBeforeFinish(), false);
  response.emit('close');
  assert.equal(tracked.wasClosedBeforeFinish(), true);
});

test('proxy integration suppresses failure warnings only for tracked downstream cancellations', () => {
  assert.match(server, /trackProxyDownstreamClose\(res,/);
  assert.match(server, /if \(downstream\.wasClosedBeforeFinish\(\)\)/);
  assert.match(server, /upstream API request cancelled after downstream close/);
  assert.match(server, /upstream API request failed/);
  assert.match(server, /code: error\.code \|\| null/);
  assert.match(server, /upstream\.on\('close', downstream\.cleanup\)/);
});
