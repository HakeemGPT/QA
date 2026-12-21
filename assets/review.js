/* صفحة تقييم وحدة ضمان الجودة: تعرض إجابات البرنامج للقراءة فقط وبجانب كل بند خانة تقدير وملاحظات. */
(function () {
  "use strict";
  const { S, h } = QA;
  const KEY = "qa-review:v" + S.version;
  // سلّم التقدير: مأخوذ من سلّم «حوكمة البرنامج» في ملف Excel، مع خيار «لا ينطبق»
  const SCALE = S.reviewScale.map((s) => {
    const m = s.match(/^(\d)\s*=\s*([^(]+)\(?([^)]*)\)?/);
    return { v: Number(m[1]), label: m[2].trim(), desc: (m[3] || "").trim() };
  });
  const NA = { v: "na", label: "لا ينطبق", desc: "" };
  let st = load();
  const files = QA.fileStore("qa-review-files");
  let updateNav, saveTimer;
  const allUnits = () => S.sections.flatMap((s) => QA.units(s).map((u) => Object.assign({ sec: s }, u)));

  function load() { try { return JSON.parse(localStorage.getItem(KEY) || "null"); } catch (e) { return null; } }
  function save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(st));
      setState("حُفظ تلقائياً على هذا الجهاز " + new Date().toLocaleTimeString("ar", { hour: "2-digit", minute: "2-digit" }));
    } catch (e) { setState("تعذّر الحفظ التلقائي — صدّر التقييم"); }
  }
  const setState = (t) => (document.getElementById("saveState").textContent = t);
  function changed() {
    setState("جارٍ الحفظ…");
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => { save(); updateNav && updateNav(); refreshSummary(); }, 350);
  }

  function startReview(submission, existing) {
    st = existing || { type: "qa-review", schemaVersion: S.version, submission, reviewer: { name: "" }, ratings: {}, overall: { comment: "" }, startedAt: new Date().toISOString() };
    save(); render(); window.scrollTo(0, 0);
  }
  async function openFile(file) {
    try {
      const d = await QA.readJsonFile(file);
      if (st && !confirm("يوجد تقييم مفتوح حالياً. فتح ملف جديد سيستبدله (صدّر التقييم الحالي أولاً إن لزم). متابعة؟")) return;
      const sub = d.type === "qa-review" ? d.submission : d.type === "qa-self-assessment" ? d : null;
      if (!sub || !sub.answers) throw new Error("هذا الملف ليس ملف تقييم ذاتي ولا ملف تقييم صادر عن هذا النموذج.");
      // attachments go to IndexedDB; the saved review keeps only their names
      await QA.restoreFiles(sub.files, files);
      const lean = Object.assign({}, sub); delete lean.files;
      if (d.type === "qa-review") startReview(lean, Object.assign({}, d, { submission: lean }));
      else startReview(lean);
      QA.toast("تم فتح: " + (d.program || (d.submission && d.submission.program) || file.name));
    } catch (e) { alert(e.message); }
  }

  /* ---------- review slot shown after each item ---------- */
  function reviewSlot(rid, title, extra) {
    const r = () => (st.ratings[rid] = st.ratings[rid] || {});
    const box = h("div", { class: "rv", "data-rid": rid });
    const name = "rv-" + rid;
    const paint = () => {
      box.classList.toggle("done", r().score != null);
      if (extra && extra.card && extra.card.levelEls) extra.card.levelEls.forEach(([lv, el]) => el.classList.toggle("qa-on", r().score === Number(lv)));
      if (cmp) cmp.lastChild.textContent = r().score == null ? "—" : r().score === "na" ? NA.label : String(r().score);
    };
    const chips = h("div", { class: "chips", role: "radiogroup", "aria-label": "تقدير وحدة الجودة" },
      [...SCALE, NA].map((s) => {
        const inp = h("input", { type: "radio", name, checked: r().score === s.v });
        inp.addEventListener("click", () => {
          if (r().score === s.v) { inp.checked = false; delete r().score; } else r().score = s.v;
          paint(); changed();
        });
        return h("label", { class: "chip", title: s.desc }, inp, h("span", null, s.v === "na" ? s.label : s.v + " — " + s.label));
      }));
    let cmp = null;
    if (extra && "selfScore" in extra) {
      cmp = h("div", { class: "compare" }, h("span", null, "تقدير الدائرة: ", h("b", null, extra.selfScore || "—")), h("span", null, "تقييم الجودة: "), h("b"));
    }
    box.append(h("div", { class: "rv-title" }, "تقييم وحدة ضمان الجودة"), chips,
      h("textarea", { rows: 2, placeholder: "ملاحظات المقيّم / توصيات", "aria-label": "ملاحظات المقيّم", value: r().comment || "",
        oninput: (e) => { r().comment = e.target.value; changed(); } }));
    if (cmp) box.append(cmp);
    paint();
    return box;
  }

  const progress = (sec) => {
    const units = QA.units(sec);
    return [units.filter((u) => (st.ratings[u.rid] || {}).score != null).length, units.length];
  };

  /* ---------- summary ---------- */
  let summaryHolder;
  function buildSummary() {
    const units = allUnits();
    const label = (v) => (v == null ? "—" : v === "na" ? NA.label : v + " — " + (SCALE.find((s) => s.v === v) || {}).label);
    const rows = units.map((u) => {
      const rv = st.ratings[u.rid] || {};
      const self = u.rubric ? (st.submission.answers.gov_self || {})[u.rid] : null;
      return h("tr", null, h("td", null, u.sec.num), h("td", null, u.title.length > 110 ? u.title.slice(0, 110) + "…" : u.title),
        h("td", { class: "sc" }, u.rubric ? self || "—" : ""),
        h("td", { class: "sc" }, h("span", { class: "pill" + (typeof rv.score === "number" ? " s" + rv.score : "") }, label(rv.score))),
        h("td", { class: "small" }, rv.comment || ""));
    });
    const counts = [...SCALE, NA].map((s) => [s, units.filter((u) => (st.ratings[u.rid] || {}).score === s.v).length]);
    const rated = units.filter((u) => (st.ratings[u.rid] || {}).score != null).length;
    return h("div", null,
      h("p", null, "تم تقدير ", h("b", null, rated), " من ", h("b", null, units.length), " بنداً."),
      h("div", { class: "chips", style: "margin-bottom:10px" }, counts.map(([s, n]) => h("span", { class: "pill" + (typeof s.v === "number" ? " s" + s.v : "") }, (s.v === "na" ? s.label : s.v + " " + s.label) + ": " + n))),
      h("div", { class: "tbl-wrap" }, h("table", { class: "grid summary-table" },
        h("thead", null, h("tr", null, h("th", null, "القسم"), h("th", null, "البند"), h("th", null, "تقدير الدائرة"), h("th", null, "تقييم الجودة"), h("th", null, "الملاحظات"))),
        h("tbody", null, rows))));
  }
  function refreshSummary() { if (summaryHolder) summaryHolder.replaceChildren(buildSummary()); }

  function summaryData() {
    const items = allUnits().map((u) => ({
      rid: u.rid, section: u.sec.id, sectionNum: u.sec.num, title: u.title,
      selfScore: u.rubric ? (st.submission.answers.gov_self || {})[u.rid] ?? null : null,
      score: (st.ratings[u.rid] || {}).score ?? null, comment: (st.ratings[u.rid] || {}).comment || "",
    }));
    return { scale: SCALE, items };
  }

  /* ---------- pages ---------- */
  function renderEmpty() {
    document.getElementById("layout").style.gridTemplateColumns = "1fr";
    document.getElementById("nav").replaceChildren();
    ["btnExport", "btnPrint", "btnClose"].forEach((id) => (document.getElementById(id).hidden = true));
    const pn = document.getElementById("progName");
    pn.textContent = "لم يُفتح ملف برنامج بعد"; pn.classList.add("placeholder");
    setState("");
    const drop = h("div", { class: "drop" },
      h("h2", { style: "font-size:20px;margin-bottom:6px" }, "افتح ملف التقييم الذاتي للبرنامج"),
      h("p", { class: "muted" }, "اسحب ملف JSON الذي صدّره البرنامج من صفحة التعبئة وأفلته هنا، أو اختره من جهازك. يمكن أيضاً فتح ملف تقييم محفوظ سابقاً لمتابعته."),
      h("div", { class: "chips", style: "justify-content:center;margin-top:14px" },
        h("button", { class: "btn primary", type: "button", onclick: async () => { const f = await QA.pickFile(); if (f) openFile(f); } }, "اختيار ملف"),
        h("button", { class: "btn line", type: "button", onclick: async () => { await files.clear().catch(() => {}); startReview(QA.clone(window.QA_SAMPLE_TAX)); } }, "تجربة بمثال: برنامج محاسبة الضرائب")));
    drop.addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("over"); });
    drop.addEventListener("dragleave", () => drop.classList.remove("over"));
    drop.addEventListener("drop", (e) => { e.preventDefault(); drop.classList.remove("over"); if (e.dataTransfer.files[0]) openFile(e.dataTransfer.files[0]); });
    document.getElementById("main").replaceChildren(h("div", { style: "max-width:760px;margin:40px auto" }, drop,
      h("div", { class: "panel", style: "margin-top:20px" },
        h("h2", { style: "font-size:17px" }, "كيف يعمل التقييم"),
        h("ol", { class: "steps small" },
          h("li", null, "تُعرض إجابات البرنامج كما أدخلها، للقراءة فقط."),
          h("li", null, "أسفل كل بند خانة لتقدير وحدة الجودة (من 1 إلى 4 أو «لا ينطبق») وملاحظات المقيّم. في محور الحوكمة يظهر تقدير الدائرة بجانب تقييم الجودة."),
          h("li", null, "يُحفظ التقييم تلقائياً على هذا الجهاز. عند الانتهاء صدّر ملف التقييم (يتضمن نسخة من إجابات البرنامج) أو اطبعه PDF.")))));
  }

  function render() {
    if (!st) return renderEmpty();
    document.getElementById("layout").style.gridTemplateColumns = "";
    ["btnExport", "btnPrint", "btnClose"].forEach((id) => (document.getElementById(id).hidden = false));
    const sub = st.submission;
    const pn = document.getElementById("progName");
    pn.textContent = sub.program || QA.programName(sub.answers) || "برنامج بدون اسم";
    pn.classList.remove("placeholder");
    document.title = pn.textContent + " — تقييم وحدة ضمان الجودة";
    const ctx = QA.makeCtx(QA.clone(sub.answers), { ro: true, reviewSlot, files });
    const head = h("div", { class: "panel lead" },
      h("h2", null, "تقييم وحدة ضمان الجودة"),
      h("p", { class: "muted small" }, "تاريخ تصدير ملف البرنامج: " + (sub.savedAt ? new Date(sub.savedAt).toLocaleString("ar") : "غير محدد") + (sub.source ? " — " + sub.source : "")),
      h("div", { class: "fgrid" },
        h("div", { class: "field" }, h("label", { class: "flabel", for: "rvName" }, "اسم المقيّم"),
          h("input", { id: "rvName", type: "text", value: st.reviewer.name || "", oninput: (e) => { st.reviewer.name = e.target.value; changed(); } })),
        h("div", { class: "field" }, h("label", { class: "flabel" }, "سلّم التقدير (من محور حوكمة البرنامج)"),
          h("ul", { class: "scale", style: "grid-template-columns:1fr" }, SCALE.map((s) => h("li", null, s.v + " = " + s.label + (s.desc ? " (" + s.desc + ")" : "")))))),
      h("p", { class: "help" }, "التقييم يدوي في هذه المرحلة. سلّم 1–4 مأخوذ من محور الحوكمة في الملف ويُستخدم مؤقتاً لبقية الأقسام إلى أن تعتمد الوحدة معاييرها."));
    summaryHolder = h("div");
    const tail = h("section", { class: "sec", id: "s-summary" },
      h("header", { class: "sec-head" }, h("span", { class: "sec-num" }, "∑"), h("div", null, h("h2", null, "ملخص التقييم والملاحظات العامة"))),
      h("div", { class: "block" }, summaryHolder),
      h("div", { class: "block" }, h("h3", null, "ملاحظات عامة وتوصيات وحدة ضمان الجودة"),
        h("textarea", { rows: 5, value: st.overall.comment || "", "aria-label": "ملاحظات عامة", oninput: (e) => { st.overall.comment = e.target.value; changed(); } })));
    document.getElementById("main").replaceChildren(head, ...S.sections.map((s) => QA.renderSection(ctx, s)), tail);
    refreshSummary();
    updateNav = QA.buildNav(document.getElementById("nav"), progress);
    setState("تم الاسترجاع");
  }

  document.getElementById("btnOpen").onclick = async () => { const f = await QA.pickFile(); if (f) openFile(f); };
  document.getElementById("btnPrint").onclick = () => window.print();
  document.getElementById("btnExport").onclick = async () => {
    const [embedded] = await QA.embedFiles(st.submission.answers, files);
    const ratings = Object.fromEntries(Object.entries(st.ratings).filter(([, v]) => v.score != null || v.comment));
    const out = Object.assign({}, st, { submission: Object.assign({}, st.submission, { files: embedded }), ratings, reviewedAt: new Date().toISOString(), summary: summaryData() });
    QA.download(out, "تقييم-الجودة-" + QA.safeName(st.submission.program) + "-" + QA.today() + ".json");
    QA.toast("تم تنزيل ملف التقييم");
  };
  document.getElementById("btnClose").onclick = () => {
    if (!confirm("إغلاق التقييم الحالي ومسحه من هذا الجهاز؟ (صدّر التقييم أولاً للاحتفاظ به)")) return;
    localStorage.removeItem(KEY); files.clear().catch(() => {}); st = null; render();
  };
  render();
})();
