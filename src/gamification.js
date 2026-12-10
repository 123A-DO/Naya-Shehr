import { BADGE_DEFINITIONS, LEVELS, POINTS } from "./constants.js";
import { db } from "./db.js";

export function getLevelInfo(totalPoints) {
  let current = LEVELS[0];
  let next = null;
  for (let i = 0; i < LEVELS.length; i++) {
    if (totalPoints >= LEVELS[i].minPoints) {
      current = LEVELS[i];
      next = LEVELS[i + 1] || null;
    }
  }
  const progressPct = next
    ? Math.min(
        100,
        Math.round(
          ((totalPoints - current.minPoints) / (next.minPoints - current.minPoints)) * 100
        )
      )
    : 100;

  return {
    level: current.level,
    name: current.name,
    currentMin: current.minPoints,
    nextMin: next ? next.minPoints : null,
    nextName: next ? next.name : null,
    progressPct,
  };
}

export function getUserTotalPoints(userId) {
  const row = db
    .prepare(`SELECT COALESCE(SUM(points), 0) AS total FROM point_events WHERE user_id = ?`)
    .get(userId);
  return Number(row?.total || 0);
}

function grantBadgeIfEligible(userId, badgeKey) {
  const def = BADGE_DEFINITIONS[badgeKey];
  if (!def) return null;
  const info = db
    .prepare(
      `INSERT OR IGNORE INTO badges (user_id, badge_code, badge_name, badge_icon, description)
       VALUES (?, ?, ?, ?, ?)`
    )
    .run(userId, def.code, def.name, def.icon, def.description);
  return info.changes > 0 ? def : null;
}

export function evaluateAndGrantBadges(userId) {
  const newlyAwarded = [];
  const totalPoints = getUserTotalPoints(userId);

  const reportCount = db
    .prepare(`SELECT COUNT(*) AS c FROM reports WHERE user_id = ?`)
    .get(userId).c;
  if (reportCount >= 1) {
    const b = grantBadgeIfEligible(userId, "first_report");
    if (b) newlyAwarded.push(b);
  }

  const confirmCount = db
    .prepare(
      `SELECT COUNT(*) AS c FROM confirmations WHERE user_id = ? AND type = 'still_there'`
    )
    .get(userId).c;
  if (confirmCount >= 3) {
    const b = grantBadgeIfEligible(userId, "eagle_eye");
    if (b) newlyAwarded.push(b);
  }

  const fixCount = db
    .prepare(
      `SELECT COUNT(*) AS c FROM point_events
       WHERE user_id = ? AND event_type = 'resolution_verified'`
    )
    .get(userId).c;
  if (fixCount >= 1) {
    const b = grantBadgeIfEligible(userId, "fixer");
    if (b) newlyAwarded.push(b);
  }

  const driveVolunteerCount = db
    .prepare(`SELECT COUNT(*) AS c FROM drive_volunteers WHERE user_id = ?`)
    .get(userId).c;
  const organizedCount = db
    .prepare(`SELECT COUNT(*) AS c FROM drives WHERE organizer_user_id = ?`)
    .get(userId).c;
  if (driveVolunteerCount >= 1 || organizedCount >= 1) {
    const b = grantBadgeIfEligible(userId, "community_hero");
    if (b) newlyAwarded.push(b);
  }

  const completedCleanupCount = db
    .prepare(
      `SELECT COUNT(*) AS c FROM point_events
       WHERE user_id = ? AND event_type IN ('drive_completed_organizer', 'drive_completed_volunteer')`
    )
    .get(userId).c;
  if (completedCleanupCount >= 1) {
    const b = grantBadgeIfEligible(userId, "verified_cleaner");
    if (b) newlyAwarded.push(b);
  }

  if (totalPoints >= 150) {
    const b = grantBadgeIfEligible(userId, "shehr_star");
    if (b) newlyAwarded.push(b);
  }

  return newlyAwarded;
}

export function awardPoints({ userId, caseId = null, driveId = null, eventType, points, description }) {
  if (!points || points <= 0) {
    return { pointsAwarded: 0, totalPoints: getUserTotalPoints(userId), newBadges: [] };
  }
  db.prepare(
    `INSERT INTO point_events (user_id, case_id, drive_id, event_type, points, description)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(userId, caseId, driveId, eventType, points, description);

  const newBadges = evaluateAndGrantBadges(userId);
  const totalPoints = getUserTotalPoints(userId);
  return {
    pointsAwarded: points,
    totalPoints,
    level: getLevelInfo(totalPoints),
    newBadges,
  };
}

// Resolution points are ONLY granted once a case reaches Confirmed status.
export function awardResolutionPointsForCase(caseId) {
  const c = db.prepare(`SELECT * FROM cases WHERE id = ?`).get(caseId);
  if (!c || c.status !== "Confirmed" || c.resolution_points_awarded === 1) {
    return [];
  }

  const results = [];
  db.prepare(`UPDATE cases SET resolution_points_awarded = 1 WHERE id = ?`).run(caseId);

  if (c.resolved_by_user_id) {
    results.push({
      userId: c.resolved_by_user_id,
      ...awardPoints({
        userId: c.resolved_by_user_id,
        caseId,
        eventType: "resolution_verified",
        points: POINTS.RESOLUTION_VERIFIER,
        description: `Verified resolution of Case #${caseId} (${c.category})`,
      }),
    });
  }

  // Follow-through reward for original reporter (if different from verifier)
  if (c.created_by_user_id && c.created_by_user_id !== c.resolved_by_user_id) {
    results.push({
      userId: c.created_by_user_id,
      ...awardPoints({
        userId: c.created_by_user_id,
        caseId,
        eventType: "case_resolved_followthrough",
        points: POINTS.RESOLUTION_FOLLOW_THROUGH,
        description: `Reported Case #${caseId} followed through to Confirmed resolution`,
      }),
    });
  }

  return results;
}

export function getUserProfile(userId) {
  const user = db.prepare(`SELECT * FROM users WHERE id = ?`).get(userId);
  if (!user) return null;

  const totalPoints = getUserTotalPoints(userId);
  const level = getLevelInfo(totalPoints);
  const badges = db
    .prepare(`SELECT * FROM badges WHERE user_id = ? ORDER BY awarded_at DESC`)
    .all(userId);
  const pointEvents = db
    .prepare(`SELECT * FROM point_events WHERE user_id = ? ORDER BY id DESC LIMIT 40`)
    .all(userId);
  const myCases = db
    .prepare(
      `SELECT DISTINCT c.* FROM cases c
       LEFT JOIN reports r ON r.case_id = c.id
       WHERE c.created_by_user_id = ? OR r.user_id = ?
       ORDER BY c.updated_at DESC`
    )
    .all(userId, userId);
  const followedCases = db
    .prepare(
      `SELECT c.* FROM cases c
       INNER JOIN follows f ON f.case_id = c.id
       WHERE f.user_id = ?
       ORDER BY c.updated_at DESC`
    )
    .all(userId);
  const volunteerHistory = db
    .prepare(
      `SELECT d.*, c.category, c.address, dv.attended, dv.joined_at
       FROM drive_volunteers dv
       INNER JOIN drives d ON d.id = dv.drive_id
       INNER JOIN cases c ON c.id = d.case_id
       WHERE dv.user_id = ?
       ORDER BY dv.joined_at DESC`
    )
    .all(userId);

  return {
    user,
    totalPoints,
    level,
    badges,
    pointEvents,
    myCases,
    followedCases,
    volunteerHistory,
  };
}

export function getLeaderboard(limit = 20) {
  const rows = db
    .prepare(
      `SELECT u.id, u.username,
              COALESCE(SUM(pe.points), 0) AS total_points,
              (SELECT COUNT(*) FROM badges b WHERE b.user_id = u.id) AS badge_count,
              (SELECT COUNT(*) FROM reports r WHERE r.user_id = u.id) AS report_count
       FROM users u
       LEFT JOIN point_events pe ON pe.user_id = u.id
       GROUP BY u.id
       ORDER BY total_points DESC, u.id ASC
       LIMIT ?`
    )
    .all(limit);

  return rows.map((row, idx) => ({
    rank: idx + 1,
    ...row,
    level: getLevelInfo(Number(row.total_points)),
  }));
}
