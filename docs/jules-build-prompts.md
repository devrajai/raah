# Raah — Jules Build Prompts

Copy-paste these into Jules, **one task at a time**. Do the brief first, then tasks 1 → 12 in order.
After each task: review the PR, test it, merge, then start the next one.

---

## HOW TO USE

1. Paste **THE PROJECT BRIEF** as your first Jules task (it sets up context, or paste it as the top of Task 1).
2. Then run **Task 1**, review the PR, merge.
3. Then **Task 2**, and so on. One task = one PR.
4. If a PR looks wrong, reply in the same Jules session: "That broke X. Please fix Y and re-run the tests listed in the task."

---

## THE PROJECT BRIEF (paste this first)

```
Project: "Raah" — a free career-guidance website for students in India.

What it does: helps students after 10th / 12th / diploma / degree find the right course.
Core features:
- A 4-question interest quiz that recommends courses.
- A filterable course catalogue (~75 courses).
- A free-certificate course list.
- A student-ID benefits list.
- A "mandatory life skills" section.
- An "earn at 18" section.
- A girls' safety & opportunity section.
- A study-abroad section and a low-cost-study section.

Current state: a single self-contained HTML file named raah-career-platform.html
with inline CSS and vanilla JavaScript, including an in-file JS course dataset.

Tech constraints (strict):
- Plain static site: HTML, CSS, vanilla JavaScript only.
- No frameworks (no React/Vue/Next), no build step, no runtime npm dependencies.
- Must work by opening index.html directly, and be deployable to GitHub Pages.

Design (keep this look):
- Warm cream background, terracotta accent, deep-green/amber/blue support colours.
- Fonts: Fraunces (headings) + Plus Jakarta Sans (body) + Azeret Mono (labels).
- Light and dark mode via prefers-color-scheme.
- Responsive, mobile-first.

Rules for every task:
- Do not break existing sections or the existing quiz/filter behaviour.
- Keep both light and dark themes working.
- Keep it accessible: semantic HTML, keyboard-usable, focus states, alt text on images.
- Keep it fast: no heavy libraries.
- ASCII filenames only.
- Write clear commit messages and a short PR description: what changed, and how to test it.

Definition of done for every PR:
- Site opens with zero console errors.
- Quiz still produces recommendations; catalogue filters still work.
- No horizontal overflow at 320px and 1440px viewport widths.
```

---

## TASK 1 — Set up the project structure and split the single file

```
Refactor the repo into a clean static-site structure, without changing the design or behaviour.

Create this structure:
- index.html            (the page)
- css/styles.css        (all CSS moved out of index.html)
- js/quiz.js            (quiz logic)
- js/catalogue.js       (course catalogue + filters)
- js/main.js            (small shared helpers)
- data/courses.json     (the course dataset as JSON)
- assets/               (images, favicon)
- README.md             (what the project is + how to run it locally)
- .gitignore

Rules:
- Move all inline CSS into css/styles.css and all inline JS into the js/ files.
- Move the course dataset out of the JS into data/courses.json.
- Keep index.html linking to the external files (no inline <style> or <script> blocks).
- Keep the visual design identical — same colours, fonts, spacing, animations.
- Add a README that explains the folder layout and says: "open index.html in a browser to run".

Do not change any content or behaviour yet — this task is only the file split.

How to test: open index.html; confirm the page looks identical, the quiz works,
the course catalogue filters work, and the console has no errors.
```

---

## TASK 2 — Load the course data from JSON

```
Make the course catalogue read its data from data/courses.json instead of a hardcoded array.

- Keep the same JSON shape already used: name, level(s), category, years, duration,
  eligibility, jobs[], goals[].
- Load the JSON with fetch() in js/catalogue.js and render the grid from it.
- Show a friendly loading state and a clear error message if the JSON fails to load.
- Keep the existing level + field filters working exactly as before.

Note: fetch() needs the site served over http (e.g. `python3 -m http.server`) —
update the README to mention this for local testing.

How to test: serve the folder locally, open the site, confirm all ~75 courses render
and every filter chip still works.
```

---

## TASK 3 — Rebuild the quiz as a reusable module

```
Turn the quiz into a clean, reusable module in js/quiz.js.

Requirements:
- Questions and options live in a data array at the top of the file (easy to edit).
- Step-by-step flow with a progress bar and a step counter.
- "Back" button, "Next" button (disabled until an option is chosen), and "Start again".
- Keyboard support: options are buttons, Enter/Space select them, focus is visible.
- On finish, recommend the top 6 courses by the existing scoring logic
  (interest match, goal match, duration fit).
- Show the user's four answers as pills above the recommendations.
- Add a "Copy my result" button that copies a plain-text summary to the clipboard.
- Keep the scoring logic in a single clearly-named function so it can be tuned later.

How to test: complete the quiz for at least 3 different answer sets and confirm the
recommendations change sensibly and match the student's interest.
```

---

## TASK 4 — Course catalogue: search, deep links, empty state

```
Improve the course catalogue in js/catalogue.js.

Add:
- A search box that filters by course name, job or eligibility (case-insensitive).
- Keep the existing level and field filter chips, and combine all three filters together.
- A "Clear filters" button.
- A result count line ("X courses shown") that updates live.
- A friendly empty state ("No courses match. Try clearing a filter.") when nothing matches.
- Deep links: when filters change, update the URL query string (e.g. ?level=12&field=medical),
  and on page load read the query string and apply those filters. This lets users share a filtered list.
- Each course card gets a stable id/anchor so it can be linked directly.

How to test: type a search, change filters, reload the page and confirm the filters persist
from the URL. Confirm the empty state appears for a nonsense search.
```

---

## TASK 5 — Make the free-certificate list and student-ID list data-driven

```
Move the free-certificate course list and the student-ID benefits list into JSON,
and render them from data.

- Create data/free-certs.json  (fields: skill, provider, certificateType, category, link)
- Create data/student-id.json  (fields: category, title, items[], howToClaim)
- Render both as tables/cards from the JSON, in js/main.js or a new js/resources.js.
- Keep the existing visual design.
- Add a small category filter to the free-certificate table (e.g. Computer, Coding, AI,
  Design, Marketing, Finance, Language, Soft skills).
- Add a "search this list" box to the free-certificate table.

How to test: confirm all rows render, filters work, and adding a new row to the JSON
makes it appear on the page without touching any HTML.
```

---

## TASK 6 — Add the missing content sections as data

```
Add two content sections that are currently thin, rendered from JSON:

1. "Earn at 18" — data/earn-at-18.json
   fields: title, whatItIs, skillNeeded, howToStart, safetyNote.
   Render as cards, keep the "never pay to get a job" warning.

2. "Mandatory life skills" — data/life-skills.json
   fields: number, title, why, howToStart.
   Render the 10 skills as numbered cards with a "Start:" line each.

Keep the existing design and section ordering. Do not remove the communication,
girls' safety, abroad or low-cost-study sections.

How to test: both sections render from JSON; adding a new skill card requires only
a JSON edit.
```

---

## TASK 7 — Accessibility and performance pass

```
Do an accessibility and performance pass across the whole site. Do not change the design.

Accessibility:
- Ensure every interactive element is a real button or link, reachable by Tab, with a visible focus ring.
- Add aria-labels where an icon or short label is ambiguous.
- Check heading order (one h1, then h2 per section, h3 inside).
- Ensure colour contrast meets WCAG AA in BOTH light and dark mode; adjust only if needed.
- Add prefers-reduced-motion support for all animations (already partly present — verify).
- Add a "Skip to content" link.

Performance:
- Defer or move scripts to the end of body.
- Lazy-load anything heavy; keep images optimised and give them width/height.
- Ensure no layout shift on load.

How to test: Tab through the entire page and confirm you can reach and use every control;
run Lighthouse and report the Accessibility and Performance scores in the PR description.
```

---

## TASK 8 — Add multi-language support (start with English + Hindi)

```
Add a language switcher and i18n support so the site can be shown in multiple Indian languages.

- Create data/i18n/en.json and data/i18n/hi.json with all UI strings and section text.
- Create data/i18n/courses.hi.json (and keep courses.json for English) for course names/jobs.
- Add a language dropdown in the top bar; persist the choice in localStorage.
- Default to English; switch all visible text when the language changes.
- Add a lang attribute on <html> that updates with the language.
- Structure it so adding a new language later only needs a new JSON file.

Keep the design identical. Hindi text must be in Devanagari.

How to test: switch to Hindi, confirm the whole page (nav, sections, quiz, course cards)
shows Hindi, and the choice survives a page reload.
```

---

## TASK 9 — Wire up the community CTA and a feedback form

```
Replace the placeholder "Join the community" links with real, configurable destinations,
and add a simple feedback mechanism.

- Create js/config.js holding: telegramLink, whatsappLink, contactEmail, siteName.
  Use a clear placeholder value and a comment telling the owner where to edit it.
- All "Join" buttons read from this config.
- Add a small "Was this helpful?" widget at the end of the quiz result and at the bottom
  of the page: two buttons (Yes / No) that open a prefilled mailto: or a Google Form link
  from config.js. No backend.
- Add a "Report a wrong course detail" link on each course card that opens the same
  feedback route with the course name prefilled.

How to test: change the placeholder in config.js and confirm every link updates;
click Yes/No and confirm the feedback route opens with sensible prefilled text.
```

---

## TASK 10 — SEO, metadata, favicon, sitemap

```
Add proper metadata and SEO basics.

- Add a descriptive <title> and <meta name="description">.
- Add Open Graph and Twitter card tags (title, description, image).
- Add a favicon and an apple-touch-icon in assets/ and link them.
- Add a manifest.json for basic PWA installability (name, icons, theme colour).
- Add robots.txt and a sitemap.xml.
- Add structured data (JSON-LD) describing the site as an educational organisation.
- Make sure the page works and looks fine when shared as a link.

How to test: run the page through a social-preview debugger (or just verify the tags
in view-source) and confirm the favicon shows in the browser tab.
```

---

## TASK 11 — Add a CI check (HTML validation + link check)

```
Add a GitHub Actions workflow that runs on every pull request and checks the site.

- Create .github/workflows/ci.yml.
- Job steps:
  1. Validate index.html (use a lightweight HTML validator such as html-validate via npx).
  2. Validate that every JSON file in data/ parses correctly.
  3. Check for broken internal links/anchors (#ids that don't exist).
  4. Fail the job if any check fails, and print a readable summary.
- Keep it fast (no full browser build).

How to test: open a PR that intentionally breaks a JSON file and confirm CI fails;
fix it and confirm CI passes.
```

---

## TASK 12 — Deploy to GitHub Pages via Actions

```
Add automatic deployment to GitHub Pages.

- Create .github/workflows/deploy.yml that, on push to the main branch, publishes the
  static site to GitHub Pages.
- Since this is a plain static site, deploy the repo root (or a /site folder if you move it).
- Update README.md with: how to enable Pages in repo settings, the live URL pattern,
  and how to roll back.
- Ensure all asset paths are relative (no leading slash) so the site works under a
  project subpath like /repo-name/.

How to test: push to main, confirm the workflow succeeds and the live GitHub Pages URL
loads the site with working CSS, JS and JSON.
```

---

## OPTIONAL LATER TASKS (only after the above are merged)

- **Task 13 — Accounts & saved results.** Add optional sign-in (e.g. GitHub OAuth via a
  static-friendly provider) so students can save their quiz result and shortlist courses.
  This is the first task that needs a backend — propose options before building.
- **Task 14 — Mentor/senior directory.** A simple, moderated list of mentors by field and
  language, with a request-intro form. Needs a backend or a form service.
- **Task 15 — Content CMS.** Move course data and article content to a headless CMS so
  non-developers can edit it without touching code.
