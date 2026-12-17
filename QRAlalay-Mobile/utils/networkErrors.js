export function classifyAuthError(error) {
  const message = String(error?.message || error || '');
  const status = Number(error?.status || error?.statusCode || 0);
  const code = String(error?.code || '').toLowerCase();
  const retryAfter = Number(error?.retryAfter || error?.retry_after || 0)
    || Number(message.match(/after\s+(\d+)\s+seconds?/i)?.[1] || 0)
    || Number(message.match(/after\s+(\d+)\s+minutes?/i)?.[1] || 0) * 60;
  if (status === 429 || /rate.?limit|too many requests|for security purposes.*request/i.test(message) || /rate.?limit/.test(code)) {
    return { kind: 'rate_limited', retryAfterSeconds: Math.max(0, Math.min(retryAfter, 3600)) };
  }
  if (status >= 500 || /connectexception|unknownhostexception|sockettimeoutexception|fetch failed|network request failed|failed to fetch|aborterror|timeouterror|timed? out|\.supabase\.co|\b\d{1,3}(?:\.\d{1,3}){3}:\d+\b/i.test(message)) {
    return { kind: 'network' };
  }
  return { kind: 'request_failed' };
}

export function safeAuthErrorMessage(error, t) {
  const classified = classifyAuthError(error);
  if (classified.kind === 'rate_limited') {
    return classified.retryAfterSeconds
      ? t('otpRateLimitWithTime', { seconds: classified.retryAfterSeconds })
      : t('otpRateLimit');
  }
  return classified.kind === 'network' ? t('authNetworkRetry') : t('authRequestRetry');
}
