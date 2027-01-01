/**
 * Track whether a proxied browser response closed before completing.
 *
 * ServerResponse emits "close" after normal completion as well as when the
 * peer disconnects. Only the former should trigger upstream cancellation.
 */
export function trackProxyDownstreamClose(response, cancelUpstream) {
  if (!response || typeof response.once !== 'function' ||
      typeof response.off !== 'function' || typeof cancelUpstream !== 'function') {
    throw new TypeError('trackProxyDownstreamClose requires a response and cancellation callback');
  }

  let closedBeforeFinish = false;
  const onClose = () => {
    if (response.writableFinished === true) return;
    closedBeforeFinish = true;
    cancelUpstream();
  };

  response.once('close', onClose);
  return {
    wasClosedBeforeFinish: () => closedBeforeFinish,
    cleanup: () => response.off('close', onClose),
  };
}
