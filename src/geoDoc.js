/**
 * Read lat/lng from Firestore-like documents (lat/lng, latitude/longitude, GeoPoint, nested location/geo).
 */
export function docLatLng(d) {
  if (d == null) return null;

  const toNumber = (value) => {
    if (typeof value === "number") return value;
    if (typeof value === "string") {
      const parsed = Number(value.trim());
      return Number.isFinite(parsed) ? parsed : null;
    }
    return null;
  };

  const latOf = (o) =>
    toNumber(o?.lat) ?? toNumber(o?.latitude);
  const lngOf = (o) =>
    toNumber(o?.lng) ?? toNumber(o?.longitude);

  const tryCoords = (coords) => {
    if (!Array.isArray(coords) || coords.length < 2) return null;
    const a = toNumber(coords[0]);
    const b = toNumber(coords[1]);
    if (a == null || b == null) return null;
    // If values look like [lat, lng]
    if (Math.abs(a) <= 90 && Math.abs(b) <= 180) return { lat: a, lng: b };
    // Otherwise treat as [lng, lat]
    if (Math.abs(b) <= 90 && Math.abs(a) <= 180) return { lat: b, lng: a };
    return null;
  };

  if (Array.isArray(d)) {
    return tryCoords(d);
  }

  let lat = latOf(d);
  let lng = lngOf(d);
  if (lat != null && lng != null) return { lat, lng };

  const nest =
    d.location ?? d.geo ?? d.coordinates ?? d.position ?? d.map_location;
  if (nest) {
    if (Array.isArray(nest)) {
      const result = tryCoords(nest);
      if (result) return result;
    }
    if (typeof nest === "object") {
      lat = latOf(nest);
      lng = lngOf(nest);
      if (lat != null && lng != null) return { lat, lng };
    }
  }

  return null;
}

/**
 * Locations whose center lies in a padded bounding box around the route segment.
 */
export function filterLocationsForMap(
  locations,
  fromLat,
  fromLng,
  toLat,
  toLng,
  padDeg = 0.07
) {
  const minLat = Math.min(fromLat, toLat) - padDeg;
  const maxLat = Math.max(fromLat, toLat) + padDeg;
  const minLng = Math.min(fromLng, toLng) - padDeg;
  const maxLng = Math.max(fromLng, toLng) + padDeg;
  return locations.filter(
    (l) =>
      l.lat >= minLat &&
      l.lat <= maxLat &&
      l.lng >= minLng &&
      l.lng <= maxLng
  );
}
