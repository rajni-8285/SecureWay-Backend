import { distanceMeters, isNearRoute } from "./routeGeo.js";
import { fetchOsrmJson } from "./osrmFetch.js";
import { docLatLng } from "./geoDoc.js";
import {
  buildRouteExplanation,
  collectAlongRoute,
  geoJsonToLeafletPath,
} from "./routeExplanation.js";

function num(v, def = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : def;
}

/**
 * Per-location composite risk (higher = worse).
 */
export function locationCompositeRisk(loc) {
  const fr = num(loc.final_risk, 50);
  const crime = num(loc.crime_score, fr);
  const light = num(loc.lighting_score, 50);
  const crowd = num(loc.crowd_score, 50);
  const shop = num(loc.shop_density_score, 50);
  const cctv = num(loc.cctv_coverage_score, 50);

  const darkPenalty = 100 - light;
  const lowShopPenalty = 100 - shop;
  const lowCctvPenalty = 100 - cctv;
  const crowdPenalty = Math.abs(crowd - 50) * 1.15;

  const raw =
    fr * 0.3 +
    crime * 0.22 +
    darkPenalty * 0.18 +
    lowShopPenalty * 0.1 +
    lowCctvPenalty * 0.1 +
    crowdPenalty * 0.1;

  return Math.min(100, Math.round(raw));
}

function routeSafetyCost(routeCoords, locations) {
  const nearby = [];
  for (const loc of locations) {
    const lat = loc.lat;
    const lng = loc.lng;
    if (lat == null || lng == null) continue;
    if (!isNearRoute(routeCoords, lat, lng)) continue;
    const composite = locationCompositeRisk(loc);
    nearby.push({ composite, final_risk: num(loc.final_risk, composite) });
  }
  if (nearby.length === 0) {
    return { score: 0, zones: 0, maxRisk: 0, maxComposite: 0 };
  }
  const composites = nearby.map((n) => n.composite);
  const finals = nearby.map((n) => n.final_risk);
  const maxC = Math.max(...composites);
  const avgC = composites.reduce((a, b) => a + b, 0) / composites.length;
  const score = Math.round(avgC * 0.42 + maxC * 0.58);
  return {
    score,
    zones: nearby.length,
    maxRisk: Math.max(...finals),
    maxComposite: maxC,
  };
}

function normalizeOsrmRoute(route) {
  const coords = route.geometry?.coordinates || [];
  const durationSec = route.duration ?? 0;
  const distanceM = route.distance ?? 0;
  return {
    durationSec,
    durationMin: Math.round(durationSec / 60),
    distanceM,
    distanceKm: Math.round((distanceM / 1000) * 10) / 10,
    coordinates: coords,
  };
}

async function fetchOsrmCoordsString(coordsStr) {
  try {
    const data = await fetchOsrmJson(
      `${coordsStr}?overview=full&geometries=geojson`
    );
    if (!data.routes?.[0]) return null;
    return normalizeOsrmRoute(data.routes[0]);
  } catch {
    return null;
  }
}

export async function fetchOsrmAlternatives(lat1, lon1, lat2, lon2) {
  const data = await fetchOsrmJson(
    `${lon1},${lat1};${lon2},${lat2}?alternatives=true&overview=full&geometries=geojson`
  );
  if (!data.routes?.length) {
    throw new Error(data.message || "No route found");
  }
  return data.routes.map(normalizeOsrmRoute);
}

function isSameRouteGeometry(a, b) {
  if (!a || !b) return true;
  if (Math.abs(a.durationSec - b.durationSec) > 2) return false;
  if (Math.abs(a.distanceM - b.distanceM) > 80) return false;
  const ca = a.coordinates;
  const cb = b.coordinates;
  if (!ca?.length || !cb?.length) return true;
  const a0 = ca[0];
  const b0 = cb[0];
  const alon = Array.isArray(a0) ? a0[0] : a0?.lng;
  const alat = Array.isArray(a0) ? a0[1] : a0?.lat;
  const blon = Array.isArray(b0) ? b0[0] : b0?.lng;
  const blat = Array.isArray(b0) ? b0[1] : b0?.lat;
  if (alon == null || blon == null) return true;
  return (
    distanceMeters(alat, alon, blat, blon) < 120 &&
    Math.abs(a.coordinates.length - b.coordinates.length) < 15
  );
}

function findWorstLocationNearRoute(locations, routeCoords, minComposite = 35) {
  let worst = null;
  let worstC = -1;
  for (const loc of locations) {
    if (loc.lat == null || loc.lng == null) continue;
    if (!isNearRoute(routeCoords, loc.lat, loc.lng, 550)) continue;
    const c = locationCompositeRisk(loc);
    if (c > worstC) {
      worstC = c;
      worst = loc;
    }
  }
  if (!worst || worstC < minComposite) return null;
  return worst;
}

async function fetchDetourCandidates(
  lat1,
  lon1,
  lat2,
  lon2,
  baseRoute,
  locations
) {
  const worst = findWorstLocationNearRoute(locations, baseRoute.coordinates);
  if (!worst) return [];

  const offsets = [
    [0.004, 0],
    [-0.004, 0],
    [0, 0.004],
    [0, -0.004],
    [0.003, 0.003],
    [-0.003, 0.003],
    [0.003, -0.003],
  ];

  const out = [];
  const maxDur = Math.max(
    baseRoute.durationSec * 2.85,
    baseRoute.durationSec + 900
  );
  const minDist = baseRoute.distanceM * 0.92;

  for (const [dLat, dLng] of offsets) {
    const viaLat = worst.lat + dLat;
    const viaLng = worst.lng + dLng;
    const coordStr = `${lon1},${lat1};${viaLng},${viaLat};${lon2},${lat2}`;
    const r = await fetchOsrmCoordsString(coordStr);
    if (
      r &&
      r.durationSec <= maxDur &&
      r.distanceM >= minDist &&
      r.distanceM <= baseRoute.distanceM * 2.2
    ) {
      out.push(r);
    }
  }

  const seen = new Set();
  const unique = [];
  for (const r of out) {
    const key = `${Math.round(r.durationSec)}-${Math.round(r.distanceM)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(r);
  }
  return unique.slice(0, 4);
}

/** Fastest time vs lowest composite risk; prefer a different geometry for "Secure" when OSRM offers multiple routes. */
function pickFastAndSafeRoutes(scored) {
  if (!scored.length) return { fast: null, safe: null };
  const byTime = [...scored].sort((a, b) => a.durationSec - b.durationSec);
  const byRisk = [...scored].sort((a, b) => {
    if (a.risk.score !== b.risk.score) return a.risk.score - b.risk.score;
    return a.durationSec - b.durationSec;
  });
  const fast = byTime[0];
  const safeDistinct = byRisk.find((r) => !isSameRouteGeometry(r, fast));
  const safe = safeDistinct ?? byRisk[0];
  return { fast, safe };
}

function formatRouteOption(r, locations, midLat, midLng) {
  const explanation = buildRouteExplanation(r.coordinates, locations, {
    midLat,
    midLng,
    hasLocations: locations.length > 0,
  });
  return {
    label: r.label,
    durationMin: r.durationMin,
    distanceKm: r.distanceKm,
    riskScore: r.risk.score,
    riskZones: r.risk.zones,
    maxRisk: r.risk.maxRisk ?? 0,
    maxComposite: r.risk.maxComposite ?? 0,
    path: geoJsonToLeafletPath(r.coordinates),
    mapZones: collectAlongRoute(r.coordinates, locations, 520),
    explanation,
  };
}

export async function compareFastAndSafe(
  osrmRoutes,
  locations,
  { fromLat, fromLng, toLat, toLng }
) {
  let candidates = [...osrmRoutes];

  const scoreAll = (routes) =>
    routes.map((r) => ({
      ...r,
      risk: routeSafetyCost(r.coordinates, locations),
    }));

  let scored = scoreAll(candidates);
  const fastestBase = [...scored].sort(
    (a, b) => a.durationSec - b.durationSec
  )[0];
  const safestBase = [...scored].sort((a, b) => {
    if (a.risk.score !== b.risk.score) return a.risk.score - b.risk.score;
    return a.durationSec - b.durationSec;
  })[0];

  const needDetour =
    scored.length < 2 ||
    isSameRouteGeometry(fastestBase, safestBase) ||
    fastestBase === safestBase;

  if (needDetour && locations.length > 0) {
    const extras = await fetchDetourCandidates(
      fromLat,
      fromLng,
      toLat,
      toLng,
      fastestBase,
      locations
    );
    if (extras.length) {
      const extraScored = scoreAll(extras);
      const merged = [...scored];
      for (const e of extraScored) {
        const dup = merged.some(
          (m) =>
            Math.abs(m.durationSec - e.durationSec) < 3 &&
            Math.abs(m.distanceM - e.distanceM) < 120
        );
        if (!dup) merged.push(e);
      }
      scored = merged;
    }
  }

  const { fast, safe } = pickFastAndSafeRoutes(scored);

  const sameAfter =
    isSameRouteGeometry(fast, safe) &&
    Math.abs(fast.risk.score - safe.risk.score) < 2;

  const midLat = (fromLat + toLat) / 2;
  const midLng = (fromLng + toLng) / 2;

  return {
    fast: formatRouteOption(
      { ...fast, label: "Fast way" },
      locations,
      midLat,
      midLng
    ),
    safe: formatRouteOption(
      { ...safe, label: "Secure way" },
      locations,
      midLat,
      midLng
    ),
    alternativesCount: scored.length,
    routesDiffer: !sameAfter,
    sameRouteNote: sameAfter
      ? "Both options follow the same path here (OSRM returned one geometry or identical alternatives). Zone notes still apply; add more `locations` in Firestore to bias detours."
      : null,
    scoringModel:
      "Composite from Firestore: final_risk, crime_score, lighting, crowd, shop_density, cctv_coverage.",
  };
}

export async function loadRiskLocations(getFirestore) {
  const snap = await getFirestore().collection("locations").get();
  const list = [];
  snap.forEach((doc) => {
    const d = doc.data();
    const ll = docLatLng(d);
    if (!ll) return;
    list.push({
      id: doc.id,
      lat: ll.lat,
      lng: ll.lng,
      area: d.area,
      final_risk: d.final_risk,
      crime_score: d.crime_score,
      lighting_score: d.lighting_score,
      crowd_score: d.crowd_score,
      shop_density_score: d.shop_density_score,
      cctv_coverage_score: d.cctv_coverage_score,
      common_crimes: d.common_crimes,
    });
  });
  return list;
}
