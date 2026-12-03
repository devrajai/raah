/**
 * Pari — Raah's on-site assistant.
 *
 * Runs 100% in the browser with NO API key. It reads the pre-generated
 * JSON in data/generated/ (produced once by scripts/generate.mjs) and does
 * local keyword retrieval over it. If the JSON is missing, it degrades
 * gracefully instead of breaking.
 */
(function () {
  "use strict";

  var state = {
    courses: [],
    kb: [],
    extras: null,
    idf: {},
    docs: [],
    ready: false,
  };

  var STOP = new Set(
    ("a an the is are was were be been being of to in on at for with and or but if then than that this these those " +
      "i you he she it we they my your his her its our their do does did doing have has had having will would can could " +
      "should may might must what which who whom whose when where why how not no nor so very just about into over under " +
      "again further once here there all any both each few more most other some such only own same too s t don now " +
      "tell me please want need know give").split(" ")
  );

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function tokens(text) {
    return String(text || "")
      .toLowerCase()
      .replace(/[^a-z0-9\u0900-\u097F\s]/g, " ")
      .split(/\s+/)
      .filter(function (w) {
        return w.length > 1 && !STOP.has(w);
      });
  }

  async function loadJSON(path, fallback) {
    try {
      var res = await fetch(path, { cache: "no-cache" });
      if (!res.ok) throw new Error("HTTP " + res.status);
      return await res.json();
    } catch (e) {
      return fallback;
    }
  }

  /* ---------------- index ---------------- */

  function buildIndex() {
    var df = {};
    state.docs = [];

    state.kb.forEach(function (item, i) {
      // Question and tags are weighted higher than the answer body.
      var text = [item.q, item.q, (item.tags || []).join(" "), (item.tags || []).join(" "), item.a].join(" ");
      var toks = tokens(text);
      var uniq = {};
      toks.forEach(function (t) {
        uniq[t] = (uniq[t] || 0) + 1;
      });
      Object.keys(uniq).forEach(function (t) {
        df[t] = (df[t] || 0) + 1;
      });
      state.docs.push({ kind: "kb", ref: item, tf: uniq, len: toks.length });
    });

    state.courses.forEach(function (c) {
      var text = [c.name, c.name, c.name, c.category, (c.jobs || []).join(" "), c.summary || "", c.eligibility || ""].join(" ");
      var toks = tokens(text);
      var uniq = {};
      toks.forEach(function (t) {
        uniq[t] = (uniq[t] || 0) + 1;
      });
      Object.keys(uniq).forEach(function (t) {
        df[t] = (df[t] || 0) + 1;
      });
      state.docs.push({ kind: "course", ref: c, tf: uniq, len: toks.length });
    });

    var N = state.docs.length || 1;
    state.idf = {};
    Object.keys(df).forEach(function (t) {
      state.idf[t] = Math.log(1 + N / (1 + df[t]));
    });
  }

  function scoreDoc(doc, qTokens) {
    var score = 0;
    var seen = {};
    qTokens.forEach(function (t) {
      if (seen[t]) return;
      seen[t] = 1;
      var tf = doc.tf[t];
      if (!tf) return;
      score += (1 + Math.log(tf)) * (state.idf[t] || 1);
    });
    // normalise by length so long answers don't always win
    return score / Math.sqrt(doc.len || 1);
  }

  /* ---------------- answering ---------------- */

  function findCourseByName(query) {
    var q = query.toLowerCase();
    var best = null;
    var bestLen = 0;
    state.courses.forEach(function (c) {
      var name = (c.name || "").toLowerCase();
      if (!name) return;
      var core = name.replace(/\(.*?\)/g, "").trim();
      if (core.length < 4) return;
      if (q.indexOf(core) > -1 && core.length > bestLen) {
        best = c;
        bestLen = core.length;
      }
    });
    return best;
  }

  function courseAnswer(c) {
    var html = '<div class="pari-answer__title">' + esc(c.name) + "</div>";
    if (c.summary) html += '<p class="pari-answer__body">' + esc(c.summary) + "</p>";

    if (c.salary) {
      html +=
        '<div class="pari-facts">' +
        '<div class="pari-fact"><b>Starting</b><span>' + esc(c.salary.entry || "—") + "</span></div>" +
        '<div class="pari-fact"><b>Mid-career</b><span>' + esc(c.salary.mid || "—") + "</span></div>" +
        '<div class="pari-fact"><b>Senior</b><span>' + esc(c.salary.senior || "—") + "</span></div>" +
        "</div>";
    }

    if (c.pros && c.pros.length) {
      html += '<div class="pari-list"><b>Good things</b><ul>' + c.pros.map(function (p) { return "<li>" + esc(p) + "</li>"; }).join("") + "</ul></div>";
    }
    if (c.cons && c.cons.length) {
      html += '<div class="pari-list pari-list--warn"><b>Watch out for</b><ul>' + c.cons.map(function (p) { return "<li>" + esc(p) + "</li>"; }).join("") + "</ul></div>";
    }
    if (c.nextSteps && c.nextSteps.length) {
      html += '<div class="pari-list"><b>Your next steps</b><ul>' + c.nextSteps.map(function (p) { return "<li>" + esc(p) + "</li>"; }).join("") + "</ul></div>";
    }
    return html;
  }

  function answer(query) {
    var qTokens = tokens(query);
    if (!qTokens.length) {
      return { html: '<p class="pari-answer__body">Ask me anything about courses, careers, or what to do after 10th or 12th.</p>', related: [] };
    }

    // 1) Direct course hit?
    var course = findCourseByName(query);
    if (course) {
      var ranked = rank(qTokens, 4);
      return {
        html: courseAnswer(course),
        related: ranked
          .filter(function (r) { return r.ref.q; })
          .slice(0, 3)
          .map(function (r) { return r.ref.q; }),
      };
    }

    // 2) Knowledge-base retrieval
    var hits = rank(qTokens, 3);
    if (!hits.length) {
      return {
        html:
          '<p class="pari-answer__body">I do not have a good answer for that yet. Try asking about a course name (like "BSc Nursing"), or one of the suggestions below.</p>',
        related: [],
      };
    }

    var top = hits[0];
    var html = "";
    if (top.kind === "course") {
      html = courseAnswer(top.ref);
    } else {
      html = '<p class="pari-answer__body">' + esc(top.ref.a) + "</p>";
    }

    return {
      html: html,
      related: hits.slice(1).map(function (h) {
        return h.kind === "kb" ? h.ref.q : "Tell me about " + h.ref.name;
      }),
    };
  }

  function rank(qTokens, n) {
    var scored = state.docs
      .map(function (d) {
        return { d: d, s: scoreDoc(d, qTokens) };
      })
      .filter(function (x) {
        return x.s > 0;
      })
      .sort(function (a, b) {
        return b.s - a.s;
      });
    return scored.slice(0, n).map(function (x) {
      return { kind: x.d.kind, ref: x.d.ref, score: x.s };
    });
  }

  /* ---------------- UI ---------------- */

  var els = {};

  function renderAnswer(result, query) {
    els.out.innerHTML =
      '<div class="pari-answer">' +
      '<div class="pari-answer__q">' + esc(query) + "</div>" +
      result.html +
      "</div>";
    if (result.related && result.related.length) {
      els.related.innerHTML =
        '<span class="pari-related__label">Try also</span>' +
        result.related
          .map(function (q) {
            return '<button class="pari-chip" type="button" data-q="' + esc(q) + '">' + esc(q) + "</button>";
          })
          .join("");
    } else {
      els.related.innerHTML = "";
    }
  }

  function ask(q) {
    q = (q || "").trim();
    if (!q) return;
    if (!state.ready) {
      els.out.innerHTML =
        '<div class="pari-answer"><p class="pari-answer__body">Pari is still loading its knowledge base. If this stays like this, the site is being opened from a file instead of a web address — run a local server or use the live site.</p></div>';
      return;
    }
    var result = answer(q);
    renderAnswer(result, q);
    els.input.value = "";
    try {
      els.out.scrollIntoView({ behavior: "smooth", block: "nearest" });
    } catch (e) {}
  }

  function initUI() {
    els.root = document.getElementById("pari");
    if (!els.root) return;
    els.out = document.getElementById("pariOut");
    els.input = document.getElementById("pariInput");
    els.related = document.getElementById("pariRelated");
    els.form = document.getElementById("pariForm");
    els.status = document.getElementById("pariStatus");

    els.form.addEventListener("submit", function (e) {
      e.preventDefault();
      ask(els.input.value);
    });

    els.root.addEventListener("click", function (e) {
      var b = e.target.closest("[data-q]");
      if (b) {
        ask(b.getAttribute("data-q"));
      }
    });
  }

  /* ---------------- course detail modal ---------------- */

  function initCourseDetail() {
    var modal = document.getElementById("courseModal");
    if (!modal) return;

    document.addEventListener("click", function (e) {
      var card = e.target.closest(".ccard");
      if (!card) return;
      var titleEl = card.querySelector("h4");
      if (!titleEl) return;
      var name = titleEl.textContent.trim();
      var course =
        state.courses.find(function (c) { return c.name === name; }) ||
        state.courses.find(function (c) { return (c.name || "").indexOf(name) > -1; });
      if (!course) return;
      openModal(course);
    });

    modal.addEventListener("click", function (e) {
      if (e.target === modal || e.target.closest("[data-close]")) {
        modal.classList.remove("is-open");
        document.body.style.overflow = "";
      }
    });

    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && modal.classList.contains("is-open")) {
        modal.classList.remove("is-open");
        document.body.style.overflow = "";
      }
    });
  }

  function openModal(c) {
    var modal = document.getElementById("courseModal");
    var body = document.getElementById("courseModalBody");
    var head = document.getElementById("courseModalTitle");
    head.textContent = c.name;

    if (!c.aiGenerated) {
      body.innerHTML =
        '<p class="modal-empty">Detailed guide for this course has not been generated yet. It appears automatically after the content workflow runs.</p>' +
        '<p class="modal-empty"><b>Eligibility:</b> ' + esc(c.eligibility) + " &middot; <b>Duration:</b> " + esc(c.duration) + "</p>";
    } else {
      body.innerHTML = courseAnswer(c);
    }
    modal.classList.add("is-open");
    document.body.style.overflow = "hidden";
  }

  /* ---------------- boot ---------------- */

  async function boot() {
    initUI();
    initCourseDetail();

    var results = await Promise.all([
      loadJSON("data/generated/courses.json", null),
      loadJSON("data/generated/pari-kb.json", []),
      loadJSON("data/generated/extras.json", null),
      loadJSON("data/courses.json", []),
    ]);

    var generated = results[0];
    var kb = results[1] || [];
    var extras = results[2];
    var base = results[3] || [];

    // Prefer generated (rich) courses; fall back to the base list.
    state.courses = generated && generated.length ? generated : base;
    state.kb = kb;
    state.extras = extras;

    state.ready = state.kb.length > 0 || (generated && generated.length > 0);
    buildIndex();

    if (els.status) {
      if (state.ready) {
        els.status.textContent =
          "Pari knows " + state.kb.length + " answers and " + state.courses.length + " courses. No internet needed.";
        els.status.classList.add("is-ready");
      } else {
        els.status.textContent =
          "Pari's knowledge base is empty right now. Run the 'Generate content with Gemini' workflow in GitHub Actions to fill it.";
      }
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
