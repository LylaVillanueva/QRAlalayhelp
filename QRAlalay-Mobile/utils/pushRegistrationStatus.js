const STATUS_KEYS = {
  registered: 'pushStatusRegistered',
  disabled: 'pushStatusDisabled',
  permission_denied: 'pushStatusPermissionDenied',
  permission_unavailable: 'pushStatusPermissionUnavailable',
  no_token: 'pushStatusNoToken',
  rpc_failed: 'pushStatusRegistrationFailed',
  channel_unavailable: 'pushStatusChannelUnavailable',
  unsupported: 'pushStatusUnsupported',
};

export function pushRegistrationStatusKey(status) {
  return STATUS_KEYS[status] || 'pushStatusUnavailable';
}
