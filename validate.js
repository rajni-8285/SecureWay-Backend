#!/usr/bin/env node

// Quick validation script for SecureWay backend
import "dotenv/config";
import { initFirebaseAdmin, isFirebaseReady } from "./src/firebaseAdmin.js";
import { fetchOsrmJson } from "./src/osrmFetch.js";

console.log("🔍 Validating SecureWay Backend...\n");

try {
  // Test Firebase
  console.log("Testing Firebase...");
  initFirebaseAdmin();
  const firebaseOk = isFirebaseReady();
  console.log(`Firebase: ${firebaseOk ? '✅ Ready' : '❌ Not configured'}`);

  // Test OSRM
  console.log("\nTesting OSRM routing...");
  try {
    await fetchOsrmJson('77.5946,12.9716;77.6094,12.9716?overview=false');
    console.log("OSRM: ✅ Working");
  } catch (e) {
    console.log(`OSRM: ❌ Failed - ${e.message}`);
  }

  // Summary
  console.log("\n📊 Summary:");
  console.log(`- Firebase: ${firebaseOk ? 'OK' : 'Configure FIREBASE_SERVICE_ACCOUNT_JSON'}`);
  console.log("- OSRM: Check network connectivity if routes fail");
  console.log("- Ready for deployment:", firebaseOk ? "✅ YES" : "❌ NO");

} catch (error) {
  console.error("❌ Validation failed:", error.message);
  process.exit(1);
}