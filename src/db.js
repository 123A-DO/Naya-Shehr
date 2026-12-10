import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const DATA_DIR = path.resolve("data");
const UPLOAD_DIR = path.resolve("uploads");

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

export const DB_PATH = path.join(DATA_DIR, "naya_shehr.db");
export const db = new DatabaseSync(DB_PATH);

db.exec("PRAGMA journal_mode = WAL;");
db.exec("PRAGMA foreign_keys = ON;");

export function initSchema() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE COLLATE NOCASE,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS cases (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      category TEXT NOT NULL,
      severity TEXT NOT NULL,
      fix_type TEXT NOT NULL CHECK (fix_type IN ('authority', 'community')),
      status TEXT NOT NULL DEFAULT 'Reported',
      latitude REAL NOT NULL,
      longitude REAL NOT NULL,
      address TEXT NOT NULL,
      authority_name TEXT NOT NULL,
      authority_email TEXT NOT NULL,
      description TEXT NOT NULL,
      complaint_en TEXT NOT NULL,
      complaint_ur TEXT NOT NULL,
      safety_note TEXT NOT NULL,
      suggested_supplies TEXT NOT NULL DEFAULT '[]',
      photo_url TEXT NOT NULL,
      after_photo_url TEXT,
      report_count INTEGER NOT NULL DEFAULT 1,
      confirm_count INTEGER NOT NULL DEFAULT 0,
      ai_confidence REAL NOT NULL DEFAULT 1.0,
      needs_manual_review INTEGER NOT NULL DEFAULT 0,
      resolution_points_awarded INTEGER NOT NULL DEFAULT 0,
      resolved_by_user_id INTEGER REFERENCES users(id),
      created_by_user_id INTEGER NOT NULL REFERENCES users(id),
      is_seeded INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      case_id INTEGER NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id),
      photo_url TEXT NOT NULL,
      latitude REAL NOT NULL,
      longitude REAL NOT NULL,
      ai_raw TEXT NOT NULL DEFAULT '{}',
      ai_confidence REAL NOT NULL DEFAULT 1.0,
      is_duplicate INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS follows (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      case_id INTEGER NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (user_id, case_id)
    );

    CREATE TABLE IF NOT EXISTS confirmations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      case_id INTEGER NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id),
      type TEXT NOT NULL CHECK (type IN ('still_there', 'its_fixed_pending', 'its_fixed_confirmed')),
      photo_url TEXT,
      ai_result TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS point_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      case_id INTEGER REFERENCES cases(id) ON DELETE SET NULL,
      drive_id INTEGER,
      event_type TEXT NOT NULL,
      points INTEGER NOT NULL,
      description TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS badges (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      badge_code TEXT NOT NULL,
      badge_name TEXT NOT NULL,
      badge_icon TEXT NOT NULL,
      description TEXT NOT NULL,
      awarded_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (user_id, badge_code)
    );

    CREATE TABLE IF NOT EXISTS drives (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      case_id INTEGER NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
      organizer_user_id INTEGER NOT NULL REFERENCES users(id),
      title TEXT NOT NULL,
      drive_date TEXT NOT NULL,
      drive_time TEXT NOT NULL,
      meet_point TEXT NOT NULL,
      safety_note TEXT NOT NULL,
      supplies TEXT NOT NULL DEFAULT '[]',
      status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'completed')),
      after_photo_url TEXT,
      verification_note TEXT,
      is_seeded INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      completed_at TEXT
    );

    CREATE TABLE IF NOT EXISTS drive_volunteers (
      drive_id INTEGER NOT NULL REFERENCES drives(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      attended INTEGER NOT NULL DEFAULT 0,
      joined_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (drive_id, user_id)
    );
  `);
}

initSchema();
