import "dotenv/config";
import express from "express";
import cors from "cors";
import {
  initFirebaseAdmin,
  getAuthAdmin,
  getDb,
  isFirebaseReady,
} from "./firebaseAdmin.js";
import {
  fetchOsrmAlternatives,
  compareFastAndSafe,
  loadRiskLocations,
} from "./routeService.js";
import { filterLocationsForMap } from "./geoDoc.js";
import { logger } from "./logger.js";
import { loggingMiddleware, errorHandler, getCorsOptions } from "./middleware.js";

// Default 5001 matches SecureWay Vite proxy (.env.development BACKEND_PORT).
const PORT = Number(process.env.PORT) || 5001;
const NODE_ENV = process.env.NODE_ENV || "development";
const app = express();

// Initialize Firebase
initFirebaseAdmin();
logger.info(`Starting SecureWay Backend in ${NODE_ENV} mode`, { port: PORT });

// ✅ SECURITY: Use proper CORS configuration
const corsOptions = getCorsOptions();
app.use(cors(corsOptions));

// Middleware
app.use(express.json({ limit: '10mb' }));
app.use(loggingMiddleware);

const firestoreReady = isFirebaseReady();
if (firestoreReady) {
  logger.info("Firebase/Firestore is ready");
} else {
  logger.warn("Firebase/Firestore is not configured - some features may not work");
}

// ✅ Health check endpoint
app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    firestore: firestoreReady,
    service: "secureway-backend",
    timestamp: new Date().toISOString(),
    version: "1.0.0",
  });
});

// ✅ Startup validation
app.get("/api/validate", async (_req, res) => {
  const checks = {
    firebase: firestoreReady,
    osrm: false,
    timestamp: new Date().toISOString(),
  };

  // Test OSRM connectivity
  try {
    const { fetchOsrmJson } = await import('./osrmFetch.js');
    await fetchOsrmJson('77.5946,12.9716;77.6094,12.9716?overview=false');
    checks.osrm = true;
  } catch (e) {
    logger.warn("OSRM validation failed", { error: e.message });
  }

  const allOk = checks.firebase && checks.osrm;
  res.status(allOk ? 200 : 503).json({
    ok: allOk,
    ...checks,
  });
});

/** Verify Firebase ID token (for future protected routes). */
app.post("/api/auth/verify", async (req, res) => {
  try {
    const token = req.body?.idToken || req.headers.authorization?.replace(
      /^Bearer\s+/i,
      ""
    );
    if (!token) {
      return res.status(400).json({ error: "Missing idToken" });
    }
    if (!isFirebaseReady()) {
      return res.status(503).json({ error: "Auth service unavailable" });
    }
    const decoded = await getAuthAdmin().verifyIdToken(token);
    logger.info("Token verified successfully", { uid: decoded.uid });
    res.json({
      uid: decoded.uid,
      email: decoded.email || null,
    });
  } catch (err) {
    logger.warn("Token verification failed", { error: err.message });
    res.status(401).json({ error: "Invalid token", detail: err.message });
  }
});

/**
 * Fast vs safe route comparison using OSRM alternatives + Firestore `locations` risk.
 * Query: fromLat, fromLng, toLat, toLng
 */
app.get("/api/routes/compare", async (req, res) => {
  const fromLat = Number(req.query.fromLat);
  const fromLng = Number(req.query.fromLng);
  const toLat = Number(req.query.toLat);
  const toLng = Number(req.query.toLng);

  if (
    [fromLat, fromLng, toLat, toLng].some(
      (n) => !Number.isFinite(n)
    )
  ) {
    logger.warn("Invalid route comparison parameters", {
      fromLat, fromLng, toLat, toLng
    });
    return res.status(400).json({
      error:
        "Query must include fromLat, fromLng, toLat, toLng (numbers)",
    });
  }

  try {
    logger.debug("Route comparison requested", { fromLat, fromLng, toLat, toLng });

    const osrmRoutes = await fetchOsrmAlternatives(
      fromLat,
      fromLng,
      toLat,
      toLng
    );

    let locations = [];
    let mapZones = [];
    if (isFirebaseReady()) {
      try {
        locations = await loadRiskLocations(getDb);
        mapZones = filterLocationsForMap(
          locations,
          fromLat,
          fromLng,
          toLat,
          toLng,
          0.08
        );
        logger.debug("Firestore locations loaded", { count: locations.length });
      } catch (e) {
        logger.warn("[routes/compare] Firestore locations read failed:", { error: e.message });
        // Continue without locations - routes will still work
      }
    }

    const result = await compareFastAndSafe(osrmRoutes, locations, {
      fromLat,
      fromLng,
      toLat,
      toLng,
    });

    logger.info("Route comparison completed successfully", {
      locationsUsed: locations.length,
      routesGenerated: osrmRoutes?.routes?.length || 0,
    });

    res.json({
      ...result,
      firestoreLocationsUsed: locations.length,
      mapZones,
    });
  } catch (err) {
    logger.error("Route comparison failed", { 
      error: err.message,
      stack: err.stack,
      params: { fromLat, fromLng, toLat, toLng }
    });
    
    // Provide more specific error messages
    let statusCode = 502;
    let errorMessage = "Route calculation failed";
    
    if (err.message?.includes("No route found")) {
      statusCode = 400;
      errorMessage = "No route found between these locations";
    } else if (err.message?.includes("All OSRM endpoints failed")) {
      statusCode = 503;
      errorMessage = "Routing service temporarily unavailable. Please try again.";
    } else if (err.message?.includes("Firebase")) {
      statusCode = 503;
      errorMessage = "Database service temporarily unavailable";
    }
    
    res.status(statusCode).json({ 
      error: errorMessage,
      details: NODE_ENV === 'development' ? err.message : undefined
    });
  }
});

/** Legacy settings stub (frontend api.js). */
app.get("/api/settings", (_req, res) => {
  res.json({ notifications: true, shareLocation: true });
});

app.put("/api/settings", (_req, res) => {
  res.json({ ok: true });
});

// ✅ Error handling - must be after all routes
app.use(errorHandler);

// ✅ 404 handler
app.use((req, res) => {
  logger.debug("404 - Route not found", { path: req.path, method: req.method });
  res.status(404).json({ error: "Route not found" });
});

const server = app.listen(PORT, () => {
  logger.info("✅ SecureWay API server started", {
    url: `http://localhost:${PORT}`,
    health: `http://localhost:${PORT}/api/health`,
  });
});

// ✅ Proper error handling for server
server.on("error", (err) => {
  if (err.code === "EADDRINUSE") {
    logger.error("Port already in use", {
      port: PORT,
      help: "Windows: netstat -ano | findstr :" + PORT + " then taskkill /PID <PID> /F",
    });
    process.exit(1);
  }
  logger.error("Server error", { error: err.message });
  throw err;
});

// ✅ Graceful shutdown
process.on("SIGTERM", () => {
  logger.info("SIGTERM received - shutting down gracefully");
  server.close(() => {
    logger.info("Server closed");
    process.exit(0);
  });
});

process.on("SIGINT", () => {
  logger.info("SIGINT received - shutting down gracefully");
  server.close(() => {
    logger.info("Server closed");
    process.exit(0);
  });
});

export { app };
