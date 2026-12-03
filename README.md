# Raah — Career Clarity for Every Student

A free, single-page career guide for students in India. It helps students after **10th, 12th, diploma or degree** find the right course — with an interest quiz, a full course catalogue, free-certificate lists, an AI assistant, and honest guidance on earning, safety, studying abroad and low-cost study.

**Live site:** https://devrajai.github.io/raah/

---

## How it works (and why it keeps working)

The site is a **plain static site** — HTML, CSS and vanilla JavaScript. It has no backend and no server costs.

The AI content is generated **once**, in GitHub Actions, and saved as JSON files in the repo. The website then reads those JSON files.

```
GitHub Actions (runs once / weekly)
        │  uses GEMINI_API_KEY  ← secret, never in the browser
        ▼
data/generated/*.json   ← committed to the repo, permanent
        ▼
index.html + js/pari.js  ← reads the JSON, no API key needed
```

**Why this matters:** the API key is only used at generation time. Once the JSON exists, the site runs forever — if the key is removed, if the free tier ends, or if the plan becomes paid, the site keeps working exactly as it does now. It simply stops refreshing with new content until you run the workflow again.

## What's inside

| Section | What it does |
|---|---|
| **Find your path** | A 4-question quiz (level → interest → goal → time) that recommends 6 matching courses. |
| **Ask Pari** | An assistant that answers career questions from a saved knowledge base — offline, no key, instant. |
| **All courses** | 75+ courses, filterable by level and field. Click any card for a full guide. |
| **Free certificates & AI** | Free learning platforms plus a skill-by-skill table of free certificate courses. |
| **Student ID benefits** | What a college ID unlocks — software, cloud credits, travel, shopping, entertainment. |
| **Earn at 18** | Real ways to start earning as a student, and the skill each one needs. |
| **Communication** | Why it matters and a free daily practice plan. |
| **Life skills** | Ten skills every student needs, with a first step for each. |
| **For girls** | Safety checklist, India helplines, women-friendly fields and scholarships. |
| **Study abroad** | Country-wise cost and requirement comparison, plus scholarship leads. |
| **Low-cost study** | IGNOU, NIOS, open universities, ITI/polytechnic, PMKVY and scholarship routes. |

## Project structure

```
.
├── index.html                     # the site
├── css/
│   └── pari.css                   # styles for the assistant + course modal
├── js/
│   └── pari.js                    # local retrieval assistant + course detail modal
├── data/
│   ├── courses.json               # the 75 base courses (source of truth)
│   └── generated/                 # AI-generated content (committed, no key needed)
│       ├── courses.json           # enriched course guides
│       ├── pari-kb.json           # Pari's question & answer knowledge base
│       ├── extras.json            # study-abroad + free-certificate detail
│       └── meta.json              # generation timestamp + counts
├── scripts/
│   └── generate.mjs               # the generator (runs in Actions, uses the key)
├── .github/workflows/
│   └── generate.yml               # the workflow that runs the generator
├── docs/
│   └── jules-build-prompts.md     # 12 scoped build tasks for a coding agent
└── README.md
```

## Generating content

The workflow lives at `.github/workflows/generate.yml`.

**One-time setup**

1. Go to **Settings → Secrets and variables → Actions**.
2. Add a repository secret named `GEMINI_API_KEY` with your Gemini API key.
3. Optionally add a repository **variable** `GEMINI_MODEL` to force a specific model.
   If you leave it unset, the script asks the API which models exist and picks the best
   available one automatically — so retired model names never break the pipeline.

**Run it**

- **Actions → “Generate content with Gemini” → Run workflow**, or
- let the weekly schedule run it every Monday, or
- run locally:

```bash
GEMINI_API_KEY=your_key node scripts/generate.mjs
GEMINI_API_KEY=your_key node scripts/generate.mjs --only=courses --limit=5   # test run
node scripts/generate.mjs --dry-run                                          # no API call
```

The workflow commits the results to `data/generated/`. It is **resumable** — already-generated courses are skipped, so you can run it in small batches if you hit rate limits.

## Run the site locally

Because the site loads JSON with `fetch`, open it through a server, not `file://`:

```bash
python3 -m http.server 8000
# then open http://localhost:8000
```

## Deploy

Hosted on **GitHub Pages** from the `main` branch (repo root). Push to `main` and the site updates automatically.

## Roadmap

The full build plan lives in [`docs/jules-build-prompts.md`](docs/jules-build-prompts.md) — 12 scoped tasks covering the file split, data as JSON, quiz module, catalogue search and deep links, i18n, accessibility, SEO, CI and deployment.

Planned next:

- Multi-language support (Hindi first, then more Indian languages)
- Search and shareable filtered course lists
- Accounts and saved results (needs a backend)
- Mentor/senior directory

## Disclaimer

Course eligibility, fees, scholarships and study-abroad rules change often and vary by state and university. AI-generated content can be wrong or out of date. Raah shows students where to look and what to ask — it is not a final verdict. Always confirm on the official board, university or government website before deciding.

## Name

"Raah" (राह) means *path*. It is a working name and can be changed.
