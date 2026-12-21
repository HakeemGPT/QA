/* لوحة متابعة نائب الرئيس للتطوير والتخطيط.
   تُجمع ملفات التقييم الذاتي (من البرامج) وملفات تقييم الجودة (من الوحدة)، وتُحسب منها الأرقام والنسب تلقائياً.
   كل رقم هنا مأخوذ من مدخلات البرامج أو تقديرات وحدة الجودة كما هي؛ لا توجد معايير أو عتبات مضافة من خارج النموذج. */
(function () {
  "use strict";
  const { S, h } = QA;
  const KEY = "qa-dashboard:v" + S.version;
  const num = (v) => (v === "" || v == null || isNaN(Number(v)) ? null : Number(v));
  const sum = (arr) => arr.reduce((s, x) => s + (num(x) || 0), 0);
  const avg = (arr) => { const v = arr.map(num).filter((x) => x != null); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
  const pct = (a, b) => (b ? (a / b) * 100 : null);
  const f1 = (v) => (v == null ? "—" : (Math.round(v * 10) / 10).toLocaleString("ar-EG-u-nu-latn"));
  const f0 = (v) => (v == null ? "—" : Math.round(v).toLocaleString("ar-EG-u-nu-latn"));
  const of4 = (v) => (v == null ? "—" : f1(v) + " من 4");
  const fp = (v) => (v == null ? "—" : f0(v) + "%");
  const rows = (v) => (Array.isArray(v) ? v : v && typeof v === "object" ? Object.values(v) : []);

  /* ---------- schema look-ups ---------- */
  const allUnits = S.sections.flatMap((s) => QA.units(s).map((u) => Object.assign({ sec: s }, u)));
  const block = (id) => { for (const s of S.sections) for (const b of s.blocks) if (b.id === id) return b; return null; };
  const govBlock = block("gov_rubric");
  const govGroups = govBlock.groups.map((g, i) => ({
    i, title: g.title, short: g.title.split("(")[0].replace(/^\s*\d+\.\s*/, "").trim(), ids: g.items.map((it) => it.id),
  }));
  const govIds = govGroups.flatMap((g) => g.ids);
  const attItems = block("def_attach").items;
  const envItems = S.sections.find((s) => s.id === "env").blocks.flatMap((b) => b.items || []);
  const ranks = block("fac_table").columns.find((c) => c.id === "rank").options;
  const rankShort = (r) => (r || "غير محدد").split("(")[0].trim();
  const SCALE = S.reviewScale.map((s) => ({ v: Number(s.match(/^(\d)/)[1]), label: s.replace(/^\d\s*=\s*/, "").split("(")[0].trim() }));

  /* ---------- storage ---------- */
  let st = load();
  function load() { try { return JSON.parse(localStorage.getItem(KEY) || "null") || { programs: {} }; } catch (e) { return { programs: {} }; } }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(st)); setState("حُفظت اللوحة على هذا الجهاز"); }
    catch (e) { setState("تعذّر الحفظ — الملفات كثيرة على مساحة المتصفح"); }
  }
  const setState = (t) => (document.getElementById("saveState").textContent = t);
  const list = () => Object.values(st.programs).sort((a, b) => a.name.localeCompare(b.name, "ar"));

  // يُحفظ من كل ملف الإجابات وتقديرات الجودة فقط، دون الملحقات المضمَّنة (لتبقى اللوحة خفيفة)
  function ingest(d, fileName) {
    let sub, review = null;
    if (d && d.type === "qa-self-assessment") sub = d;
    else if (d && d.type === "qa-review") {
      sub = d.submission;
      review = { ratings: d.ratings || {}, reviewer: (d.reviewer || {}).name || "", overall: (d.overall || {}).comment || "",
        reviewedAt: d.reviewedAt || d.startedAt || null, submissionSavedAt: (d.submission || {}).savedAt || null };
    }
    if (!sub || !sub.answers) throw new Error("«" + fileName + "» ليس ملف تقييم ذاتي ولا ملف تقييم جودة صادر عن هذا النموذج.");
    const name = (QA.programName(sub.answers) || sub.program || fileName.replace(/\.json$/i, "")).trim();
    const key = name.replace(/\s+/g, " ");
    const cur = st.programs[key] || { key, name, sub: null, review: null };
    const lean = { answers: sub.answers, savedAt: sub.savedAt || null };
    // نحتفظ بأحدث نسخة من إجابات البرنامج
    if (!cur.sub || !cur.sub.savedAt || !lean.savedAt || lean.savedAt >= cur.sub.savedAt) cur.sub = lean;
    if (review && (!cur.review || !cur.review.reviewedAt || (review.reviewedAt || "") >= cur.review.reviewedAt)) cur.review = review;
    cur.name = name; cur.updatedAt = new Date().toISOString();
    st.programs[key] = cur;
    return { name, kind: review ? "تقييم جودة" : "تقييم ذاتي" };
  }

  async function addFiles(fileList) {
    const done = [], errs = [];
    for (const f of fileList) {
      try { done.push(ingest(await QA.readJsonFile(f), f.name)); } catch (e) { errs.push(e.message); }
    }
    save(); render();
    if (done.length) QA.toast("أُضيف " + done.length + " ملف إلى اللوحة");
    if (errs.length) alert(errs.join("\n"));
  }
  function pickMany() {
    const i = h("input", { type: "file", accept: ".json,application/json", multiple: true, style: "display:none" });
    i.addEventListener("change", () => { addFiles([...i.files]); i.remove(); });
    document.body.append(i); i.click();
  }

  /* ---------- metrics per program ---------- */
  function metrics(p) {
    const a = (p.sub && p.sub.answers) || {};
    const rv = p.review;
    const m = { p, a, alerts: [] };
    m.college = (a.def_college || "").trim() || "غير محددة";
    m.degree = a.def_degree || "";

    // اكتمال النموذج
    const req = allUnits.filter((u) => !u.optional);
    m.filled = req.filter((u) => QA.unitFilled(a, u)).length;
    m.total = req.length;
    m.completion = pct(m.filled, m.total);
    m.secs = S.sections.map((s) => {
      const us = QA.units(s).filter((u) => !u.optional);
      const d = us.filter((u) => QA.unitFilled(a, u)).length;
      return { s, d, t: us.length, pct: pct(d, us.length) };
    });

    // الملحقات
    const att = a.def_attach || {};
    m.attDone = attItems.filter((_, i) => att[i] && (att[i].files || []).length).length;
    m.attTotal = attItems.length;

    // الحوكمة: تقدير الدائرة وتقدير الجودة (1-4)
    const self = a.gov_self || {};
    const qa = (rid) => { const s = rv && rv.ratings[rid] && rv.ratings[rid].score; return typeof s === "number" ? s : null; };
    m.govSelfN = govIds.filter((id) => num(self[id]) != null).length;
    m.govSelf = avg(govIds.map((id) => self[id]));
    m.govQa = rv ? avg(govIds.map(qa)) : null;
    m.govGroups = govGroups.map((g) => ({ g, self: avg(g.ids.map((id) => self[id])), qa: rv ? avg(g.ids.map(qa)) : null }));
    const both = govIds.filter((id) => num(self[id]) != null && qa(id) != null);
    m.gap = both.length ? avg(both.map((id) => qa(id) - num(self[id]))) : null;

    // مراجعة وحدة الجودة لكل البنود
    if (rv) {
      const sc = allUnits.map((u) => (rv.ratings[u.rid] || {}).score).filter((x) => x != null);
      m.reviewed = sc.length; m.reviewTotal = allUnits.length;
      m.qaAll = avg(sc.filter((x) => typeof x === "number"));
      m.dist = SCALE.map((s) => ({ s, n: sc.filter((x) => x === s.v).length })).concat([{ s: { v: "na", label: "لا ينطبق" }, n: sc.filter((x) => x === "na").length }]);
      m.status = m.reviewed >= m.reviewTotal ? "done" : m.reviewed ? "progress" : "waiting";
      if (rv.submissionSavedAt && p.sub.savedAt && p.sub.savedAt > rv.submissionSavedAt)
        m.alerts.push("وصلت نسخة من التقييم الذاتي أحدث من النسخة التي قيّمتها وحدة الجودة.");
    } else m.status = "waiting";

    // أعضاء هيئة التدريس
    const fac = rows(a.fac_table).filter((r) => r && (r.name || r.rank));
    m.fac = fac.length;
    m.facFull = fac.filter((r) => r.appt === "متفرغ").length;
    m.facFemale = fac.filter((r) => r.gender === "أنثى").length;
    m.facGenderN = fac.filter((r) => r.gender).length;
    m.facApptN = fac.filter((r) => r.appt).length;
    m.pubs = fac.some((r) => num(r.pubs) != null) ? sum(fac.map((r) => r.pubs)) : null;
    m.load = avg(fac.map((r) => r.load));
    m.byRank = ranks.map((r) => ({ r, n: fac.filter((x) => x.rank === r).length })).filter((x) => x.n);

    // نسبة الطلبة لعضو هيئة التدريس من جدول 8-ب
    const fr = rows(a.fac_ratio)[0] || {};
    const frStudents = ["c1", "c2", "c3", "c4", "c5", "c6"].map((k) => fr[k]);
    m.ratio = num(fr.c0) ? sum(frStudents) / num(fr.c0) : null;
    if (m.ratio != null && num(fr.c7) != null && Math.abs(num(fr.c7) - m.ratio) > 0.5)
      m.alerts.push(`نسبة الطلبة لعضو هيئة التدريس المُدخلة (${f1(num(fr.c7))}) تختلف عن الناتج من أعداد الجدول نفسه (${f1(m.ratio)}).`);

    // الطلبة المقبولون والخريجون
    const adm = rows(a.stu_adm).filter((r) => r && (num(r.m) != null || num(r.f) != null));
    m.adm = adm.length ? sum(adm.map((r) => (num(r.m) || 0) + (num(r.f) || 0))) : null;
    m.admFemale = adm.length ? pct(sum(adm.map((r) => r.f)), m.adm) : null;
    m.admYears = adm.map((r) => ({ y: r.year || "", n: (num(r.m) || 0) + (num(r.f) || 0) }));
    m.hs = avg(adm.map((r) => r.hs));
    const grad = rows(a.stu_grad).filter((r) => r && (num(r.m) != null || num(r.f) != null));
    m.grad = grad.length ? sum(grad.map((r) => (num(r.m) || 0) + (num(r.f) || 0))) : null;
    m.gradFemale = grad.length ? pct(sum(grad.map((r) => r.f)), m.grad) : null;

    // وضع الطلبة
    const sts = rows(a.stu_status).filter((r) => r && num(r.all));
    const all = sum(sts.map((r) => r.all));
    m.wdRate = all ? pct(sum(sts.map((r) => r.wd)), all) : null;
    m.strRate = all ? pct(sum(sts.map((r) => r.str)), all) : null;
    m.regRate = all ? pct(sum(sts.map((r) => r.reg)), all) : null;
    sts.forEach((r) => {
      [["pWd", "wd", "الانسحاب"], ["pStr", "str", "التعثر"], ["pReg", "reg", "النظاميين"]].forEach(([pk, k, lbl]) => {
        if (num(r[pk]) == null || num(r[k]) == null) return;
        const c = pct(num(r[k]), num(r.all));
        if (Math.abs(c - num(r[pk])) > 1.5) m.alerts.push(`سنة ${r.year || ""}: نسبة ${lbl} المُدخلة ${f0(num(r[pk]))}% بينما ${r[k]} من ${r.all} تساوي ${f0(c)}%.`);
      });
    });

    // التوظيف
    const jobs = rows(a.stu_jobs).filter((r) => r && num(r.n));
    const jn = sum(jobs.map((r) => r.n));
    m.jobsN = jn || null;
    m.empIn = jn ? pct(sum(jobs.map((r) => r.in)), jn) : null;
    m.empAny = jn ? pct(sum(jobs.map((r) => r.in)) + sum(jobs.map((r) => r.out)), jn) : null;
    jobs.forEach((r) => {
      const parts = sum([r.in, r.out, r.none, r.study]);
      if (parts > num(r.n)) m.alerts.push(`سنة ${r.year || ""}: مجموع العاملين وغير العاملين ومواصلي الدراسة (${parts}) أكبر من عدد الخريجين (${r.n}).`);
    });

    // الخطة الدراسية
    const comp = a.cur_components || {};
    const cr = Object.values(comp);
    m.hours = cr.some((r) => num(r && r.hours) != null) ? sum(cr.map((r) => r && r.hours)) : null;
    m.totalHours = num(a.def_totalHours);
    const pctSum = cr.some((r) => num(r && r.pct) != null) ? sum(cr.map((r) => r && r.pct)) : null;
    if (pctSum != null && Math.abs(pctSum - 100) > 0.5) m.alerts.push(`مجموع النسب المئوية في جدول مكونات الخطة ${f1(pctSum)}% وليس 100%.`);
    if (m.hours != null && m.totalHours != null && m.hours !== m.totalHours)
      m.alerts.push(`مجموع ساعات جدول مكونات الخطة (${m.hours}) يختلف عن مجموع الساعات المعتمدة للبرنامج (${m.totalHours}).`);

    // البيئة التعليمية: نسبة «نعم» من المؤشرات المُجاب عنها
    const envAns = envItems.map((it) => (a[it.id] || {}).v).filter(Boolean);
    m.envN = envAns.length; m.envTotal = envItems.length;
    m.envYes = envAns.length ? pct(envAns.filter((v) => v === "نعم").length, envAns.length) : null;

    m.trn = num(a.trn_credit);
    return m;
  }

  /* ---------- small UI pieces ---------- */
  const STATUS = {
    waiting: { t: "بانتظار تقييم الجودة", c: "st-wait" },
    progress: { t: "قيد تقييم الجودة", c: "st-prog" },
    done: { t: "اكتمل تقييم الجودة", c: "st-done" },
  };
  const pill = (m) => h("span", { class: "pill " + STATUS[m.status].c }, STATUS[m.status].t);
  const meter = (v, label) => h("span", { class: "meter", title: label || "" },
    h("span", { class: "meter-bar" }, h("i", { style: `width:${Math.max(0, Math.min(100, v || 0))}%` })),
    h("b", null, fp(v)));
  const scoreCell = (v) => {
    if (v == null) return h("td", { class: "hm na" }, "—");
    const lvl = Math.min(4, Math.max(1, Math.round(v)));
    return h("td", { class: "hm l" + lvl, title: "المتوسط " + f1(v) + " من 4" }, f1(v));
  };
  const tile = (label, value, sub) => h("div", { class: "kpi" }, h("span", { class: "kpi-l" }, label), h("strong", null, value), sub ? h("span", { class: "kpi-s" }, sub) : null);

  /* ---------- filters ---------- */
  const flt = { college: "", degree: "", status: "", q: "" };
  let selected = null;

  function render() {
    const main = document.getElementById("main");
    const progs = list();
    const has = progs.length > 0;
    ["btnCsv", "btnPrint", "btnClear"].forEach((id) => (document.getElementById(id).hidden = !has));
    if (!has) { main.replaceChildren(emptyState()); return; }

    const ms = progs.map(metrics);
    const colleges = [...new Set(ms.map((m) => m.college))].sort((a, b) => a.localeCompare(b, "ar"));
    const degrees = [...new Set(ms.map((m) => m.degree).filter(Boolean))];
    const view = ms.filter((m) =>
      (!flt.college || m.college === flt.college) && (!flt.degree || m.degree === flt.degree) &&
      (!flt.status || m.status === flt.status) && (!flt.q || m.p.name.includes(flt.q)));

    const sel = (key, opts, all) => h("select", { onchange: (e) => { flt[key] = e.target.value; render(); } },
      h("option", { value: "" }, all), opts.map(([v, t]) => h("option", { value: v, selected: flt[key] === v }, t)));
    const filters = h("div", { class: "filters" },
      h("input", { type: "search", placeholder: "بحث باسم البرنامج", value: flt.q,
        oninput: (e) => { flt.q = e.target.value; clearTimeout(render._t); render._t = setTimeout(() => { render(); const i = document.querySelector(".filters input"); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }, 250); } }),
      sel("college", colleges.map((c) => [c, c]), "كل الكليات"),
      degrees.length ? sel("degree", degrees.map((c) => [c, c]), "كل الدرجات") : null,
      sel("status", Object.entries(STATUS).map(([k, v]) => [k, v.t]), "كل الحالات"),
      h("span", { class: "muted small" }, `يُعرض ${view.length} من ${ms.length} برنامج`));

    main.replaceChildren(...[
      h("div", { class: "dash-head" }, h("h1", null, "متابعة ملفات التقييم الذاتي للبرامج"),
        h("p", { class: "muted" }, "تُحسب الأرقام تلقائياً من ملفات البرامج وملفات تقييم وحدة الجودة المضافة إلى هذه اللوحة. أضف ملفاً أحدث لأي برنامج فتُحدَّث أرقامه.")),
      filters,
      kpis(view),
      view.length ? programTable(view) : h("p", { class: "panel muted" }, "لا توجد برامج تطابق التصفية."),
      view.length ? govHeat(view) : null,
      view.length ? secHeat(view) : null,
      selected && st.programs[selected] ? detail(metrics(st.programs[selected])) : null,
      method()].filter(Boolean));
  }

  function kpis(ms) {
    const n = ms.length;
    const rev = ms.filter((m) => m.status === "done").length;
    const prog = ms.filter((m) => m.status === "progress").length;
    const att = sum(ms.map((m) => m.attDone)), attT = sum(ms.map((m) => m.attTotal));
    const withN = (f) => ms.filter((m) => f(m) != null).length;
    const of = (f) => `من ${withN(f)} برنامج`;
    const fac = sum(ms.map((m) => m.fac)), full = sum(ms.map((m) => m.facFull)), apptN = sum(ms.map((m) => m.facApptN));
    const admN = ms.filter((m) => m.adm != null);
    const gradN = ms.filter((m) => m.grad != null);
    const jobsN = ms.filter((m) => m.jobsN);
    const pooledEmp = jobsN.length ? pct(sum(jobsN.map((m) => (m.empIn / 100) * m.jobsN)), sum(jobsN.map((m) => m.jobsN))) : null;
    return h("section", { class: "kpis" },
      tile("البرامج في اللوحة", f0(n), `${rev} اكتمل تقييمها · ${prog} قيد التقييم · ${n - rev - prog} بانتظار`),
      tile("متوسط اكتمال النماذج", fp(avg(ms.map((m) => m.completion))), "نسبة البنود المعبّأة من بنود النموذج"),
      tile("الملحقات المرفوعة", fp(pct(att, attT)), `${f0(att)} من ${f0(attT)} ملحقاً مطلوباً`),
      tile("متوسط تقدير الحوكمة — الدائرة", of4(avg(ms.map((m) => m.govSelf))), of((m) => m.govSelf)),
      tile("متوسط تقدير الحوكمة — الجودة", of4(avg(ms.map((m) => m.govQa))), of((m) => m.govQa)),
      tile("أعضاء هيئة التدريس والطواقم", f0(fac), apptN ? `${fp(pct(full, apptN))} متفرغون` : "لم يُحدَّد التعيين"),
      tile("الطلبة المقبولون (السنوات المُدخلة)", f0(sum(admN.map((m) => m.adm))), `من ${admN.length} برنامج`),
      tile("الخريجون (الدفعات المُدخلة)", f0(sum(gradN.map((m) => m.grad))), `من ${gradN.length} برنامج`),
      tile("التوظيف في مجال التخصص", fp(pooledEmp), jobsN.length ? `من ${f0(sum(jobsN.map((m) => m.jobsN)))} خريجاً في ${jobsN.length} برنامج` : "لا بيانات"),
      tile("تنبيهات اتساق البيانات", f0(sum(ms.map((m) => m.alerts.length))), `في ${ms.filter((m) => m.alerts.length).length} برنامج`));
  }

  function programTable(ms) {
    const cols = [
      ["البرنامج"], ["الكلية"], ["الحالة"], ["اكتمال النموذج"], ["الملحقات"],
      ["الحوكمة: الدائرة", "متوسط 1-4"], ["الحوكمة: الجودة", "متوسط 1-4"], ["الفرق", "الجودة − الدائرة"],
      ["مراجعة البنود"], ["هيئة التدريس"], ["المقبولون"], ["الخريجون"], ["التوظيف بالتخصص"], ["الانسحاب"], ["تنبيهات"],
    ];
    return h("section", { class: "panel dpanel" },
      h("div", { class: "dp-head" }, h("h2", null, "البرامج"), h("span", { class: "muted small" }, "اضغط على برنامج لعرض تفاصيله")),
      h("div", { class: "tbl-wrap" }, h("table", { class: "grid dtable" },
        h("thead", null, h("tr", null, cols.map(([t, s]) => h("th", null, t, s ? h("small", null, s) : null)))),
        h("tbody", null, ms.map((m) => h("tr", {
          class: "clk" + (selected === m.p.key ? " sel" : ""), tabindex: "0",
          onclick: () => openDetail(m.p.key), onkeydown: (e) => { if (e.key === "Enter") openDetail(m.p.key); },
        },
          h("td", { class: "pname" }, m.p.name, m.degree ? h("small", null, m.degree) : null),
          h("td", null, m.college),
          h("td", null, pill(m)),
          h("td", null, meter(m.completion, `${m.filled} من ${m.total} بنداً`)),
          h("td", { class: "n" }, `${m.attDone}/${m.attTotal}`),
          scoreCell(m.govSelf), scoreCell(m.govQa),
          h("td", { class: "n", dir: "ltr" }, m.gap == null ? "—" : (m.gap > 0 ? "+" : "") + f1(m.gap)),
          h("td", { class: "n" }, m.reviewTotal ? `${m.reviewed}/${m.reviewTotal}` : "—"),
          h("td", { class: "n" }, m.fac ? f0(m.fac) : "—"),
          h("td", { class: "n" }, f0(m.adm)), h("td", { class: "n" }, f0(m.grad)),
          h("td", { class: "n" }, fp(m.empIn)), h("td", { class: "n" }, fp(m.wdRate)),
          h("td", { class: "n" }, m.alerts.length ? h("span", { class: "alert-n" }, m.alerts.length) : "—")))))));
  }

  function legend() {
    return h("div", { class: "hm-legend small" }, h("span", null, "المتوسط:"),
      [1, 2, 3, 4].map((l) => h("span", null, h("i", { class: "hm l" + l }), SCALE.find((s) => s.v === l).label)));
  }
  let govMode = "self";
  function govHeat(ms) {
    const tg = (k, t) => h("button", { type: "button", class: "btn small " + (govMode === k ? "primary" : "line"), onclick: () => { govMode = k; render(); } }, t);
    return h("section", { class: "panel dpanel" },
      h("div", { class: "dp-head" }, h("h2", null, "الحوكمة حسب المحور"),
        h("div", { class: "seg" }, tg("self", "تقدير الدائرة"), tg("qa", "تقدير الجودة"))),
      h("p", { class: "muted small" }, "متوسط تقديرات بنود كل محور من محاور حوكمة البرنامج على سلّم 1–4 كما في النموذج."),
      h("div", { class: "tbl-wrap" }, h("table", { class: "grid heat" },
        h("thead", null, h("tr", null, h("th", null, "البرنامج"), govGroups.map((g) => h("th", { title: g.title }, (g.i + 1) + ". " + g.short)), h("th", null, "الكل"))),
        h("tbody", null, ms.map((m) => h("tr", null, h("td", { class: "pname" }, m.p.name),
          m.govGroups.map((x) => scoreCell(govMode === "self" ? x.self : x.qa)),
          scoreCell(govMode === "self" ? m.govSelf : m.govQa)))),
        ms.length > 1 ? h("tfoot", null, h("tr", null, h("td", null, "متوسط البرامج"),
          govGroups.map((g, i) => scoreCell(avg(ms.map((m) => (govMode === "self" ? m.govGroups[i].self : m.govGroups[i].qa))))),
          scoreCell(avg(ms.map((m) => (govMode === "self" ? m.govSelf : m.govQa)))))) : null)),
      legend());
  }

  function secHeat(ms) {
    const cls = (v) => (v == null ? "na" : v >= 100 ? "c4" : v >= 67 ? "c3" : v >= 34 ? "c2" : v > 0 ? "c1" : "c0");
    return h("section", { class: "panel dpanel" },
      h("div", { class: "dp-head" }, h("h2", null, "اكتمال الأقسام")),
      h("p", { class: "muted small" }, "نسبة البنود المعبّأة في كل قسم من أقسام النموذج الأحد عشر."),
      h("div", { class: "tbl-wrap" }, h("table", { class: "grid heat" },
        h("thead", null, h("tr", null, h("th", null, "البرنامج"), S.sections.map((s) => h("th", { title: s.title }, s.num + ". " + s.title)))),
        h("tbody", null, ms.map((m) => h("tr", null, h("td", { class: "pname" }, m.p.name),
          m.secs.map((x) => h("td", { class: "hm " + cls(x.pct), title: `${x.d} من ${x.t}` }, fp(x.pct)))))))));
  }

  function openDetail(key) {
    selected = selected === key ? null : key;
    render();
    if (selected) document.getElementById("detail").scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function detail(m) {
    const p = m.p, rv = p.review;
    const bars = (items) => h("div", { class: "bars" }, items.map(([label, v, txt]) =>
      h("div", { class: "bar-row" }, h("span", { class: "bl" }, label), h("span", { class: "bt" }, h("i", { style: `width:${Math.max(0, Math.min(100, v || 0))}%` })), h("b", null, txt))));
    const dual = h("div", { class: "dual" },
      h("div", { class: "dual-legend small" }, h("span", null, h("i", { class: "sw self" }), "تقدير الدائرة"), h("span", null, h("i", { class: "sw qa" }), "تقدير الجودة")),
      m.govGroups.map((x) => h("div", { class: "dual-row" }, h("span", { class: "bl", title: x.g.title }, (x.g.i + 1) + ". " + x.g.short),
        h("div", { class: "dual-bars" },
          h("span", { class: "bt self", title: "الدائرة: " + f1(x.self) }, h("i", { style: `width:${(x.self || 0) * 25}%` }), h("b", null, f1(x.self))),
          h("span", { class: "bt qa", title: "الجودة: " + f1(x.qa) }, h("i", { style: `width:${(x.qa || 0) * 25}%` }), h("b", null, f1(x.qa)))))));
    const distTotal = m.dist ? sum(m.dist.map((d) => d.n)) : 0;
    return h("section", { class: "panel dpanel detail", id: "detail" },
      h("div", { class: "dp-head" }, h("div", null, h("small", { class: "muted" }, m.college + (m.degree ? " · " + m.degree : "")), h("h2", null, p.name)),
        h("div", { class: "seg" },
          h("button", { type: "button", class: "btn small line danger", onclick: () => { if (confirm("إزالة «" + p.name + "» من اللوحة؟")) { delete st.programs[p.key]; selected = null; save(); render(); } } }, "إزالة من اللوحة"),
          h("button", { type: "button", class: "btn small line", onclick: () => { selected = null; render(); } }, "إغلاق"))),
      h("p", { class: "muted small" },
        "آخر حفظ لنموذج البرنامج: " + (p.sub.savedAt ? new Date(p.sub.savedAt).toLocaleDateString("ar-EG-u-nu-latn") : "غير معروف"),
        rv ? " · تقييم الجودة: " + (rv.reviewer || "بدون اسم مقيّم") + (rv.reviewedAt ? " بتاريخ " + new Date(rv.reviewedAt).toLocaleDateString("ar-EG-u-nu-latn") : "") : " · لم يُضَف ملف تقييم جودة بعد"),
      h("div", { class: "kpis compact" },
        tile("اكتمال النموذج", fp(m.completion), `${m.filled} من ${m.total} بنداً`),
        tile("الملحقات المرفوعة", `${m.attDone} من ${m.attTotal}`),
        tile("بنود الحوكمة المقدَّرة ذاتياً", `${m.govSelfN} من ${govIds.length}`),
        tile("متوسط تقديرات الجودة (كل البنود)", of4(m.qaAll), m.reviewTotal ? `${m.reviewed} من ${m.reviewTotal} بنداً مقدَّراً` : ""),
        tile("هيئة التدريس", f0(m.fac), m.fac ? `${m.facFull} متفرغ · ${m.facFemale} إناث` : ""),
        tile("الطلبة لكل عضو هيئة تدريس", f1(m.ratio), "من جدول 8-ب"),
        tile("المقبولون", f0(m.adm), m.admFemale == null ? "" : `${fp(m.admFemale)} إناث`),
        tile("الخريجون", f0(m.grad), m.gradFemale == null ? "" : `${fp(m.gradFemale)} إناث`),
        tile("التوظيف في التخصص", fp(m.empIn), m.jobsN ? `من ${m.jobsN} خريجاً · يعمل عموماً ${fp(m.empAny)}` : ""),
        tile("الانسحاب / التعثر", `${fp(m.wdRate)} / ${fp(m.strRate)}`, "من إجمالي الطلبة الملتحقين المُدخل"),
        tile("مؤشرات البيئة التعليمية بـ«نعم»", fp(m.envYes), m.envN ? `${m.envN} من ${m.envTotal} مؤشراً مُجاباً` : "لم تُعبّأ"),
        tile("ساعات الخطة", f0(m.hours ?? m.totalHours), m.trn != null ? `منها تدريب ${m.trn} ساعات معتمدة` : "")),
      h("div", { class: "detail-grid" },
        h("div", null, h("h3", null, "الحوكمة حسب المحور (1–4)"), dual),
        h("div", null, h("h3", null, "اكتمال الأقسام"), bars(m.secs.map((x) => [x.s.num + ". " + x.s.title, x.pct, `${x.d}/${x.t}`])))),
      h("div", { class: "detail-grid" },
        h("div", null, h("h3", null, "توزيع تقديرات وحدة الجودة"),
          m.dist && distTotal ? bars(m.dist.map((d) => [d.s.v === "na" ? d.s.label : d.s.v + " — " + d.s.label, pct(d.n, distTotal), String(d.n)]))
            : h("p", { class: "muted small" }, "لا توجد تقديرات من وحدة الجودة بعد.")),
        h("div", null, h("h3", null, "هيئة التدريس حسب المرتبة"),
          m.byRank.length ? bars(m.byRank.map((x) => [rankShort(x.r), pct(x.n, m.fac), String(x.n)])) : h("p", { class: "muted small" }, "لم يُعبّأ جدول هيئة التدريس."),
          m.admYears.length ? [h("h3", null, "المقبولون حسب السنة"), bars(m.admYears.map((x) => [x.y || "—", pct(x.n, Math.max(...m.admYears.map((y) => y.n))), String(x.n)]))] : null)),
      h("h3", null, "تنبيهات اتساق البيانات"),
      m.alerts.length ? h("ul", { class: "alerts" }, m.alerts.map((t) => h("li", null, t)))
        : h("p", { class: "muted small" }, "لا توجد تناقضات حسابية بين الأرقام المُدخلة."),
      rv && rv.overall ? [h("h3", null, "ملاحظة وحدة الجودة العامة"), h("p", { class: "quote" }, rv.overall)] : null);
  }

  function method() {
    const li = (t) => h("li", null, t);
    return h("details", { class: "panel dpanel method" }, h("summary", null, "كيف تُحسب الأرقام؟"),
      h("ul", { class: "small" },
        li("اكتمال النموذج: عدد البنود المعبّأة ÷ عدد بنود النموذج (دون البنود الاختيارية). بنود الحوكمة تُحسب كل بند على حدة."),
        li("الملحقات: عدد الملحقات المطلوبة التي رُفع لها ملف واحد على الأقل ÷ " + attItems.length + "."),
        li("الحوكمة: متوسط التقديرات (1–4) للبنود المقدَّرة فقط. «الفرق» = متوسط (تقدير الجودة − تقدير الدائرة) للبنود التي قُدّرت من الطرفين؛ السالب يعني أن الجودة قدّرت أقل من الدائرة. خيار «لا ينطبق» لا يدخل في المتوسط."),
        li("الطلبة لكل عضو هيئة تدريس: مجموع طلبة السنوات في جدول 8-ب ÷ عدد أعضاء هيئة التدريس في الجدول نفسه."),
        li("المقبولون والخريجون: مجموع الذكور والإناث في السنوات المُدخلة فقط، فقد يختلف عدد السنوات بين البرامج."),
        li("التوظيف في التخصص: مجموع «يعمل في مجال التخصص» ÷ مجموع «عدد الخريجين» في جدول وظائف الخريجين. وفي البطاقة العامة تُجمع أعداد كل البرامج قبل القسمة."),
        li("الانسحاب والتعثر: مجموع المنسحبين (أو المتعثرين) ÷ مجموع «إجمالي الطلبة الملتحقين» في السنوات المُدخلة."),
        li("تنبيهات الاتساق: مقارنة بين أرقام أدخلها البرنامج نفسه (مثل نسبة مُدخلة ونسبة ناتجة عن الأعداد)، ولا تعني حكماً على جودة البرنامج.")));
  }

  function emptyState() {
    const dz = h("div", { class: "dropzone panel" },
      h("h2", null, "أضف ملفات البرامج"),
      h("p", { class: "muted" }, "اسحب إلى هنا ملفات التقييم الذاتي التي تصدّرها البرامج، و/أو ملفات تقييم وحدة الجودة. يمكن إضافة عدة ملفات دفعة واحدة؛ ملف تقييم الجودة يحتوي إجابات البرنامج أيضاً."),
      h("button", { type: "button", class: "btn primary", onclick: pickMany }, "اختيار ملفات"),
      h("p", { class: "muted small" }, "تبقى الأرقام على هذا الجهاز فقط ولا تُرسل إلى أي خادم."));
    return dz;
  }

  /* ---------- CSV (يفتح في Excel) ---------- */
  function exportCsv() {
    const ms = list().map(metrics);
    const head = ["البرنامج", "الكلية", "الدرجة", "الحالة", "اكتمال النموذج %", "الملحقات المرفوعة", "الملحقات المطلوبة",
      "الحوكمة - الدائرة", "الحوكمة - الجودة", "الفرق", ...govGroups.map((g) => "محور " + (g.i + 1) + " دائرة"), ...govGroups.map((g) => "محور " + (g.i + 1) + " جودة"),
      "بنود مقدَّرة من الجودة", "هيئة التدريس", "متفرغون", "إناث (هيئة التدريس)", "الطلبة لكل عضو", "المقبولون", "إناث المقبولين %",
      "الخريجون", "التوظيف بالتخصص %", "الانسحاب %", "التعثر %", "مؤشرات البيئة نعم %", "عدد التنبيهات"];
    const r1 = (v) => (v == null ? "" : Math.round(v * 10) / 10);
    const data = ms.map((m) => [m.p.name, m.college, m.degree, STATUS[m.status].t, r1(m.completion), m.attDone, m.attTotal,
      r1(m.govSelf), r1(m.govQa), r1(m.gap), ...m.govGroups.map((x) => r1(x.self)), ...m.govGroups.map((x) => r1(x.qa)),
      m.reviewed ?? "", m.fac, m.facFull, m.facFemale, r1(m.ratio), m.adm ?? "", r1(m.admFemale),
      m.grad ?? "", r1(m.empIn), r1(m.wdRate), r1(m.strRate), r1(m.envYes), m.alerts.length]);
    const esc = (v) => { const s = String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    const csv = "\ufeff" + [head, ...data].map((r) => r.map(esc).join(",")).join("\r\n");
    const a = h("a", { href: URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" })), download: "متابعة-البرامج-" + QA.today() + ".csv" });
    document.body.append(a); a.click(); a.remove();
  }

  /* ---------- wiring ---------- */
  document.getElementById("btnAdd").addEventListener("click", pickMany);
  document.getElementById("btnCsv").addEventListener("click", exportCsv);
  document.getElementById("btnPrint").addEventListener("click", () => window.print());
  document.getElementById("btnSample").addEventListener("click", () => {
    ingest(QA.clone(window.QA_SAMPLE_TAX), "مثال"); save(); render(); QA.toast("أُضيف مثال برنامج الضرائب");
  });
  document.getElementById("btnClear").addEventListener("click", () => {
    if (!confirm("إزالة كل البرامج من اللوحة على هذا الجهاز؟ (لا يؤثر ذلك على ملفات البرامج نفسها)")) return;
    st = { programs: {} }; selected = null; save(); render();
  });
  document.addEventListener("dragover", (e) => { e.preventDefault(); document.body.classList.add("dragging"); });
  document.addEventListener("dragleave", (e) => { if (!e.relatedTarget) document.body.classList.remove("dragging"); });
  document.addEventListener("drop", (e) => {
    e.preventDefault(); document.body.classList.remove("dragging");
    const fs = [...(e.dataTransfer.files || [])].filter((f) => /\.json$/i.test(f.name));
    if (fs.length) addFiles(fs);
  });
  window.QA_DASH = { addFiles, ingest, metrics, render, state: () => st };
  render();
})();
