export function friendlyRequestError(error, t) {
  if (error?.code === 'CANCELLATION_WINDOW_EXPIRED') return t('cancellationWindowExpired');
  if (error?.code === 'CANCELLATION_NOT_ALLOWED_PROGRESS') return t('cancellationProgressed');
  if (error?.code === 'REQUEST_NOT_FOUND' || error?.code === 'P0002') return t('requestNotFound');
  if (error?.status === 404 || error?.status === 401 || error?.status === 403) return t('requestUnavailable');
  if (error?.status === 429) return t('busyBody');
  if (error?.status >= 500 || error?.name === 'TimeoutError' || error?.name === 'AbortError') return t('serverUnavailable');
  if (error?.status) return t('unexpectedResponse');
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return t('offlineBody');
  return t('serverUnavailable');
}
