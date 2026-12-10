import { pathToFileURL } from "node:url";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { db } from "./db.js";
import { evaluateAndGrantBadges } from "./gamification.js";

const UPLOAD_DIR = path.resolve("uploads");

// Tiny pure-Node PNG generator so seeded cases have real raster PNG images
// that both the UI and Gemini Vision API can read cleanly.
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let j = 0; j < 8; j++) {
      c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function generateScenePng(filename, palette) {
  const outPath = path.join(UPLOAD_DIR, filename);
  if (fs.existsSync(outPath)) return `/uploads/${filename}`;

  const w = 320;
  const h = 200;
  const raw = Buffer.alloc(h * (1 + w * 4));
  const [skyR, skyG, skyB] = palette.sky;
  const [roadR, roadG, roadB] = palette.road;
  const [accR, accG, accB] = palette.accent;

  for (let y = 0; y < h; y++) {
    const rowStart = y * (1 + w * 4);
    raw[rowStart] = 0; // filter none
    for (let x = 0; x < w; x++) {
      const p = rowStart + 1 + x * 4;
      let r = skyR, g = skyG, b = skyB;

      // Upper building silhouette
      if (y > 40 && y < 120 && (x % 64 < 54)) {
        r = 72; g = 84; b = 102;
        if ((y > 55 && y < 70) || (y > 85 && y < 100)) {
          if (x % 16 > 4 && x % 16 < 12) {
            r = 225; g = 210; b = 150;
          }
        }
      }
      // Sidewalk & road
      if (y >= 120 && y < 136) {
        r = 165; g = 168; b = 172;
      } else if (y >= 136) {
        r = roadR; g = roadG; b = roadB;
      }
      // Issue focal patch in center foreground
      const dx = x - 160;
      const dy = y - 164;
      if (dx * dx + dy * dy < 32 * 32) {
        r = accR; g = accG; b = accB;
      }

      raw[p] = r;
      raw[p + 1] = g;
      raw[p + 2] = b;
      raw[p + 3] = 255;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idat = zlib.deflateSync(raw);
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const png = Buffer.concat([
    sig,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", idat),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
  fs.writeFileSync(outPath, png);
  return `/uploads/${filename}`;
}

export function seedIfEmpty({ force = false } = {}) {
  const existing = db.prepare(`SELECT COUNT(*) AS c FROM cases`).get().c;
  if (existing > 0 && !force) return { seeded: false, reason: "already_populated" };

  if (force) {
    db.exec(`
      DELETE FROM drive_volunteers;
      DELETE FROM drives;
      DELETE FROM badges;
      DELETE FROM point_events;
      DELETE FROM confirmations;
      DELETE FROM follows;
      DELETE FROM reports;
      DELETE FROM cases;
      DELETE FROM users;
    `);
  }

  const insertUser = db.prepare(`INSERT OR IGNORE INTO users (username) VALUES (?)`);
  const usernames = ["hamza_wah", "ayesha_civic", "bilal_pindi", "zainab_safai"];
  for (const u of usernames) insertUser.run(u);

  const uMap = {};
  for (const u of usernames) {
    uMap[u] = db.prepare(`SELECT id FROM users WHERE username = ?`).get(u).id;
  }

  const photos = {
    litter: generateScenePng("seed-litter.png", {
      sky: [110, 175, 225],
      road: [55, 60, 68],
      accent: [215, 165, 55],
    }),
    wires: generateScenePng("seed-wires.png", {
      sky: [95, 145, 200],
      road: [48, 52, 60],
      accent: [235, 70, 55],
    }),
    sewage: generateScenePng("seed-sewage.png", {
      sky: [130, 165, 185],
      road: [58, 63, 66],
      accent: [90, 120, 72],
    }),
    road: generateScenePng("seed-road.png", {
      sky: [120, 180, 230],
      road: [50, 54, 62],
      accent: [140, 95, 65],
    }),
    graffiti: generateScenePng("seed-graffiti.png", {
      sky: [115, 175, 220],
      road: [60, 65, 74],
      accent: [190, 80, 180],
    }),
    garbage: generateScenePng("seed-garbage.png", {
      sky: [115, 165, 210],
      road: [52, 58, 64],
      accent: [185, 130, 60],
    }),
    afterClean: generateScenePng("seed-after-clean.png", {
      sky: [115, 190, 235],
      road: [62, 68, 76],
      accent: [56, 178, 115],
    }),
  };

  const insertCase = db.prepare(`
    INSERT INTO cases (
      category, severity, fix_type, status, latitude, longitude, address,
      authority_name, authority_email, description, complaint_en, complaint_ur,
      safety_note, suggested_supplies, photo_url, after_photo_url,
      report_count, confirm_count, ai_confidence, needs_manual_review,
      resolution_points_awarded, resolved_by_user_id, created_by_user_id, is_seeded
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
  `);

  const insertReport = db.prepare(`
    INSERT INTO reports (case_id, user_id, photo_url, latitude, longitude, ai_raw, ai_confidence, is_duplicate)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertPoint = db.prepare(`
    INSERT INTO point_events (user_id, case_id, drive_id, event_type, points, description)
    VALUES (?, ?, ?, ?, ?, ?)
  `);

  const seededCases = [
    {
      category: "litter",
      severity: "low",
      fix_type: "community",
      status: "Verified",
      lat: 33.7681,
      lon: 72.7442,
      address: "Aslam Market, Wah Cantt",
      authority_name: "Tehsil Municipal Administration (TMA) / RWMC",
      authority_email: "complaints@rwmc.gop.pk",
      description: "[Seeded Demo] Plastic bottles, wrappers, and dry waste scattered along the market footpath.",
      complaint_en: "Respected Sir/Madam, Plastic litter and food wrappers have accumulated along the pedestrian footpath at Aslam Market, Wah Cantt. Kindly arrange prompt sweeping and place an extra waste bin.",
      complaint_ur: "جناب عالی، اسلم مارکیٹ واہ کینٹ کے پیدل راستے پر پلاسٹک کی بوتلیں اور کچرا پھیلا ہوا ہے۔ براہِ کرم فوری صفائی اور کوڑے دان کا انتظام کیا جائے۔",
      safety_note: "Wear thick work gloves and avoid handling sharp hidden items.",
      supplies: ["Heavy-duty trash bags", "Work gloves", "Long-handled broom", "Dustpan"],
      photo_url: photos.litter,
      after_photo_url: null,
      report_count: 3,
      confirm_count: 2,
      confidence: 0.94,
      manual: 0,
      resAwarded: 0,
      resolvedBy: null,
      createdBy: uMap.ayesha_civic,
    },
    {
      category: "exposed_wires",
      severity: "critical",
      fix_type: "authority",
      status: "Sent",
      lat: 33.7718,
      lon: 72.7516,
      address: "The Mall, Wah Cantt",
      authority_name: "IESCO (Islamabad Electric Supply Company) Emergency",
      authority_email: "complaints@iesco.com.pk",
      description: "[Seeded Demo] Low-hanging frayed electrical distribution cables near a street pole.",
      complaint_en: "URGENT: Exposed and sagging low-tension electrical wires spotted near a pole on The Mall, Wah Cantt. Immediate IESCO lineman dispatch is requested to prevent electrocution.",
      complaint_ur: "فوری توجہ: دی مال واہ کینٹ پر بجلی کے کھمبے کے قریب کھلی اور لٹکتی ہوئی تاریں موجود ہیں جو شدید خطرہ ہیں۔ براہِ کرم فوری مرمت کے لیے ٹیم روانہ کی جائے۔",
      safety_note: "HIGH VOLTAGE HAZARD: Keep at least 10 meters away. Never touch or attempt volunteer repair.",
      supplies: ["Do not touch — authority hazard team only"],
      photo_url: photos.wires,
      after_photo_url: null,
      report_count: 4,
      confirm_count: 3,
      confidence: 0.96,
      manual: 0,
      resAwarded: 0,
      resolvedBy: null,
      createdBy: uMap.hamza_wah,
    },
    {
      category: "sewage",
      severity: "high",
      fix_type: "authority",
      status: "Acknowledged",
      lat: 33.7592,
      lon: 72.7589,
      address: "Lalarukh, Wah Cantt",
      authority_name: "WASA Rawalpindi / Cantonment Sanitation",
      authority_email: "complaints@wasarwp.gop.pk",
      description: "[Seeded Demo] Overflowing street drain with stagnant wastewater across lane entrance.",
      complaint_en: "Respected Sir/Madam, A blocked drain is causing raw sewage overflow onto the street at Lalarukh, Wah Cantt, creating health and traffic hazards. Urgent desilting is needed.",
      complaint_ur: "جناب عالی، لالہ رخ واہ کینٹ کی گلی میں گٹر بند ہونے کے باعث گندا پانی سڑک پر جمع ہو گیا ہے جس سے بیماریوں کا خدشہ ہے۔ براہِ کرم فوری صفائی کروائی جائے۔",
      safety_note: "BIOHAZARD: Avoid standing water and keep children away. Routed strictly to WASA sanitation crew.",
      supplies: ["Do not attempt DIY cleanup — WASA suction/desilting crew required"],
      photo_url: photos.sewage,
      after_photo_url: null,
      report_count: 2,
      confirm_count: 2,
      confidence: 0.91,
      manual: 0,
      resAwarded: 0,
      resolvedBy: null,
      createdBy: uMap.bilal_pindi,
    },
    {
      category: "damaged_road",
      severity: "high",
      fix_type: "authority",
      status: "Reported",
      lat: 33.5982,
      lon: 73.0522,
      address: "Saddar Bazaar, Rawalpindi",
      authority_name: "Cantonment Engineering Wing / Rawalpindi Development Authority",
      authority_email: "engineering@rda.gop.pk",
      description: "[Seeded Demo] Deep asphalt pothole and broken road edge posing risk to motorcyclists.",
      complaint_en: "Respected Sir/Madam, A deep pothole has formed along the main carriageway near Saddar Bazaar, Rawalpindi, endangering commuters and two-wheelers. Please patch and resurface.",
      complaint_ur: "جناب عالی، صدر بازار راولپنڈی کے قریب سڑک پر گہرا گڑھا پڑ چکا ہے جو موٹر سائیکل سواروں اور ٹریفک کے لیے خطرناک ہے۔ براہِ کرم فوری مرمت کی جائے۔",
      safety_note: "ROAD HAZARD: Stay clear of active traffic. Authority road crew only.",
      supplies: ["Authority asphalt repair crew required"],
      photo_url: photos.road,
      after_photo_url: null,
      report_count: 2,
      confirm_count: 1,
      confidence: 0.89,
      manual: 0,
      resAwarded: 0,
      resolvedBy: null,
      createdBy: uMap.bilal_pindi,
    },
    {
      category: "graffiti",
      severity: "low",
      fix_type: "community",
      status: "Resolved",
      lat: 33.7743,
      lon: 72.7486,
      address: "POF Hospital Road, Wah Cantt",
      authority_name: "Cantonment Board Wah — Municipal Enforcement",
      authority_email: "info@cbwah.gov.pk",
      description: "[Seeded Demo] Unsanctioned spray-paint markings and posters on boundary wall.",
      complaint_en: "Respected Sir/Madam, Wall chalking and unauthorized paint markings deface the boundary wall along POF Hospital Road, Wah Cantt. Requesting permission/support for repainting.",
      complaint_ur: "جناب عالی، پی او ایف ہسپتال روڈ واہ کینٹ کی دیوار پر غیر قانونی وال چاکنگ موجود ہے۔ براہِ کرم صفائی اور رنگ و روغن کا انتظام کیا جائے۔",
      safety_note: "Use water-based exterior paint in ventilated outdoor area and wear dust masks.",
      supplies: ["White exterior emulsion paint", "Paint rollers & brushes", "Scrapers", "Gloves"],
      photo_url: photos.graffiti,
      after_photo_url: photos.afterClean,
      report_count: 1,
      confirm_count: 1,
      confidence: 0.87,
      manual: 1,
      resAwarded: 0,
      resolvedBy: uMap.zainab_safai,
      createdBy: uMap.hamza_wah,
    },
    {
      category: "garbage_pile",
      severity: "medium",
      fix_type: "community",
      status: "Confirmed",
      lat: 33.6114,
      lon: 73.0631,
      address: "Committee Chowk, Rawalpindi",
      authority_name: "Rawalpindi Waste Management Company (RWMC)",
      authority_email: "helpline@rwmc.gop.pk",
      description: "[Seeded Demo] Overflowing corner garbage heap cleared by volunteers and verified.",
      complaint_en: "Respected Sir/Madam, Household refuse piled at the corner near Committee Chowk, Rawalpindi. Cleared and confirmed via community action.",
      complaint_ur: "جناب عالی، کمیٹی چوک راولپنڈی کے کونے پر کوڑے کا ڈھیر جمع تھا جسے شہریوں کی مدد سے صاف کر دیا گیا ہے۔",
      safety_note: "Wear heavy gloves and masks when bagging dry municipal waste.",
      supplies: ["Heavy-duty sacks", "Shovels", "Gloves", "Face masks"],
      photo_url: photos.garbage,
      after_photo_url: photos.afterClean,
      report_count: 2,
      confirm_count: 2,
      confidence: 0.95,
      manual: 0,
      resAwarded: 1,
      resolvedBy: uMap.zainab_safai,
      createdBy: uMap.ayesha_civic,
    },
  ];

  const caseIds = [];
  for (const sc of seededCases) {
    const info = insertCase.run(
      sc.category,
      sc.severity,
      sc.fix_type,
      sc.status,
      sc.lat,
      sc.lon,
      sc.address,
      sc.authority_name,
      sc.authority_email,
      sc.description,
      sc.complaint_en,
      sc.complaint_ur,
      sc.safety_note,
      JSON.stringify(sc.supplies),
      sc.photo_url,
      sc.after_photo_url,
      sc.report_count,
      sc.confirm_count,
      sc.confidence,
      sc.manual,
      sc.resAwarded,
      sc.resolvedBy,
      sc.createdBy
    );
    const cid = Number(info.lastInsertRowid);
    caseIds.push(cid);
    insertReport.run(
      cid,
      sc.createdBy,
      sc.photo_url,
      sc.lat,
      sc.lon,
      JSON.stringify({ seeded: true }),
      sc.confidence,
      0
    );
    insertPoint.run(
      sc.createdBy,
      cid,
      null,
      "new_case_report",
      20,
      `Reported civic issue #${cid} (${sc.category})`
    );
  }

  // Extra confirmation & resolution point events for rich seeded leaderboard
  insertPoint.run(uMap.hamza_wah, caseIds[0], null, "still_there_confirm", 5, "Confirmed Case #1 on the ground");
  insertPoint.run(uMap.zainab_safai, caseIds[5], null, "resolution_verified", 40, "Verified resolution of Case #6");
  insertPoint.run(uMap.ayesha_civic, caseIds[5], null, "case_resolved_followthrough", 15, "Followed Case #6 through to Confirmed");
  insertPoint.run(uMap.bilal_pindi, caseIds[1], null, "still_there_confirm", 5, "Confirmed Case #2 hazard");

  // Seed follows
  const insertFollow = db.prepare(`INSERT OR IGNORE INTO follows (user_id, case_id) VALUES (?, ?)`);
  insertFollow.run(uMap.hamza_wah, caseIds[1]);
  insertFollow.run(uMap.ayesha_civic, caseIds[0]);
  insertFollow.run(uMap.zainab_safai, caseIds[0]);

  // Seed 2 community cleanup drives (1 open on Aslam Market litter, 1 completed on Committee Chowk)
  const insertDrive = db.prepare(`
    INSERT INTO drives (
      case_id, organizer_user_id, title, drive_date, drive_time, meet_point,
      safety_note, supplies, status, after_photo_url, verification_note, is_seeded
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
  `);

  const d1 = insertDrive.run(
    caseIds[0],
    uMap.ayesha_civic,
    "[Seeded Demo] Aslam Market Morning Safai Drive",
    "2026-12-12",
    "09:00 AM",
    "Main Gate, Aslam Market, Wah Cantt",
    "Wear thick gloves and closed-toe shoes; do not pick up broken glass or syringes.",
    JSON.stringify(["Heavy-duty trash bags", "Work gloves", "Brooms", "Hand sanitizer"]),
    "open",
    null,
    null
  );
  const drive1Id = Number(d1.lastInsertRowid);
  insertPoint.run(uMap.ayesha_civic, caseIds[0], drive1Id, "organize_drive", 10, "Organized Aslam Market cleanup drive");

  const insertVolunteer = db.prepare(`
    INSERT OR IGNORE INTO drive_volunteers (drive_id, user_id, attended) VALUES (?, ?, ?)
  `);
  insertVolunteer.run(drive1Id, uMap.ayesha_civic, 0);
  insertVolunteer.run(drive1Id, uMap.hamza_wah, 0);

  const d2 = insertDrive.run(
    caseIds[5],
    uMap.zainab_safai,
    "[Seeded Demo] Committee Chowk Corner Cleanup",
    "2026-12-08",
    "04:00 PM",
    "Committee Chowk Metro Stop, Rawalpindi",
    "Wear face masks and high-visibility vests near traffic.",
    JSON.stringify(["Trash sacks", "Gloves", "Shovels", "Masks"]),
    "completed",
    photos.afterClean,
    "Gemini verified: same corner, refuse pile completely cleared.",
  );
  const drive2Id = Number(d2.lastInsertRowid);
  insertVolunteer.run(drive2Id, uMap.zainab_safai, 1);
  insertVolunteer.run(drive2Id, uMap.bilal_pindi, 1);
  insertPoint.run(uMap.zainab_safai, caseIds[5], drive2Id, "drive_completed_organizer", 35, "Completed Committee Chowk cleanup drive");
  insertPoint.run(uMap.bilal_pindi, caseIds[5], drive2Id, "drive_completed_volunteer", 25, "Verified volunteer attendance at Committee Chowk cleanup");

  for (const uid of Object.values(uMap)) {
    evaluateAndGrantBadges(uid);
  }

  return { seeded: true, casesCreated: caseIds.length };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const force = process.argv.includes("--force");
  const res = seedIfEmpty({ force });
  console.log("Seed result:", res);
}
