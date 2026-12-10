import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const BASE = "http://localhost:3000";

async function run() {
  // 1. Static frontend assets
  for (const p of ["/", "/styles.css", "/gta-map.js", "/app.js"]) {
    const res = await fetch(`${BASE}${p}`);
    assert.equal(res.status, 200, `Expected 200 for ${p}`);
  }

  // 2. Health, cases, drives, leaderboard, presets
  const health = await (await fetch(`${BASE}/api/health`)).json();
  assert.equal(health.ok, true);

  const casesData = await (await fetch(`${BASE}/api/cases`)).json();
  assert.ok(casesData.cases.length >= 6, "Expected seeded cases");

  const drivesData = await (await fetch(`${BASE}/api/drives`)).json();
  assert.ok(drivesData.drives.length >= 2, "Expected seeded drives");

  const lbData = await (await fetch(`${BASE}/api/leaderboard`)).json();
  assert.ok(lbData.leaderboard.length >= 4, "Expected seeded leaderboard");

  // 3. Login & case detail + follow
  const loginRes = await fetch(`${BASE}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: "smoke_tester" }),
  });
  assert.equal(loginRes.status, 200);
  const profile = await loginRes.json();
  assert.equal(profile.user.username, "smoke_tester");

  const firstCaseId = casesData.cases[0].id;
  const detailRes = await fetch(`${BASE}/api/cases/${firstCaseId}?username=smoke_tester`);
  assert.equal(detailRes.status, 200);
  const detail = await detailRes.json();
  assert.equal(detail.caseItem.id, firstCaseId);

  const followRes = await fetch(`${BASE}/api/cases/${firstCaseId}/follow`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: "smoke_tester" }),
  });
  assert.equal(followRes.status, 200);
  const followJson = await followRes.json();
  assert.equal(followJson.isFollowing, true);

  // 4. Test Gemini photo analysis endpoint (with graceful handling if Gemini 503 high demand)
  const sampleImg = path.resolve("uploads", "seed-litter.png");
  const blob = new Blob([fs.readFileSync(sampleImg)], { type: "image/png" });
  const fd = new FormData();
  fd.append("photo", blob, "seed-litter.png");
  fd.append("latitude", "33.7678");
  fd.append("longitude", "72.7438");

  const analyzeRes = await fetch(`${BASE}/api/reports/analyze`, { method: "POST", body: fd });
  const analyzeJson = await analyzeRes.json();
  console.log("Analyze endpoint status:", analyzeRes.status, analyzeJson.error || analyzeJson.analysis?.category || analyzeJson);
  assert.ok([200, 422, 503, 504].includes(analyzeRes.status), `Unexpected status ${analyzeRes.status}`);

  console.log("HTTP SMOKE TESTS PASSED!");
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
