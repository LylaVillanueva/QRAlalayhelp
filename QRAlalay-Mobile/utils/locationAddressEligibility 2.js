function canResolveInitialLocationAddress({
  hasCapturedPoint,
  addressLookupConsented,
  initialLocationSubmitted,
  locationShareToken,
}) {
  return hasCapturedPoint === true
    && addressLookupConsented === true
    && initialLocationSubmitted === true
    && typeof locationShareToken === 'string'
    && locationShareToken.length > 0;
}

module.exports = { canResolveInitialLocationAddress };
