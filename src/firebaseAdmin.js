import { readFileSync, existsSync } from "fs";
import admin from "firebase-admin";
import { fileURLToPath } from "url";
import { dirname, join } from "path";

const __dirname = dirname(fileURLToPath(import.meta.url));

/** Must match Firebase Console project when not using a service account JSON. */
const FIREBASE_PROJECT_ID =
  process.env.FIREBASE_PROJECT_ID || "safesafar-e6efc";

let app = null;

export function initFirebaseAdmin() {
  if (app) return app;

  const jsonPath =
    process.env.FIREBASE_SERVICE_ACCOUNT_PATH ||
    join(__dirname, "..", "serviceAccount.json");

  try {
    if (existsSync(jsonPath)) {
      const serviceAccount = JSON.parse(readFileSync(jsonPath, "utf8"));
      app = admin.initializeApp({
        credential: admin.credential.cert(serviceAccount),
        projectId: serviceAccount.project_id || FIREBASE_PROJECT_ID,
      });
      return app;
    }
    if (process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
      const parsed = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON);
      app = admin.initializeApp({
        credential: admin.credential.cert(parsed),
        projectId: parsed.project_id || FIREBASE_PROJECT_ID,
      });
      return app;
    }
    app = admin.initializeApp({
      credential: admin.credential.applicationDefault(),
      projectId: FIREBASE_PROJECT_ID,
    });
    return app;
  } catch (e) {
    console.warn(
      "[Firebase Admin] Not configured (add serviceAccount.json or GOOGLE_APPLICATION_CREDENTIALS):",
      e.message || e
    );
    app = null;
    return null;
  }
}

export function getDb() {
  if (!app) initFirebaseAdmin();
  if (!app) throw new Error("Firebase Admin not initialized");
  return admin.firestore();
}

export function getAuthAdmin() {
  if (!app) initFirebaseAdmin();
  if (!app) throw new Error("Firebase Admin not initialized");
  return admin.auth();
}

export function isFirebaseReady() {
  if (!app) initFirebaseAdmin();
  return Boolean(app);
}
