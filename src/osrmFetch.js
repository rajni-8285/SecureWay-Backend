/**
 * Longer timeout + configurable / fallback hosts for flaky networks and DNS issues.
 *
 * Set OSRM_BASE_URLS in .env as comma-separated full base URLs, e.g.:
 *   OSRM_BASE_URLS=https://router.project-osrm.org/route/v1/driving
 *
 * Use your own OSRM mirror if public demos fail (ENOTFOUND / firewall).
 */
const DEFAULT_HOSTS = [
  "https://router.project-osrm.org/route/v1/driving",
  "https://routing.openstreetmap.de/routed-car/route/v1/driving",
];

function getOsrmHosts() {
  const raw = process.env.OSRM_BASE_URLS;
  if (typeof raw === "string" && raw.trim()) {
    const list = raw
      .split(",")
      .map((s) => s.trim().replace(/\/+$/, ""))
      .filter(Boolean);
    if (list.length) return list;
  }
  return DEFAULT_HOSTS;
}

const DEFAULT_TIMEOUT_MS = 35000;

export async function fetchOsrmJson(pathAfterDriving, timeoutMs = DEFAULT_TIMEOUT_MS) {
  const suffix = pathAfterDriving.replace(/^\//, "");
  let lastErr = null;
  const hosts = getOsrmHosts();

  for (const host of hosts) {
    const url = `${host}/${suffix}`;
    try {
      const signal = (() => {
        if (typeof AbortSignal !== "undefined" && AbortSignal.timeout) {
          return AbortSignal.timeout(timeoutMs);
        }
        const c = new AbortController();
        setTimeout(() => c.abort(), timeoutMs);
        return c.signal;
      })();
      const res = await fetch(url, { signal });
      if (!res.ok) {
        lastErr = new Error(`HTTP ${res.status}`);
        continue;
      }
      const data = await res.json();
      if (data.code === "Ok") return data;
      lastErr = new Error(data.message || "No route");
    } catch (e) {
      lastErr = e;
      console.warn("[OSRM]", host, e.message || e);
    }
  }
  const hint =
    " All OSRM endpoints failed. Check internet/DNS/VPN, or set OSRM_BASE_URLS in backend/.env to a reachable OSRM base (see backend/.env.example).";
  throw lastErr instanceof Error
    ? new Error(lastErr.message + hint)
    : new Error("All routing endpoints failed." + hint);
}
