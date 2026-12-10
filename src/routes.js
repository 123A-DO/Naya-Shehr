import fs from "node:fs";
import path from "node:path";
import express from "express";
import multer from "multer";
import {
  CASE_STATUSES,
  CONFIDENCE_THRESHOLD,
  DAILY_REPORT_LIMIT,
  POINTS,
} from "./constants.js";
import { db } from "./db.js";
import {
  awardPoints,
  awardResolutionPointsForCase,
  evaluateAndGrantBadges,
  getLeaderboard,
  getUserProfile,
} from "./gamification.js";
import { analyzeCivicPhoto, GeminiServiceError, verifyBeforeAfterPhotos } from "./gemini.js";
import {
  enforceFixType,
  findDuplicateCase,
  getAuthorityForCategory,
  getPresets,
  reverseGeocode,
} from "./geo.js";

const UPLOAD_DIR = path.resolve("uploads");
const ALLOWED_MIME = new Set(["image/jpeg", "image/png", "image/webp"]);

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
  filename: (_req, file, cb) => {
    const ext =
      file.mimetype === "image/png"
        ? ".png"
        : file.mimetype === "image/webp"
        ? ".webp"
        : ".jpg";
    cb(null, `upload-${Date.now()}-${Math.random().toString(36).slice(2, 8)}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 8 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED_MIME.has(file.mimetype)) {
      cb(new Error("Please upload a valid JPG, PNG, or WebP photo."));
      return;
    }
    cb(null, true);
  },
});

function getOrCreateUser(rawUsername) {
  const username = String(rawUsername || "").trim();
  if (!username || username.length < 2 || username.length > 32) {
    return null;
  }
  const clean = username.replace(/[^a-zA-Z0-9_.-]/g, "_");
  db.prepare(`INSERT OR IGNORE INTO users (username) VALUES (?)`).run(clean);
  return db.prepare(`SELECT * FROM users WHERE username = ?`).get(clean);
}

function parseJsonSafe(str, fallback = []) {
  try {
    return JSON.parse(str);
  } catch {
    return fallback;
  }
}

function formatCaseRow(row) {
  if (!row) return null;
  return {
    ...row,
    suggested_supplies: parseJsonSafe(row.suggested_supplies, []),
    is_seeded: Boolean(row.is_seeded),
    needs_manual_review: Boolean(row.needs_manual_review),
    resolution_points_awarded: Boolean(row.resolution_points_awarded),
  };
}

function readUploadAsBase64(photoUrl) {
  const filename = path.basename(photoUrl || "");
  const fullPath = path.join(UPLOAD_DIR, filename);
  if (!fs.existsSync(fullPath)) {
    throw new Error("Original case photo not found on disk.");
  }
  const ext = path.extname(filename).toLowerCase();
  const mime =
    ext === ".png" ? "image/png" : ext === ".webp" ? "image/webp" : "image/jpeg";
  return {
    base64: fs.readFileSync(fullPath).toString("base64"),
    mimeType: mime,
  };
}

function safeUnlink(filePath) {
  try {
    if (filePath && fs.existsSync(filePath)) fs.unlinkSync(filePath);
  } catch {
    // ignore cleanup error
  }
}

export const router = express.Router();

// Health check
router.get("/health", (_req, res) => {
  res.json({ ok: true, model: "gemini-4-hydrogen" });
});

// Auth / login by username
router.post("/auth/login", (req, res) => {
  const user = getOrCreateUser(req.body?.username);
  if (!user) {
    return res.status(400).json({ error: "Enter a username (2-32 characters)." });
  }
  const profile = getUserProfile(user.id);
  res.json(profile);
});

// Geo presets & reverse geocode helper
router.get("/geo/presets", (_req, res) => {
  res.json({ presets: getPresets() });
});

router.get("/geo/reverse", async (req, res) => {
  const lat = Number(req.query.lat);
  const lon = Number(req.query.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    return res.status(400).json({ error: "Valid lat and lon are required." });
  }
  const address = await reverseGeocode(lat, lon);
  res.json({ address });
});

// Step 1 of reporting: Upload photo + GPS -> Gemini analyzes & auto-creates draft report
router.post("/reports/analyze", upload.single("photo"), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: "Please capture or upload a photo first." });
  }

  const lat = Number(req.body.latitude);
  const lon = Number(req.body.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
    safeUnlink(req.file.path);
    return res.status(400).json({
      error: "GPS coordinates are missing or invalid. Enable location or pick a Wah/Rawalpindi landmark.",
    });
  }

  try {
    const imgB64 = fs.readFileSync(req.file.path).toString("base64");
    const ai = await analyzeCivicPhoto(imgB64, req.file.mimetype);

    if (!ai.is_civic_issue) {
      safeUnlink(req.file.path);
      return res.status(422).json({
        error:
          ai.rejection_reason ||
          "This photo doesn't appear to show a public civic issue. No points awarded.",
        rejected: true,
        pointsAwarded: 0,
      });
    }

    const fixType = enforceFixType(ai.category, ai.severity, ai.description, ai.fix_type);
    const address = await reverseGeocode(lat, lon);
    const authority = getAuthorityForCategory(ai.category);
    const complaintEn = String(ai.complaint_en || "").replace(/\[LOCATION\]/gi, address);
    const complaintUr = String(ai.complaint_ur || "").replace(/\[LOCATION\]/gi, address);
    const duplicate = findDuplicateCase(ai.category, lat, lon);
    const needsManualReview = ai.confidence < CONFIDENCE_THRESHOLD;

    res.json({
      photoUrl: `/uploads/${req.file.filename}`,
      latitude: lat,
      longitude: lon,
      address,
      authority,
      needsManualReview,
      duplicateCase: duplicate
        ? {
            id: duplicate.id,
            address: duplicate.address,
            distanceMeters: duplicate.distanceMeters,
            report_count: duplicate.report_count,
            status: duplicate.status,
          }
        : null,
      analysis: {
        ...ai,
        fix_type: fixType,
        complaint_en: complaintEn,
        complaint_ur: complaintUr,
      },
    });
  } catch (err) {
    safeUnlink(req.file.path);
    if (err instanceof GeminiServiceError) {
      return res.status(err.statusCode).json({ error: err.message, code: err.code });
    }
    return res.status(500).json({ error: err?.message || "Failed to analyze photo." });
  }
});

// Step 2 of reporting: Submit the Gemini-analyzed (and optionally edited) report
router.post("/reports/submit", async (req, res) => {
  const user = getOrCreateUser(req.body?.username);
  if (!user) {
    return res.status(400).json({ error: "Please log in with a username first." });
  }

  // Daily report anti-abuse limit
  const todayCount = db
    .prepare(
      `SELECT COUNT(*) AS c FROM reports
       WHERE user_id = ? AND date(created_at) = date('now')`
    )
    .get(user.id).c;
  if (todayCount >= DAILY_REPORT_LIMIT) {
    return res.status(429).json({
      error: `Daily limit of ${DAILY_REPORT_LIMIT} civic reports reached for today. Confirm or volunteer on existing cases instead!`,
    });
  }

  const {
    photoUrl,
    latitude,
    longitude,
    category,
    severity,
    fix_type: rawFixType,
    description,
    complaint_en,
    complaint_ur,
    safety_note,
    suggested_supplies,
    confidence,
  } = req.body || {};

  if (!photoUrl || !String(photoUrl).startsWith("/uploads/")) {
    return res.status(400).json({ error: "Missing analyzed photo reference." });
  }
  const lat = Number(latitude);
  const lon = Number(longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    return res.status(400).json({ error: "Valid GPS coordinates are required." });
  }

  const conf = Number(confidence ?? 0.8);
  const fixType = enforceFixType(category, severity, description, rawFixType);
  const address = await reverseGeocode(lat, lon);
  const authority = getAuthorityForCategory(category);
  const needsManualReview = conf < CONFIDENCE_THRESHOLD ? 1 : 0;

  // Duplicate check within 50 m (plain code, not Gemini)
  const duplicate = findDuplicateCase(category, lat, lon);

  if (duplicate) {
    db.prepare(
      `UPDATE cases
       SET report_count = report_count + 1, updated_at = datetime('now')
       WHERE id = ?`
    ).run(duplicate.id);

    db.prepare(
      `INSERT INTO reports (case_id, user_id, photo_url, latitude, longitude, ai_raw, ai_confidence, is_duplicate)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1)`
    ).run(
      duplicate.id,
      user.id,
      photoUrl,
      lat,
      lon,
      JSON.stringify({ description, severity, fixType }),
      conf
    );

    db.prepare(`INSERT OR IGNORE INTO follows (user_id, case_id) VALUES (?, ?)`).run(
      user.id,
      duplicate.id
    );

    const reward = awardPoints({
      userId: user.id,
      caseId: duplicate.id,
      eventType: "duplicate_report",
      points: POINTS.DUPLICATE_REPORT,
      description: `Added corroborating report to Case #${duplicate.id} (${duplicate.distanceMeters} m away)`,
    });

    const updatedCase = db.prepare(`SELECT * FROM cases WHERE id = ?`).get(duplicate.id);
    return res.status(201).json({
      merged: true,
      distanceMeters: duplicate.distanceMeters,
      caseItem: formatCaseRow(updatedCase),
      reward,
    });
  }

  const initialStatus = needsManualReview ? "Reported" : "Verified";
  const suppliesJson = JSON.stringify(Array.isArray(suggested_supplies) ? suggested_supplies : []);

  const info = db
    .prepare(
      `INSERT INTO cases (
        category, severity, fix_type, status, latitude, longitude, address,
        authority_name, authority_email, description, complaint_en, complaint_ur,
        safety_note, suggested_supplies, photo_url, report_count, confirm_count,
        ai_confidence, needs_manual_review, created_by_user_id, is_seeded
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, ?, ?, ?, 0)`
    )
    .run(
      category,
      severity || "medium",
      fixType,
      initialStatus,
      lat,
      lon,
      address,
      authority.name,
      authority.email,
      description || "Civic issue reported via photo.",
      complaint_en || `Civic issue at ${address}.`,
      complaint_ur || `${address} پر شہری مسئلہ رپورٹ کیا گیا ہے۔`,
      safety_note || "Exercise caution near the reported site.",
      suppliesJson,
      photoUrl,
      conf,
      needsManualReview,
      user.id
    );

  const newCaseId = Number(info.lastInsertRowid);

  db.prepare(
    `INSERT INTO reports (case_id, user_id, photo_url, latitude, longitude, ai_raw, ai_confidence, is_duplicate)
     VALUES (?, ?, ?, ?, ?, ?, ?, 0)`
  ).run(
    newCaseId,
    user.id,
    photoUrl,
    lat,
    lon,
    JSON.stringify({ description, severity, fixType }),
    conf
  );

  db.prepare(`INSERT OR IGNORE INTO follows (user_id, case_id) VALUES (?, ?)`).run(
    user.id,
    newCaseId
  );

  const reward = awardPoints({
    userId: user.id,
    caseId: newCaseId,
    eventType: "new_case_report",
    points: POINTS.NEW_CASE,
    description: `Reported new ${category} case #${newCaseId} at ${address}`,
  });

  const created = db.prepare(`SELECT * FROM cases WHERE id = ?`).get(newCaseId);
  res.status(201).json({
    merged: false,
    caseItem: formatCaseRow(created),
    reward,
  });
});

// List all cases with optional filters + drive summary
router.get("/cases", (req, res) => {
  const { category, status, fix_type } = req.query;
  const where = [];
  const params = [];

  if (category && category !== "all") {
    where.push("c.category = ?");
    params.push(category);
  }
  if (status && status !== "all") {
    where.push("c.status = ?");
    params.push(status);
  }
  if (fix_type && fix_type !== "all") {
    where.push("c.fix_type = ?");
    params.push(fix_type);
  }

  const sql = `
    SELECT c.*,
           u.username AS created_by_username,
           (SELECT COUNT(*) FROM follows f WHERE f.case_id = c.id) AS follower_count,
           (SELECT id FROM drives d WHERE d.case_id = c.id ORDER BY d.id DESC LIMIT 1) AS active_drive_id,
           (SELECT status FROM drives d WHERE d.case_id = c.id ORDER BY d.id DESC LIMIT 1) AS active_drive_status
    FROM cases c
    LEFT JOIN users u ON u.id = c.created_by_user_id
    ${where.length ? "WHERE " + where.join(" AND ") : ""}
    ORDER BY c.updated_at DESC, c.id DESC
  `;

  const rows = db.prepare(sql).all(...params).map(formatCaseRow);
  res.json({ cases: rows });
});

// Case details
router.get("/cases/:id", (req, res) => {
  const caseId = Number(req.params.id);
  const row = db
    .prepare(
      `SELECT c.*, u.username AS created_by_username
       FROM cases c
       LEFT JOIN users u ON u.id = c.created_by_user_id
       WHERE c.id = ?`
    )
    .get(caseId);
  if (!row) {
    return res.status(404).json({ error: "Case not found." });
  }

  const username = String(req.query.username || "").trim();
  let currentUser = null;
  if (username) {
    currentUser = db.prepare(`SELECT * FROM users WHERE username = ?`).get(username);
  }

  const reports = db
    .prepare(
      `SELECT r.*, u.username FROM reports r
       INNER JOIN users u ON u.id = r.user_id
       WHERE r.case_id = ? ORDER BY r.id DESC`
    )
    .all(caseId);

  const confirmations = db
    .prepare(
      `SELECT cf.*, u.username FROM confirmations cf
       INNER JOIN users u ON u.id = cf.user_id
       WHERE cf.case_id = ? ORDER BY cf.id DESC`
    )
    .all(caseId);

  const followerCount = db
    .prepare(`SELECT COUNT(*) AS c FROM follows WHERE case_id = ?`)
    .get(caseId).c;

  const isFollowing = currentUser
    ? Boolean(
        db
          .prepare(`SELECT 1 FROM follows WHERE user_id = ? AND case_id = ?`)
          .get(currentUser.id, caseId)
      )
    : false;

  const drive = db
    .prepare(
      `SELECT d.*, u.username AS organizer_username
       FROM drives d
       INNER JOIN users u ON u.id = d.organizer_user_id
       WHERE d.case_id = ?
       ORDER BY d.id DESC LIMIT 1`
    )
    .get(caseId);

  let driveDetails = null;
  if (drive) {
    const volunteers = db
      .prepare(
        `SELECT u.id, u.username, dv.attended, dv.joined_at
         FROM drive_volunteers dv
         INNER JOIN users u ON u.id = dv.user_id
         WHERE dv.drive_id = ?
         ORDER BY dv.joined_at ASC`
      )
      .all(drive.id);
    driveDetails = {
      ...drive,
      supplies: parseJsonSafe(drive.supplies, []),
      is_seeded: Boolean(drive.is_seeded),
      volunteers,
    };
  }

  res.json({
    caseItem: formatCaseRow(row),
    reports,
    confirmations,
    followerCount,
    isFollowing,
    drive: driveDetails,
  });
});

// "Still there" confirmation
router.post("/cases/:id/confirm", (req, res) => {
  const caseId = Number(req.params.id);
  const user = getOrCreateUser(req.body?.username);
  if (!user) return res.status(400).json({ error: "Login with a username first." });

  const c = db.prepare(`SELECT * FROM cases WHERE id = ?`).get(caseId);
  if (!c) return res.status(404).json({ error: "Case not found." });
  if (c.status === "Confirmed") {
    return res.status(400).json({ error: "This case is already confirmed as resolved." });
  }

  const already = db
    .prepare(
      `SELECT 1 FROM confirmations WHERE case_id = ? AND user_id = ? AND type = 'still_there'`
    )
    .get(caseId, user.id);
  if (already) {
    return res.status(409).json({ error: "You already confirmed this case is still there." });
  }

  db.prepare(
    `INSERT INTO confirmations (case_id, user_id, type) VALUES (?, ?, 'still_there')`
  ).run(caseId, user.id);

  const nextStatus = c.status === "Reported" ? "Verified" : c.status;
  db.prepare(
    `UPDATE cases
     SET confirm_count = confirm_count + 1,
         status = ?,
         needs_manual_review = CASE WHEN status = 'Reported' THEN 0 ELSE needs_manual_review END,
         updated_at = datetime('now')
     WHERE id = ?`
  ).run(nextStatus, caseId);

  const reward = awardPoints({
    userId: user.id,
    caseId,
    eventType: "still_there_confirm",
    points: POINTS.STILL_THERE_CONFIRM,
    description: `Confirmed Case #${caseId} is still present`,
  });

  const updated = db.prepare(`SELECT * FROM cases WHERE id = ?`).get(caseId);
  res.json({ caseItem: formatCaseRow(updated), reward });
});

// Follow / unfollow a case
router.post("/cases/:id/follow", (req, res) => {
  const caseId = Number(req.params.id);
  const user = getOrCreateUser(req.body?.username);
  if (!user) return res.status(400).json({ error: "Login with a username first." });

  const c = db.prepare(`SELECT id FROM cases WHERE id = ?`).get(caseId);
  if (!c) return res.status(404).json({ error: "Case not found." });

  const existing = db
    .prepare(`SELECT 1 FROM follows WHERE user_id = ? AND case_id = ?`)
    .get(user.id, caseId);

  if (existing) {
    db.prepare(`DELETE FROM follows WHERE user_id = ? AND case_id = ?`).run(user.id, caseId);
  } else {
    db.prepare(`INSERT INTO follows (user_id, case_id) VALUES (?, ?)`).run(user.id, caseId);
  }

  const followerCount = db
    .prepare(`SELECT COUNT(*) AS c FROM follows WHERE case_id = ?`)
    .get(caseId).c;

  res.json({ isFollowing: !existing, followerCount });
});

// "It's fixed" with after-photo upload -> Gemini before/after comparison
router.post("/cases/:id/resolve", upload.single("photo"), async (req, res) => {
  const caseId = Number(req.params.id);
  const user = getOrCreateUser(req.body?.username);
  if (!user) {
    safeUnlink(req.file?.path);
    return res.status(400).json({ error: "Login with a username first." });
  }
  if (!req.file) {
    return res.status(400).json({ error: "Please upload an after-photo showing the fix." });
  }

  const c = db.prepare(`SELECT * FROM cases WHERE id = ?`).get(caseId);
  if (!c) {
    safeUnlink(req.file.path);
    return res.status(404).json({ error: "Case not found." });
  }

  try {
    const before = readUploadAsBase64(c.photo_url);
    const afterB64 = fs.readFileSync(req.file.path).toString("base64");
    const verification = await verifyBeforeAfterPhotos({
      beforeBase64: before.base64,
      beforeMime: before.mimeType,
      afterBase64: afterB64,
      afterMime: req.file.mimetype,
      caseDescription: c.description,
    });

    const afterUrl = `/uploads/${req.file.filename}`;

    if (!verification.same_location || !verification.issue_resolved) {
      // If low confidence, fall back to manual confirmation without awarding points yet!
      if (verification.confidence < CONFIDENCE_THRESHOLD) {
        db.prepare(
          `INSERT INTO confirmations (case_id, user_id, type, photo_url, ai_result)
           VALUES (?, ?, 'its_fixed_pending', ?, ?)`
        ).run(caseId, user.id, afterUrl, JSON.stringify(verification));

        db.prepare(
          `UPDATE cases
           SET status = 'Resolved',
               after_photo_url = ?,
               resolved_by_user_id = ?,
               needs_manual_review = 1,
               updated_at = datetime('now')
           WHERE id = ?`
        ).run(afterUrl, user.id, caseId);

        const updated = db.prepare(`SELECT * FROM cases WHERE id = ?`).get(caseId);
        return res.json({
          pendingManualConfirmation: true,
          verification,
          caseItem: formatCaseRow(updated),
          reward: {
            pointsAwarded: 0,
            message:
              "Low AI confidence — marked Resolved and queued for manual confirmation. Resolution points will be awarded once confirmed!",
          },
        });
      }

      safeUnlink(req.file.path);
      return res.status(422).json({
        error: `Gemini could not verify resolution: ${verification.reason}`,
        verification,
        pointsAwarded: 0,
      });
    }

    // High confidence or manual-confirmation threshold check
    if (verification.confidence >= CONFIDENCE_THRESHOLD) {
      db.prepare(
        `INSERT INTO confirmations (case_id, user_id, type, photo_url, ai_result)
         VALUES (?, ?, 'its_fixed_confirmed', ?, ?)`
      ).run(caseId, user.id, afterUrl, JSON.stringify(verification));

      db.prepare(
        `UPDATE cases
         SET status = 'Confirmed',
             after_photo_url = ?,
             resolved_by_user_id = ?,
             needs_manual_review = 0,
             updated_at = datetime('now')
         WHERE id = ?`
      ).run(afterUrl, user.id, caseId);

      const rewards = awardResolutionPointsForCase(caseId);
      const userReward = rewards.find((r) => r.userId === user.id) || { pointsAwarded: 0 };
      const updated = db.prepare(`SELECT * FROM cases WHERE id = ?`).get(caseId);

      return res.json({
        pendingManualConfirmation: false,
        verification,
        caseItem: formatCaseRow(updated),
        reward: userReward,
      });
    }

    // Low confidence fallback -> Resolved pending manual confirmation (0 points until Confirmed!)
    db.prepare(
      `INSERT INTO confirmations (case_id, user_id, type, photo_url, ai_result)
       VALUES (?, ?, 'its_fixed_pending', ?, ?)`
    ).run(caseId, user.id, afterUrl, JSON.stringify(verification));

    db.prepare(
      `UPDATE cases
       SET status = 'Resolved',
           after_photo_url = ?,
           resolved_by_user_id = ?,
           needs_manual_review = 1,
           updated_at = datetime('now')
       WHERE id = ?`
    ).run(afterUrl, user.id, caseId);

    const updated = db.prepare(`SELECT * FROM cases WHERE id = ?`).get(caseId);
    res.json({
      pendingManualConfirmation: true,
      verification,
      caseItem: formatCaseRow(updated),
      reward: {
        pointsAwarded: 0,
        message:
          "AI confidence was below threshold — marked Resolved pending manual confirmation before points are released.",
      },
    });
  } catch (err) {
    safeUnlink(req.file.path);
    if (err instanceof GeminiServiceError) {
      return res.status(err.statusCode).json({ error: err.message, code: err.code });
    }
    return res.status(500).json({ error: err?.message || "Failed to verify resolution photo." });
  }
});

// Community Cleanup Drives
router.get("/drives", (_req, res) => {
  const drives = db
    .prepare(
      `SELECT d.*, c.category, c.address, c.photo_url AS before_photo_url, c.severity,
              u.username AS organizer_username
       FROM drives d
       INNER JOIN cases c ON c.id = d.case_id
       INNER JOIN users u ON u.id = d.organizer_user_id
       ORDER BY CASE WHEN d.status = 'open' THEN 0 ELSE 1 END, d.id DESC`
    )
    .all();

  const volunteerStmt = db.prepare(
    `SELECT u.id, u.username, dv.attended, dv.joined_at
     FROM drive_volunteers dv
     INNER JOIN users u ON u.id = dv.user_id
     WHERE dv.drive_id = ?
     ORDER BY dv.joined_at ASC`
  );

  const enriched = drives.map((d) => ({
    ...d,
    supplies: parseJsonSafe(d.supplies, []),
    is_seeded: Boolean(d.is_seeded),
    volunteers: volunteerStmt.all(d.id),
  }));

  res.json({ drives: enriched });
});

router.post("/drives", (req, res) => {
  const user = getOrCreateUser(req.body?.username);
  if (!user) return res.status(400).json({ error: "Login with a username first." });

  const caseId = Number(req.body?.caseId);
  const { title, driveDate, driveTime, meetPoint, supplies } = req.body || {};
  if (!caseId || !driveDate || !driveTime || !meetPoint) {
    return res
      .status(400)
      .json({ error: "Case, drive date, time, and meet point are required." });
  }

  const c = db.prepare(`SELECT * FROM cases WHERE id = ?`).get(caseId);
  if (!c) return res.status(404).json({ error: "Case not found." });
  if (c.fix_type !== "community") {
    return res.status(400).json({
      error: "Safety rule: Hazard / authority cases cannot be converted into volunteer cleanup drives.",
    });
  }

  const existingOpen = db
    .prepare(`SELECT id FROM drives WHERE case_id = ? AND status = 'open'`)
    .get(caseId);
  if (existingOpen) {
    return res.status(409).json({ error: "An open cleanup drive already exists for this case." });
  }

  const suppliesList = Array.isArray(supplies) && supplies.length
    ? supplies
    : parseJsonSafe(c.suggested_supplies, ["Trash bags", "Gloves", "Brooms"]);

  const info = db
    .prepare(
      `INSERT INTO drives (
        case_id, organizer_user_id, title, drive_date, drive_time, meet_point,
        safety_note, supplies, status, is_seeded
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'open', 0)`
    )
    .run(
      caseId,
      user.id,
      (title || `Cleanup at ${c.address}`).trim(),
      driveDate,
      driveTime,
      meetPoint.trim(),
      c.safety_note,
      JSON.stringify(suppliesList)
    );

  const driveId = Number(info.lastInsertRowid);
  db.prepare(`INSERT OR IGNORE INTO drive_volunteers (drive_id, user_id, attended) VALUES (?, ?, 0)`).run(
    driveId,
    user.id
  );

  const reward = awardPoints({
    userId: user.id,
    caseId,
    driveId,
    eventType: "organize_drive",
    points: POINTS.ORGANIZE_DRIVE,
    description: `Organized cleanup drive #${driveId} for Case #${caseId}`,
  });

  res.status(201).json({ driveId, reward });
});

router.post("/drives/:id/join", (req, res) => {
  const driveId = Number(req.params.id);
  const user = getOrCreateUser(req.body?.username);
  if (!user) return res.status(400).json({ error: "Login with a username first." });

  const drive = db.prepare(`SELECT * FROM drives WHERE id = ?`).get(driveId);
  if (!drive) return res.status(404).json({ error: "Drive not found." });
  if (drive.status !== "open") {
    return res.status(400).json({ error: "This cleanup drive is already completed." });
  }

  const info = db
    .prepare(`INSERT OR IGNORE INTO drive_volunteers (drive_id, user_id, attended) VALUES (?, ?, 0)`)
    .run(driveId, user.id);

  if (info.changes === 0) {
    return res.status(409).json({ error: "You already joined this cleanup drive." });
  }

  const newBadges = evaluateAndGrantBadges(user.id);
  res.json({
    joined: true,
    newBadges,
    message: "Joined cleanup crew! Points are awarded once completion is verified with an after-photo.",
  });
});

router.post("/drives/:id/complete", upload.single("photo"), async (req, res) => {
  const driveId = Number(req.params.id);
  const user = getOrCreateUser(req.body?.username);
  if (!user) {
    safeUnlink(req.file?.path);
    return res.status(400).json({ error: "Login with a username first." });
  }
  if (!req.file) {
    return res.status(400).json({ error: "Upload a post-cleanup photo to verify completion." });
  }

  const drive = db.prepare(`SELECT * FROM drives WHERE id = ?`).get(driveId);
  if (!drive) {
    safeUnlink(req.file.path);
    return res.status(404).json({ error: "Drive not found." });
  }
  if (drive.status === "completed") {
    safeUnlink(req.file.path);
    return res.status(400).json({ error: "Drive is already completed." });
  }

  const c = db.prepare(`SELECT * FROM cases WHERE id = ?`).get(drive.case_id);
  if (!c) {
    safeUnlink(req.file.path);
    return res.status(404).json({ error: "Linked case not found." });
  }

  try {
    const before = readUploadAsBase64(c.photo_url);
    const afterB64 = fs.readFileSync(req.file.path).toString("base64");
    const verification = await verifyBeforeAfterPhotos({
      beforeBase64: before.base64,
      beforeMime: before.mimeType,
      afterBase64: afterB64,
      afterMime: req.file.mimetype,
      caseDescription: c.description,
    });

    if (!verification.same_location || !verification.issue_resolved || verification.confidence < CONFIDENCE_THRESHOLD) {
      safeUnlink(req.file.path);
      return res.status(422).json({
        error: `Cleanup not verified yet: ${verification.reason}`,
        verification,
        pointsAwarded: 0,
      });
    }

    const afterUrl = `/uploads/${req.file.filename}`;

    // Ensure completer is also listed as an attended volunteer
    db.prepare(`INSERT OR IGNORE INTO drive_volunteers (drive_id, user_id, attended) VALUES (?, ?, 1)`).run(
      driveId,
      user.id
    );
    db.prepare(`UPDATE drive_volunteers SET attended = 1 WHERE drive_id = ?`).run(driveId);

    db.prepare(
      `UPDATE drives
       SET status = 'completed',
           after_photo_url = ?,
           verification_note = ?,
           completed_at = datetime('now')
       WHERE id = ?`
    ).run(afterUrl, verification.reason, driveId);

    db.prepare(
      `UPDATE cases
       SET status = 'Confirmed',
           after_photo_url = ?,
           resolved_by_user_id = ?,
           resolution_points_awarded = 1,
           needs_manual_review = 0,
           updated_at = datetime('now')
       WHERE id = ?`
    ).run(afterUrl, user.id, c.id);

    const volunteers = db
      .prepare(`SELECT user_id FROM drive_volunteers WHERE drive_id = ?`)
      .all(driveId);

    const rewards = [];
    for (const v of volunteers) {
      const isOrganizer = v.user_id === drive.organizer_user_id;
      rewards.push({
        userId: v.user_id,
        ...awardPoints({
          userId: v.user_id,
          caseId: c.id,
          driveId,
          eventType: isOrganizer ? "drive_completed_organizer" : "drive_completed_volunteer",
          points: isOrganizer ? POINTS.COMPLETE_DRIVE_ORGANIZER : POINTS.COMPLETE_DRIVE_VOLUNTEER,
          description: `Verified attendance & completion of Drive #${driveId}`,
        }),
      });
    }

    res.json({
      completed: true,
      verification,
      afterPhotoUrl: afterUrl,
      rewards,
    });
  } catch (err) {
    safeUnlink(req.file.path);
    if (err instanceof GeminiServiceError) {
      return res.status(err.statusCode).json({ error: err.message, code: err.code });
    }
    return res.status(500).json({ error: err?.message || "Drive completion verification failed." });
  }
});

// Profile & Leaderboard
router.get("/users/:username/profile", (req, res) => {
  const user = getOrCreateUser(req.params.username);
  if (!user) return res.status(400).json({ error: "Invalid username." });
  res.json(getUserProfile(user.id));
});

router.get("/leaderboard", (_req, res) => {
  res.json({ leaderboard: getLeaderboard(25) });
});

// Admin status management
router.patch("/admin/cases/:id/status", (req, res) => {
  const caseId = Number(req.params.id);
  const { status } = req.body || {};
  if (!CASE_STATUSES.includes(status)) {
    return res.status(400).json({ error: `Invalid status. Allowed: ${CASE_STATUSES.join(", ")}` });
  }

  const c = db.prepare(`SELECT * FROM cases WHERE id = ?`).get(caseId);
  if (!c) return res.status(404).json({ error: "Case not found." });

  db.prepare(
    `UPDATE cases
     SET status = ?,
         needs_manual_review = CASE WHEN ? IN ('Verified', 'Confirmed') THEN 0 ELSE needs_manual_review END,
         updated_at = datetime('now')
     WHERE id = ?`
  ).run(status, status, caseId);

  let resolutionRewards = [];
  if (status === "Confirmed") {
    resolutionRewards = awardResolutionPointsForCase(caseId);
  }

  const updated = db.prepare(`SELECT * FROM cases WHERE id = ?`).get(caseId);
  res.json({ caseItem: formatCaseRow(updated), resolutionRewards });
});

// Error handler for Multer & JSON issues
router.use((err, _req, res, _next) => {
  if (err instanceof multer.MulterError) {
    if (err.code === "LIMIT_FILE_SIZE") {
      return res.status(400).json({ error: "Photo is too large (max 8 MB)." });
    }
    return res.status(400).json({ error: err.message });
  }
  if (err) {
    return res.status(400).json({ error: err.message || "Bad request." });
  }
});
