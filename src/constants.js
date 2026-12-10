export const CASE_STATUSES = [
  "Reported",
  "Verified",
  "Sent",
  "Acknowledged",
  "Resolved",
  "Confirmed",
];

export const CATEGORIES = [
  "litter",
  "garbage_pile",
  "graffiti",
  "damaged_road",
  "exposed_wires",
  "sewage",
  "medical_waste",
  "broken_glass",
  "streetlight",
  "water_leak",
  "other",
];

// Hazards MUST always go to authorities, never to community volunteers.
export const HAZARD_CATEGORIES = new Set([
  "exposed_wires",
  "sewage",
  "damaged_road",
  "medical_waste",
  "broken_glass",
]);

export const HAZARD_KEYWORDS = [
  "exposed wire",
  "live wire",
  "electric",
  "transformer",
  "sewage",
  "manhole",
  "open drain",
  "pothole",
  "collapsed road",
  "damaged road",
  "medical waste",
  "syringe",
  "biohazard",
  "broken glass",
  "shards",
];

export const COMMUNITY_ELIGIBLE_CATEGORIES = new Set([
  "litter",
  "garbage_pile",
  "graffiti",
]);

export const AUTHORITY_MAP = {
  litter: {
    name: "Tehsil Municipal Administration (TMA) / RWMC",
    email: "complaints@rwmc.gop.pk",
  },
  garbage_pile: {
    name: "Rawalpindi Waste Management Company (RWMC)",
    email: "helpline@rwmc.gop.pk",
  },
  graffiti: {
    name: "Cantonment Board Wah — Municipal Enforcement",
    email: "info@cbwah.gov.pk",
  },
  damaged_road: {
    name: "Cantonment Engineering Wing / Rawalpindi Development Authority",
    email: "engineering@rda.gop.pk",
  },
  exposed_wires: {
    name: "IESCO (Islamabad Electric Supply Company) Emergency",
    email: "complaints@iesco.com.pk",
  },
  sewage: {
    name: "WASA Rawalpindi / Cantonment Sanitation",
    email: "complaints@wasarwp.gop.pk",
  },
  medical_waste: {
    name: "District Health Authority & EPA Punjab",
    email: "epa.rawalpindi@punjab.gov.pk",
  },
  broken_glass: {
    name: "Cantonment Board Sanitation & TMA",
    email: "sanitation@cbwah.gov.pk",
  },
  streetlight: {
    name: "Cantonment Board Electrical / IESCO Streetlight Wing",
    email: "electrical@cbwah.gov.pk",
  },
  water_leak: {
    name: "WASA Rawalpindi / Cantonment Water Supply",
    email: "water@wasarwp.gop.pk",
  },
  other: {
    name: "District Civic Helpline (DC Office Rawalpindi)",
    email: "dcrwp@punjab.gov.pk",
  },
};

export const LEVELS = [
  { level: 1, name: "Mohalla Watcher", minPoints: 0 },
  { level: 2, name: "Street Scout", minPoints: 50 },
  { level: 3, name: "Civic Guardian", minPoints: 150 },
  { level: 4, name: "Shehr Champion", minPoints: 300 },
  { level: 5, name: "Naya Shehr Legend", minPoints: 550 },
];

export const BADGE_DEFINITIONS = {
  first_report: {
    code: "first_report",
    name: "First Eye",
    icon: "📸",
    description: "Submitted your first verified civic report",
  },
  eagle_eye: {
    code: "eagle_eye",
    name: "Eagle Eye",
    icon: "🦅",
    description: "Confirmed 3+ active cases on the ground",
  },
  fixer: {
    code: "fixer",
    name: "Problem Solver",
    icon: "✅",
    description: "Verified a resolved civic case with an after-photo",
  },
  community_hero: {
    code: "community_hero",
    name: "Safai Hero",
    icon: "🧹",
    description: "Organized or joined a community cleanup drive",
  },
  verified_cleaner: {
    code: "verified_cleaner",
    name: "Clean Squad",
    icon: "🌟",
    description: "Completed a Gemini-verified cleanup drive",
  },
  shehr_star: {
    code: "shehr_star",
    name: "Shehr Star",
    icon: "🏆",
    description: "Earned 150+ verified civic points",
  },
};

export const DAILY_REPORT_LIMIT = 5;
export const DUPLICATE_RADIUS_METERS = 50;
export const CONFIDENCE_THRESHOLD = 0.68;

export const POINTS = {
  NEW_CASE: 20,
  DUPLICATE_REPORT: 5,
  STILL_THERE_CONFIRM: 5,
  RESOLUTION_VERIFIER: 40,
  RESOLUTION_FOLLOW_THROUGH: 15,
  ORGANIZE_DRIVE: 10,
  COMPLETE_DRIVE_ORGANIZER: 35,
  COMPLETE_DRIVE_VOLUNTEER: 25,
};
