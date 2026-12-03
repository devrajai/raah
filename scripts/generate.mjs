#!/usr/bin/env node
/**
 * Raah content generator.
 *
 * Calls the Gemini API ONCE (or a few times) and writes the results to
 * data/generated/*.json. The website then reads those JSON files and never
 * calls the API at runtime — so the site keeps working forever, with or
 * without a key, and with or without a paid plan.
 *
 * Usage:
 *   GEMINI_API_KEY=xxx node scripts/generate.mjs
 *   GEMINI_API_KEY=xxx node scripts/generate.mjs --only=courses --limit=10
 *   GEMINI_API_KEY=xxx node scripts/generate.mjs --force      # regenerate everything
 *   node scripts/generate.mjs --dry-run                       # no API call, just plan
 *
 * Env:
 *   GEMINI_API_KEY   required (never written to disk or logs)
 *   GEMINI_MODEL     optional override. If unset, the best available model
 *                    is discovered automatically from the API.
 */

import fs from "node:fs/promises";
import path from "node:path";

const ROOT = path.resolve(process.cwd());
const DATA_DIR = path.join(ROOT, "data");
const OUT_DIR = path.join(DATA_DIR, "generated");

const API_KEY = process.env.GEMINI_API_KEY || "";
const ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/models";

// Model names get retired often (e.g. gemini-2.5-flash was closed to new users).
// We never hardcode one: we ask the API which models exist and pick the best.
const PREFERRED_MODELS = [
  "gemini-3.5-flash-lite", "gemini-3.5-flash",
  "gemini-3-flash-lite", "gemini-3-flash",
  "gemini-2.5-flash-lite", "gemini-2.5-flash",
  "gemini-2.0-flash-lite", "gemini-2.0-flash",
  "gemini-1.5-flash",
];

let RESOLVED_MODEL = null;
let MODEL_SWITCHES = 0;

async function resolveModel() {
  if (RESOLVED_MODEL) return RESOLVED_MODEL;

  // Explicit override wins.
  if (process.env.GEMINI_MODEL) {
    RESOLVED_MODEL = process.env.GEMINI_MODEL;
    log(`model: ${RESOLVED_MODEL} (from GEMINI_MODEL)`);
    return RESOLVED_MODEL;
  }

  try {
    const res = await fetch(`${ENDPOINT}?key=${encodeURIComponent(API_KEY)}&pageSize=200`);
    if (res.ok) {
      const data = await res.json();
      const names = (data.models || [])
        .filter((m) => (m.supportedGenerationMethods || []).includes("generateContent"))
        .map((m) => String(m.name).replace(/^models\//, ""));

      for (const p of PREFERRED_MODELS) {
        if (names.includes(p)) {
          RESOLVED_MODEL = p;
          log(`model: ${p} (auto-selected from ${names.length} available)`);
          return p;
        }
      }
      const fallback = names.find((n) => /flash/i.test(n)) || names[0];
      if (fallback) {
        RESOLVED_MODEL = fallback;
        log(`model: ${fallback} (fallback — no preferred model matched)`);
        return fallback;
      }
    } else {
      log(`  ! could not list models (HTTP ${res.status})`);
    }
  } catch (e) {
    log(`  ! model discovery failed: ${e.message}`);
  }

  RESOLVED_MODEL = "gemini-3.5-flash-lite";
  log(`model: ${RESOLVED_MODEL} (default)`);
  return RESOLVED_MODEL;
}

const args = process.argv.slice(2);
const has = (f) => args.includes(f);
const val = (f, d) => {
  const a = args.find((x) => x.startsWith(f + "="));
  return a ? a.split("=").slice(1).join("=") : d;
};

const DRY = has("--dry-run");
const FORCE = has("--force");
const ONLY = val("--only", "all");          // all | courses | faq | extras
const LIMIT = parseInt(val("--limit", "0"), 10) || 0;
const BATCH = parseInt(val("--batch", "5"), 10) || 5;
const CONCURRENCY = parseInt(val("--concurrency", "2"), 10) || 2;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

/* ------------------------------------------------------------------ */
/* Gemini call                                                         */
/* ------------------------------------------------------------------ */

const SAFETY_SETTINGS = [
  "HARM_CATEGORY_HARASSMENT",
  "HARM_CATEGORY_HATE_SPEECH",
  "HARM_CATEGORY_SEXUALLY_EXPLICIT",
  "HARM_CATEGORY_DANGEROUS_CONTENT",
].map((c) => ({ category: c, threshold: "BLOCK_ONLY_HIGH" }));

// The API rejects different optional fields on different model versions
// (a 400 INVALID_ARGUMENT with no useful message). So we try progressively
// simpler request shapes until one is accepted, then remember what worked.
let WORKING_VARIANT = null;

function buildBody(prompt, schema, variant) {
  const gc = { temperature: 0.4, topP: 0.9, maxOutputTokens: 8192 };
  let text = prompt;

  if (variant.schema && schema) {
    gc.responseMimeType = "application/json";
    gc.responseSchema = schema;
  } else if (schema) {
    text =
      prompt +
      "\n\nRespond with ONLY a JSON object (no markdown fences, no commentary) that matches this JSON Schema:\n" +
      JSON.stringify(schema);
  }

  if (variant.thinking) gc.thinkingConfig = { thinkingBudget: 0 };

  const body = {
    contents: [{ role: "user", parts: [{ text }] }],
    generationConfig: gc,
  };
  if (variant.safety) body.safetySettings = SAFETY_SETTINGS;
  return body;
}

function parseLoose(text) {
  let t = String(text).trim();
  t = t.replace(/^```(?:json)?/i, "").replace(/```$/i, "").trim();
  try {
    return JSON.parse(t);
  } catch (e) {
    /* fall through */
  }
  const a = t.indexOf("{");
  const b = t.lastIndexOf("}");
  if (a > -1 && b > a) return JSON.parse(t.slice(a, b + 1));
  throw new Error("Could not parse JSON from model output");
}

async function callGemini(prompt, schema, { retries = 4 } = {}) {
  if (DRY) return null;
  if (!API_KEY) throw new Error("GEMINI_API_KEY is not set");

  const isThinkingModel = /2\.5|3\./.test(await resolveModel());

  const ladder = [
    { thinking: isThinkingModel, safety: true, schema: true },
    { thinking: false, safety: true, schema: true },
    { thinking: false, safety: false, schema: true },
    { thinking: false, safety: false, schema: false },
  ];

  let variants = ladder;
  if (WORKING_VARIANT) {
    const match = ladder.find(
      (v) =>
        v.thinking === WORKING_VARIANT.thinking &&
        v.safety === WORKING_VARIANT.safety &&
        v.schema === WORKING_VARIANT.schema
    );
    if (match) variants = [match];
  }

  let lastErr = null;

  for (let attempt = 0; attempt <= retries; attempt++) {
    const variant = variants[Math.min(attempt, variants.length - 1)];
    const body = buildBody(prompt, schema, variant);

    try {
      const model = await resolveModel();
      const res = await fetch(
        `${ENDPOINT}/${model}:generateContent?key=${encodeURIComponent(API_KEY)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      );

      if (res.status === 429 || res.status >= 500) {
        const wait = Math.min(60000, 2000 * Math.pow(2, attempt));
        log(`  ! HTTP ${res.status}, retrying in ${wait / 1000}s`);
        await sleep(wait);
        continue;
      }

      if (!res.ok) {
        const txt = await res.text();
        lastErr = new Error(`Gemini HTTP ${res.status}: ${txt.slice(0, 300)}`);

        if (res.status === 404 && MODEL_SWITCHES < 3) {
          MODEL_SWITCHES++;
          log("  ! model unavailable, re-discovering a working model");
          RESOLVED_MODEL = null;
          continue;
        }

        if (res.status === 400) {
          log(
            `  ! 400 with thinking=${variant.thinking} safety=${variant.safety} schema=${variant.schema} — trying a simpler request`
          );
          log(`    server said: ${txt.replace(/\s+/g, " ").slice(0, 240)}`);
          continue;
        }

        throw lastErr;
      }

      const json = await res.json();
      const text = json?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!text) {
        const reason = json?.candidates?.[0]?.finishReason || "empty response";
        throw new Error(`No content from Gemini (${reason})`);
      }
      if (json?.candidates?.[0]?.finishReason === "MAX_TOKENS") {
        log("  ! output hit MAX_TOKENS — the batch may be too large");
      }

      const parsed = parseLoose(text);
      WORKING_VARIANT = variant;
      if (attempt > 0) {
        log(`  + accepted with thinking=${variant.thinking} safety=${variant.safety} schema=${variant.schema}`);
      }
      return parsed;
    } catch (err) {
      lastErr = err;
      if (attempt === retries) throw err;
      const wait = Math.min(30000, 1500 * Math.pow(2, attempt));
      log(`  ! ${err.message} — retry ${attempt + 1}/${retries} in ${wait / 1000}s`);
      await sleep(wait);
    }
  }

  throw lastErr || new Error("Gemini call failed after retries");
}

/* ------------------------------------------------------------------ */
/* Schemas                                                             */
/* ------------------------------------------------------------------ */

const STR = { type: "STRING" };
const STR_ARR = { type: "ARRAY", items: STR };

const COURSE_SCHEMA = {
  type: "OBJECT",
  properties: {
    courses: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          id: STR,
          summary: STR,
          whatYouStudy: STR_ARR,
          dayInLife: STR,
          salary: {
            type: "OBJECT",
            properties: { entry: STR, mid: STR, senior: STR },
            required: ["entry", "mid", "senior"],
          },
          entranceExams: STR_ARR,
          topColleges: STR_ARR,
          skills: STR_ARR,
          pros: STR_ARR,
          cons: STR_ARR,
          misconceptions: STR_ARR,
          nextSteps: STR_ARR,
        },
        required: [
          "id", "summary", "whatYouStudy", "dayInLife", "salary",
          "entranceExams", "topColleges", "skills", "pros", "cons",
          "misconceptions", "nextSteps",
        ],
      },
    },
  },
  required: ["courses"],
};

const FAQ_SCHEMA = {
  type: "OBJECT",
  properties: {
    questions: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: { q: STR, a: STR, tags: STR_ARR, category: STR },
        required: ["q", "a", "tags", "category"],
      },
    },
  },
  required: ["questions"],
};

const EXTRAS_SCHEMA = {
  type: "OBJECT",
  properties: {
    abroad: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          country: STR, bestFor: STR, tuition: STR, living: STR,
          requirements: STR_ARR, scholarships: STR_ARR, watchOut: STR,
        },
        required: ["country", "bestFor", "tuition", "living", "requirements", "scholarships", "watchOut"],
      },
    },
    freeCertificates: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: { skill: STR, provider: STR, certificate: STR, note: STR },
        required: ["skill", "provider", "certificate", "note"],
      },
    },
  },
  required: ["abroad", "freeCertificates"],
};

/* ------------------------------------------------------------------ */
/* Prompts                                                             */
/* ------------------------------------------------------------------ */

const BASE_RULES = `
You are writing content for "Raah", a free career-guidance website for students in India.
Rules:
- Write for an 18-year-old in a small Indian town. Simple, clear English. No hype, no marketing tone.
- Be honest. Include the hard parts, not just the good parts.
- Be India-specific: use Indian course names, Indian entrance exams, and INR salary ranges.
- NEVER invent specific numbers you are unsure about. If you are not confident about a salary figure
  or a college name, give a realistic range or return an empty array instead of guessing.
- Do not mention that you are an AI.
- Output must match the provided JSON schema exactly.
`.trim();

function coursePrompt(batch) {
  const list = batch
    .map(
      (c) =>
        `- id: "${c.id}" | name: "${c.name}" | level: ${c.levels.join("/")} | field: ${c.category} | duration: ${c.duration} | eligibility: ${c.eligibility} | typical jobs: ${c.jobs.join(", ")}`
    )
    .join("\n");

  return `${BASE_RULES}

Write detailed, honest career guides for these courses:

${list}

For each course return:
- id: exactly the id given above
- summary: 2-3 sentences on what this course really is and who it suits.
- whatYouStudy: 4-6 short bullet points on what students actually study.
- dayInLife: 2-3 sentences describing a realistic working day after this course.
- salary: realistic starting / mid-career / senior monthly or annual range in INR for India. Use text ranges like "₹25,000–₹40,000 per month".
- entranceExams: the real entrance exams in India, or an empty array if admission is direct.
- topColleges: only 3-5 institutions you are genuinely confident about, otherwise an empty array.
- skills: 4-6 skills that actually matter in this field.
- pros: 3-4 genuine advantages.
- cons: 3-4 genuine drawbacks or risks.
- misconceptions: 2-3 things students commonly get wrong about this course.
- nextSteps: 3-4 concrete things a student should do next.

Return one object per course, in the same order.`;
}

function faqPrompt(category, label) {
  return `${BASE_RULES}

Write 12 frequently asked questions that Indian students actually ask about the "${label}" field
(category key: "${category}").

Cover things like: what can I do with this course, is it worth it, what if I failed, what salary is realistic,
can I switch fields, what should I learn alongside, what do colleges not tell you, what about girls' safety
and hostels, what are the government job options, and what are the risks.

For each question return:
- q: the question, phrased the way a student would actually ask it (plain, direct).
- a: a clear, honest answer in 3-6 sentences. Practical and specific to India.
- tags: 3-6 lowercase keywords for search.
- category: "${category}"

Do not repeat the same question twice.`;
}

function extrasPrompt() {
  return `${BASE_RULES}

Produce two reference lists for Indian students.

1. "abroad": 8 countries Indian students commonly study in. For each: country, bestFor (what it is genuinely
   best for), tuition (realistic range for an Indian student, with currency), living (realistic yearly living cost),
   requirements (array of 3-5 things they need: exams, funds, visa etc.), scholarships (array of 2-4 real named
   scholarships), watchOut (one honest warning about that country).

2. "freeCertificates": 20 skills a student can learn free online with a real certificate.
   For each: skill, provider (real platform names), certificate ("Free", "Paid exam", "Free audit" etc.),
   note (one short line on what it is good for).`;
}

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

async function readJson(file, fallback) {
  try {
    return JSON.parse(await fs.readFile(file, "utf8"));
  } catch {
    return fallback;
  }
}

async function writeJson(file, data) {
  if (DRY) return; // never write files during a dry run
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, JSON.stringify(data, null, 2) + "\n", "utf8");
}

async function pool(items, limit, worker) {
  const out = [];
  let i = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) {
      const idx = i++;
      out[idx] = await worker(items[idx], idx);
    }
  });
  await Promise.all(runners);
  return out;
}

/* ------------------------------------------------------------------ */
/* Main                                                                */
/* ------------------------------------------------------------------ */

async function main() {
  log(`Raah generator — model=auto only=${ONLY} batch=${BATCH} dryRun=${DRY}`);

  await fs.mkdir(OUT_DIR, { recursive: true });

  const courses = await readJson(path.join(DATA_DIR, "courses.json"), []);
  if (!courses.length) throw new Error("data/courses.json is missing or empty");

  const coursesOutFile = path.join(OUT_DIR, "courses.json");
  const faqOutFile = path.join(OUT_DIR, "pari-kb.json");
  const extrasOutFile = path.join(OUT_DIR, "extras.json");
  const metaFile = path.join(OUT_DIR, "meta.json");

  /* ---------------- courses ---------------- */
  if (ONLY === "all" || ONLY === "courses") {
    const existing = FORCE ? [] : await readJson(coursesOutFile, []);
    const done = new Set(existing.map((c) => c.id));
    let todo = courses.filter((c) => !done.has(c.id));
    if (LIMIT) todo = todo.slice(0, LIMIT);

    log(`courses: ${done.size} cached, ${todo.length} to generate`);

    if (todo.length) {
      const batches = [];
      for (let i = 0; i < todo.length; i += BATCH) batches.push(todo.slice(i, i + BATCH));

      const results = await pool(batches, CONCURRENCY, async (batch, idx) => {
        log(`  course batch ${idx + 1}/${batches.length} (${batch.length} courses)`);
        const res = await callGemini(coursePrompt(batch), COURSE_SCHEMA);
        return res?.courses || [];
      });

      const merged = [...existing];
      for (const list of results) {
        for (const c of list) {
          if (!c || !c.id) continue;
          const src = courses.find((x) => x.id === c.id);
          if (!src) continue;
          merged.push({
            ...c,
            name: src.name,
            levels: src.levels,
            category: src.category,
            duration: src.duration,
            eligibility: src.eligibility,
            jobs: src.jobs,
            goals: src.goals,
            aiGenerated: true,
          });
        }
      }
      // de-dupe by id, keep last
      const byId = new Map(merged.map((c) => [c.id, c]));
      const final = [...byId.values()].sort(
        (a, b) => courses.findIndex((x) => x.id === a.id) - courses.findIndex((x) => x.id === b.id)
      );
      await writeJson(coursesOutFile, final);
      log(`  wrote ${final.length} enriched courses`);
    }
  }

  /* ---------------- FAQ / Pari knowledge base ---------------- */
  if (ONLY === "all" || ONLY === "faq") {
    const existing = FORCE ? [] : await readJson(faqOutFile, []);
    if (existing.length && !FORCE) {
      log(`faq: ${existing.length} already cached, skipping (use --force to redo)`);
    } else {
      const cats = [
        ["medical", "Medical & Health"],
        ["bio", "Bio & Science"],
        ["engineering", "Engineering"],
        ["tech", "Computer & Tech"],
        ["commerce", "Commerce & Business"],
        ["arts", "Arts, Design & Law"],
        ["education", "Education & Teaching"],
        ["defence", "Defence & Uniformed Services"],
        ["vocational", "Skill & Vocational"],
        ["open", "Second Chance & Open Schooling"],
      ];

      log(`faq: generating for ${cats.length} categories`);
      const all = [];
      await pool(cats, CONCURRENCY, async ([key, label], idx) => {
        log(`  faq ${idx + 1}/${cats.length}: ${label}`);
        const res = await callGemini(faqPrompt(key, label), FAQ_SCHEMA);
        for (const item of res?.questions || []) {
          all.push({
            id: `${key}-${all.length + 1}`,
            q: item.q,
            a: item.a,
            tags: (item.tags || []).map((t) => String(t).toLowerCase()),
            category: key,
            aiGenerated: true,
          });
        }
        return null;
      });

      if (all.length) {
        await writeJson(faqOutFile, all);
        log(`  wrote ${all.length} Q&As`);
      }
    }
  }

  /* ---------------- extras: abroad + free certificates ---------------- */
  if (ONLY === "all" || ONLY === "extras") {
    const existing = FORCE ? null : await readJson(extrasOutFile, null);
    if (existing && !FORCE) {
      log("extras: already cached, skipping (use --force to redo)");
    } else {
      log("extras: generating abroad + free-certificate data");
      const res = await callGemini(extrasPrompt(), EXTRAS_SCHEMA);
      if (res) {
        await writeJson(extrasOutFile, { ...res, aiGenerated: true });
        log(`  wrote ${res.abroad?.length || 0} countries, ${res.freeCertificates?.length || 0} certificates`);
      }
    }
  }

  /* ---------------- meta ---------------- */
  const meta = {
    model: await resolveModel(),
    generatedAt: new Date().toISOString(),
    counts: {
      courses: (await readJson(coursesOutFile, [])).length,
      faq: (await readJson(faqOutFile, [])).length,
    },
  };
  await writeJson(metaFile, meta);
  log(`done — ${meta.counts.courses} courses, ${meta.counts.faq} Q&As`);
}

main().catch((err) => {
  console.error("Generator failed:", err.message);
  process.exit(1);
});
