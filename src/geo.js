import {
  AUTHORITY_MAP,
  COMMUNITY_ELIGIBLE_CATEGORIES,
  DUPLICATE_RADIUS_METERS,
  HAZARD_CATEGORIES,
  HAZARD_KEYWORDS,
} from "./constants.js";
import { db } from "./db.js";

const WAH_RAWALPINDI_LANDMARKS = [
  { name: "The Mall, Wah Cantt", lat: 33.7715, lon: 72.7511 },
  { name: "Aslam Market, Wah Cantt", lat: 33.7678, lon: 72.7438 },
  { name: "Lalarukh, Wah Cantt", lat: 33.7589, lon: 72.7595 },
  { name: "POF Hospital Road, Wah Cantt", lat: 33.7745, lon: 72.7484 },
  { name: "Officer Colony, Wah Cantt", lat: 33.7812, lon: 72.7568 },
  { name: "Gudwal Road, Wah Cantt", lat: 33.7634, lon: 72.7322 },
  { name: "Barrier No. 2, GT Road, Wah Cantt", lat: 33.7521, lon: 72.7689 },
  { name: "New City Phase 2, Wah", lat: 33.7488, lon: 72.7245 },
  { name: "Saddar Bazaar, Rawalpindi", lat: 33.5978, lon: 73.0518 },
  { name: "Committee Chowk, Rawalpindi", lat: 33.6114, lon: 73.0631 },
  { name: "Commercial Market, Satellite Town, Rawalpindi", lat: 33.6392, lon: 73.0715 },
  { name: "Chandni Chowk, Murree Road, Rawalpindi", lat: 33.6326, lon: 73.0772 },
  { name: "Chaklala Scheme III, Rawalpindi", lat: 33.5881, lon: 73.0956 },
  { name: "Raja Bazaar, Rawalpindi", lat: 33.6163, lon: 73.0537 },
  { name: "Pirwadhai Mor, Rawalpindi", lat: 33.6331, lon: 73.0211 },
];

export function haversineMeters(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function findDuplicateCase(category, latitude, longitude) {
  const candidates = db
    .prepare(
      `SELECT * FROM cases
       WHERE category = ? AND status != 'Confirmed'
       ORDER BY created_at DESC`
    )
    .all(category);

  let closest = null;
  let minDistance = Infinity;
  for (const row of candidates) {
    const dist = haversineMeters(latitude, longitude, row.latitude, row.longitude);
    if (dist <= DUPLICATE_RADIUS_METERS && dist < minDistance) {
      minDistance = dist;
      closest = { ...row, distanceMeters: Math.round(dist) };
    }
  }
  return closest;
}

export async function reverseGeocode(latitude, longitude) {
  let nearest = null;
  let minDist = Infinity;
  for (const lm of WAH_RAWALPINDI_LANDMARKS) {
    const dist = haversineMeters(latitude, longitude, lm.lat, lm.lon);
    if (dist < minDist) {
      minDist = dist;
      nearest = lm;
    }
  }

  if (nearest && minDist <= 5000) {
    if (minDist < 120) {
      return nearest.name;
    }
    const km = (minDist / 1000).toFixed(1);
    return `Near ${nearest.name} (~${km} km)`;
  }

  // Optional external reverse geocode for coordinates outside Wah/Rawalpindi
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2000);
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(
      latitude
    )}&lon=${encodeURIComponent(longitude)}`;
    const res = await fetch(url, {
      headers: { "User-Agent": "NayaShehrHackathonApp/1.0" },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (res.ok) {
      const data = await res.json();
      if (data?.display_name) {
        return data.display_name.split(",").slice(0, 3).join(",").trim();
      }
    }
  } catch {
    // Graceful offline fallback below
  }

  return `GPS ${latitude.toFixed(5)}, ${longitude.toFixed(5)}`;
}

export function getAuthorityForCategory(category) {
  return AUTHORITY_MAP[category] || AUTHORITY_MAP.other;
}

export function enforceFixType(category, severity, description = "", aiFixType = "authority") {
  const lower = `${category} ${description}`.toLowerCase();
  if (HAZARD_CATEGORIES.has(category)) return "authority";
  if (severity === "high" || severity === "critical") return "authority";
  if (HAZARD_KEYWORDS.some((kw) => lower.includes(kw))) return "authority";
  if (COMMUNITY_ELIGIBLE_CATEGORIES.has(category) && aiFixType === "community") {
    return "community";
  }
  return COMMUNITY_ELIGIBLE_CATEGORIES.has(category) && severity === "low"
    ? "community"
    : "authority";
}

export function getPresets() {
  return WAH_RAWALPINDI_LANDMARKS;
}
