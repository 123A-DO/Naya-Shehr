import assert from "node:assert/strict";
import { db } from "../src/db.js";
import { enforceFixType, findDuplicateCase, haversineMeters, reverseGeocode } from "../src/geo.js";
import { awardResolutionPointsForCase, getLeaderboard, getUserTotalPoints } from "../src/gamification.js";
import { seedIfEmpty } from "../src/seed.js";

// 1. Seed fresh demo data
const seedRes = seedIfEmpty({ force: true });
assert.equal(seedRes.seeded, true);
assert.equal(seedRes.casesCreated, 6);

// 2. Verify Haversine & 50m duplicate matching
const dSame = haversineMeters(33.7681, 72.7442, 33.7683, 72.7443); // ~24 m
assert.ok(dSame < 50, `Expected <50m, got ${dSame}`);
const dupHit = findDuplicateCase("litter", 33.7683, 72.7443);
assert.ok(dupHit, "Should detect duplicate litter case within 50m");
assert.ok(dupHit.distanceMeters <= 50);

const dupMiss = findDuplicateCase("litter", 33.775, 72.755); // >500m away
assert.equal(dupMiss, null, "Should NOT merge litter case >50m away");

// 3. Verify hazards ALWAYS route to authority, never community
for (const hazard of ["exposed_wires", "sewage", "damaged_road", "medical_waste", "broken_glass"]) {
  assert.equal(enforceFixType(hazard, "low", "minor spot", "community"), "authority");
}
assert.equal(enforceFixType("litter", "low", "plastic bottles", "community"), "community");
assert.equal(enforceFixType("litter", "high", "huge fire risk", "community"), "authority");

// 4. Verify reverse geocode Wah Cantt / Rawalpindi
const addr = await reverseGeocode(33.7678, 72.7438);
assert.ok(addr.includes("Aslam Market, Wah Cantt"), `Unexpected address: ${addr}`);

// 5. Verify user total == SUM(point_events) & resolution points held until Confirmed
const lb = getLeaderboard(10);
assert.ok(lb.length >= 4);
for (const row of lb) {
  const sum = getUserTotalPoints(row.id);
  assert.equal(row.total_points, sum);
}

// Seeded Resolved case has needs_manual_review=1, resolution_points_awarded=0
const case5Before = db.prepare(`SELECT * FROM cases WHERE status = 'Resolved' LIMIT 1`).get();
assert.ok(case5Before, "Expected a seeded Resolved case");
assert.equal(case5Before.status, "Resolved");
assert.equal(case5Before.resolution_points_awarded, 0);
const rewardsBeforeConfirm = awardResolutionPointsForCase(case5Before.id);
assert.equal(rewardsBeforeConfirm.length, 0, "Resolution points must NOT release before Confirmed");

// Transition to Confirmed and verify points release once
db.prepare(`UPDATE cases SET status = 'Confirmed' WHERE id = ?`).run(case5Before.id);
const rewardsAfterConfirm = awardResolutionPointsForCase(case5Before.id);
assert.ok(rewardsAfterConfirm.length >= 1, "Resolution points should release on Confirmed");
const rewardsRepeat = awardResolutionPointsForCase(case5Before.id);
assert.equal(rewardsRepeat.length, 0, "Resolution points must not double-award");

// Re-seed back to clean initial state
seedIfEmpty({ force: true });

console.log("ALL VERIFICATION CHECKS PASSED!");
