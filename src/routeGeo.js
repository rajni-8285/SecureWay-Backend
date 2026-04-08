export function distanceMeters(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/** Distance from point to route polyline (subsampled). */
export function isNearRoute(routeCoords, lat, lng, thresholdM = 450) {
  if (!routeCoords?.length) return false;
  const step = Math.max(1, Math.floor(routeCoords.length / 500));
  for (let i = 0; i < routeCoords.length; i += step) {
    const c = routeCoords[i];
    const lon = Array.isArray(c) ? c[0] : c?.lng ?? c?.lon;
    const clat = Array.isArray(c) ? c[1] : c?.lat;
    if (lon == null || clat == null) continue;
    if (distanceMeters(lat, lng, clat, lon) < thresholdM) return true;
  }
  return false;
}
