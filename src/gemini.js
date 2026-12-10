import { GoogleGenAI } from "@google/genai";
import { CATEGORIES } from "./constants.js";

const MODEL = "gemini-4-hydrogen";
const REQUEST_TIMEOUT_MS = 40_000;

export class GeminiServiceError extends Error {
  constructor(message, statusCode = 503, code = "ai_unavailable") {
    super(message);
    this.name = "GeminiServiceError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

let cachedClient = null;
function getClient() {
  if (!process.env.GEMINI_API_KEY) {
    throw new GeminiServiceError(
      "GEMINI_API_KEY is not configured on the server.",
      500,
      "missing_api_key"
    );
  }
  if (!cachedClient) {
    cachedClient = new GoogleGenAI({
      httpOptions: { timeout: REQUEST_TIMEOUT_MS },
    });
  }
  return cachedClient;
}

const CIVIC_ANALYSIS_SCHEMA = {
  type: "object",
  properties: {
    is_civic_issue: {
      type: "boolean",
      description:
        "True ONLY if the photo clearly shows a real public/civic infrastructure, sanitation, waste, road, utility, or safety problem. False for selfies, indoor desks, pets, memes, food, or blank/unclear photos.",
    },
    rejection_reason: {
      type: "string",
      description:
        "If is_civic_issue is false, a brief friendly explanation of why the photo was rejected. Empty string if is_civic_issue is true.",
    },
    category: {
      type: "string",
      enum: CATEGORIES,
      description: "Best matching civic category from the enum.",
    },
    severity: {
      type: "string",
      enum: ["low", "medium", "high", "critical"],
      description: "Severity of the issue.",
    },
    fix_type: {
      type: "string",
      enum: ["authority", "community"],
      description:
        "Use 'community' ONLY for low-risk litter, garbage_pile, or graffiti. ALL hazards (exposed_wires, sewage, damaged_road, medical_waste, broken_glass, streetlight, water_leak) and high/critical issues MUST be 'authority'.",
    },
    description: {
      type: "string",
      description:
        "Objective 1-2 sentence visual description of what is seen in the image. NEVER invent street names, neighborhoods, cities, landmarks, or people's names.",
    },
    complaint_en: {
      type: "string",
      description:
        "Formal civic complaint in English addressed to 'Respected Sir/Madam'. Use the exact literal token [LOCATION] where the site address belongs. Do NOT invent any location or person name.",
    },
    complaint_ur: {
      type: "string",
      description:
        "Formal civic complaint in Urdu script addressed to 'جناب عالی'. Use the exact literal token [LOCATION] where the site address belongs. Do NOT invent any location or person name.",
    },
    safety_note: {
      type: "string",
      description: "Practical safety guidance for citizens or authorities.",
    },
    suggested_supplies: {
      type: "array",
      items: { type: "string" },
      description:
        "Recommended supplies for community cleanup, or ['Authority crew only — do not touch'] for hazards.",
    },
    confidence: {
      type: "number",
      description: "Model confidence between 0.0 and 1.0.",
    },
  },
  required: [
    "is_civic_issue",
    "rejection_reason",
    "category",
    "severity",
    "fix_type",
    "description",
    "complaint_en",
    "complaint_ur",
    "safety_note",
    "suggested_supplies",
    "confidence",
  ],
};

const BEFORE_AFTER_SCHEMA = {
  type: "object",
  properties: {
    same_location: {
      type: "boolean",
      description:
        "True if the after photo appears to show the same physical spot, wall, street, or surroundings as the before photo.",
    },
    issue_resolved: {
      type: "boolean",
      description:
        "True if the previously visible civic problem (litter, garbage, graffiti, pothole, etc.) has clearly been cleaned up or repaired in the after photo.",
    },
    confidence: {
      type: "number",
      description: "Confidence between 0.0 and 1.0.",
    },
    reason: {
      type: "string",
      description:
        "Short factual explanation comparing the two photos. Never invent location names or people names.",
    },
  },
  required: ["same_location", "issue_resolved", "confidence", "reason"],
};

async function runInteractionWithTimeout(params) {
  const ai = getClient();
  const maxAttempts = 2;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    let timer;
    try {
      const result = await Promise.race([
        ai.interactions.create(params),
        new Promise((_, reject) => {
          timer = setTimeout(
            () => reject(new GeminiServiceError("Gemini timed out. Please try again.", 504, "ai_timeout")),
            REQUEST_TIMEOUT_MS
          );
        }),
      ]);
      clearTimeout(timer);
      return result;
    } catch (err) {
      clearTimeout(timer);
      if (err instanceof GeminiServiceError) throw err;

      const status = err?.status || err?.statusCode;
      const isTransient = status === 503 || status === 429 || status === 500;
      if (isTransient && attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, 1200));
        continue;
      }

      if (status === 503 || status === 429) {
        throw new GeminiServiceError(
          "Gemini AI is experiencing temporary high demand. Please retry in a few seconds.",
          503,
          "ai_overloaded"
        );
      }

      throw new GeminiServiceError(
        `Gemini analysis failed: ${err?.message || "Unknown error"}`,
        502,
        "ai_error"
      );
    }
  }
}

export async function analyzeCivicPhoto(imageBase64, mimeType) {
  const interaction = await runInteractionWithTimeout({
    model: MODEL,
    system_instruction:
      "You are the Naya Shehr civic triage vision AI. Analyze only what is visibly present in the photo. " +
      "Reject non-civic photos (selfies, indoor items, pets, memes, blank images) by setting is_civic_issue=false. " +
      "CRITICAL RULES: " +
      "1) NEVER invent street names, cities, sectors, landmarks, or person names. Use the literal token [LOCATION] in complaint_en and complaint_ur. " +
      "2) Hazards (exposed_wires, sewage, damaged_road, medical_waste, broken_glass) and high/critical issues MUST have fix_type='authority'. " +
      "3) Only low-risk litter, garbage_pile, or graffiti can have fix_type='community'.",
    input: [
      {
        type: "text",
        text: "Inspect this photo, determine whether it depicts a real public civic issue, and produce the structured report JSON.",
      },
      {
        type: "image",
        data: imageBase64,
        mime_type: mimeType,
      },
    ],
    generation_config: { temperature: 0.2 },
    response_format: {
      type: "text",
      mime_type: "application/json",
      schema: CIVIC_ANALYSIS_SCHEMA,
    },
  });

  if (!interaction?.output_text) {
    throw new GeminiServiceError("Gemini returned an empty response.", 502, "empty_response");
  }

  let parsed;
  try {
    parsed = JSON.parse(interaction.output_text);
  } catch {
    throw new GeminiServiceError("Gemini returned malformed JSON.", 502, "invalid_json");
  }

  parsed.confidence = Math.max(0, Math.min(1, Number(parsed.confidence ?? 0.5)));
  return parsed;
}

export async function verifyBeforeAfterPhotos({
  beforeBase64,
  beforeMime,
  afterBase64,
  afterMime,
  caseDescription,
}) {
  const interaction = await runInteractionWithTimeout({
    model: MODEL,
    system_instruction:
      "You are the Naya Shehr before/after civic resolution verifier. Compare Photo 1 (BEFORE) and Photo 2 (AFTER). " +
      "Check whether both photos appear to depict the same physical spot and whether the reported issue is genuinely resolved. " +
      "If lighting/angle makes it unclear, lower confidence below 0.65. NEVER invent locations or names.",
    input: [
      {
        type: "text",
        text: `Reported civic issue: ${caseDescription}\nCompare Photo 1 (Before) and Photo 2 (After) and return structured verification JSON.`,
      },
      {
        type: "image",
        data: beforeBase64,
        mime_type: beforeMime,
      },
      {
        type: "image",
        data: afterBase64,
        mime_type: afterMime,
      },
    ],
    generation_config: { temperature: 0.1 },
    response_format: {
      type: "text",
      mime_type: "application/json",
      schema: BEFORE_AFTER_SCHEMA,
    },
  });

  if (!interaction?.output_text) {
    throw new GeminiServiceError("Gemini returned an empty verification response.", 502, "empty_response");
  }

  let parsed;
  try {
    parsed = JSON.parse(interaction.output_text);
  } catch {
    throw new GeminiServiceError("Gemini returned malformed verification JSON.", 502, "invalid_json");
  }

  parsed.confidence = Math.max(0, Math.min(1, Number(parsed.confidence ?? 0.5)));
  return parsed;
}
