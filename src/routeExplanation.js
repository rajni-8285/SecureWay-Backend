import { isNearRoute, distanceMeters } from "./routeGeo.js";

function num(v, def = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : def;
}

export function geoJsonToLeafletPath(coordinates) {
  if (!coordinates?.length) return [];
  const out = [];
  const max = 350;
  const step = Math.max(1, Math.ceil(coordinates.length / max));
  for (let i = 0; i < coordinates.length; i += step) {
    const c = coordinates[i];
    const lon = Array.isArray(c) ? c[0] : c?.lng ?? c?.lon;
    const lat = Array.isArray(c) ? c[1] : c?.lat;
    if (lon == null || lat == null) continue;
    out.push([lat, lon]);
  }
  if (out.length === 0 && coordinates.length) {
    const c = coordinates[0];
    const lon = Array.isArray(c) ? c[0] : c?.lng;
    const lat = Array.isArray(c) ? c[1] : c?.lat;
    if (lon != null && lat != null) out.push([lat, lon]);
  }
  return out;
}

export function collectAlongRoute(routeCoords, locations, thresholdM = 520) {
  const list = [];
  for (const loc of locations) {
    if (loc.lat == null || loc.lng == null) continue;
    if (!isNearRoute(routeCoords, loc.lat, loc.lng, thresholdM)) continue;
    list.push(loc);
  }
  return list;
}

function avg(arr) {
  if (!arr.length) return null;
  return arr.reduce((a, b) => a + b, 0) / arr.length;
}

export function findNearestZones(lat, lng, locations, limit = 6) {
  return [...locations]
    .map((loc) => ({
      ...loc,
      dist: distanceMeters(lat, lng, loc.lat, loc.lng),
    }))
    .sort((a, b) => a.dist - b.dist)
    .slice(0, limit);
}

/**
 * Human-readable bullets for the chosen path (secure vs fast messaging).
 */
export function buildRouteExplanation(
  routeCoords,
  locations,
  { midLat, midLng, hasLocations = false }
) {
  const nearby = collectAlongRoute(routeCoords, locations);
  const lines = [];
  const messageType =
    nearby.length > 0
      ? "data_on_path"
      : hasLocations
      ? "no_cells_on_path"
      : "no_location_data";

  if (nearby.length > 0) {
    const lights = nearby.map((l) => num(l.lighting_score, 50));
    const crimes = nearby.map((l) => num(l.crime_score, 50));
    const shops = nearby.map((l) => num(l.shop_density_score, 50));
    const cctvs = nearby.map((l) => num(l.cctv_coverage_score, 50));
    const crowds = nearby.map((l) => num(l.crowd_score, 50));
    const fr = nearby.map((l) => num(l.final_risk, 50));

    const al = avg(lights);
    const ac = avg(crimes);
    const as = avg(shops);
    const ak = avg(cctvs);
    const af = avg(fr);

    lines.push(
      `Lighting (avg along path): ${Math.round(al)}/100 — ${
        al >= 68 ? "mostly well-lit stretches" : al >= 45 ? "mixed lighting" : "some poorly lit segments"
      }.`
    );
    lines.push(
      `Crime index (avg): ${Math.round(ac)}/100 — ${
        ac <= 35 ? "lower reported concern" : ac <= 55 ? "moderate" : "higher concern in mapped cells"
      }.`
    );
    lines.push(
      `Shop presence & activity proxy (avg): ${Math.round(as)}/100 — ${
        as >= 50 ? "more commercial footfall nearby" : "quieter stretches"
      }.`
    );
    lines.push(
      `CCTV coverage score (avg): ${Math.round(ak)}/100. Crowd balance (avg): ${Math.round(avg(crowds))}/100 (moderate is often safer).`
    );
    lines.push(
      `Composite risk along sampled cells (avg): ~${Math.round(af)}. Areas: ${nearby
        .map((n) => n.area || n.id)
        .filter(Boolean)
        .slice(0, 5)
        .join("; ") || "mapped cells"}.`
    );
  } else if (hasLocations) {
    lines.push(
      "We don’t have Firebase safety cells directly on this exact polyline (sparse coverage is normal)."
    );
    const nearest = findNearestZones(midLat, midLng, locations, 5);
    if (nearest.length > 0) {
      lines.push("Nearest known zones to your trip midpoint:");
      for (const n of nearest) {
        const name = n.area || n.id || "Zone";
        lines.push(
          `• ${name} (~${Math.round(n.dist)} m): risk ${Math.round(
            num(n.final_risk, 0)
          )}, lighting ${Math.round(num(n.lighting_score, 0))}, crime ${Math.round(
            num(n.crime_score, 0)
          )}.`
        );
      }
    } else {
      lines.push(
        "No nearby mapped zones were found along or near this route, even though Firestore contains location data."
      );
    }
  } else {
    lines.push(
      "No location documents in database — add cells in Firestore `locations`."
    );
  }

  return { lines, messageType, areasOnPath: nearby.map((n) => n.area).filter(Boolean) };
}
