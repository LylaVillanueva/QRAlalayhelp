const OTP_ENDPOINT = /\/auth\/v1\/(?:otp|verify)(?:[?#]|$)/i;

export function createAuthTimeoutFetch(fetchImpl = fetch, timeoutMs = 18_000) {
  return (input, init = {}) => {
    const url = typeof input === 'string' ? input : input?.url || '';
    if (!OTP_ENDPOINT.test(url)) return fetchImpl(input, init);

    const controller = new AbortController();
    const originalSignal = init.signal || (typeof Request !== 'undefined' && input instanceof Request ? input.signal : null);
    let timedOut = false;
    const abortFromCaller = () => controller.abort();
    if (originalSignal?.aborted) controller.abort();
    else originalSignal?.addEventListener('abort', abortFromCaller, { once: true });
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);

    return Promise.resolve(fetchImpl(input, { ...init, signal: controller.signal }))
      .catch((error) => {
        if (timedOut) {
          const timeout = new Error('Authentication request timed out.');
          timeout.name = 'TimeoutError';
          throw timeout;
        }
        throw error;
      })
      .finally(() => {
        clearTimeout(timer);
        originalSignal?.removeEventListener('abort', abortFromCaller);
      });
  };
}
