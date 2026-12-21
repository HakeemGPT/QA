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
  const fp = (v) => (v == null ? "—" : "\u2066" + f0(v) + "%\u2069"); // عزل اتجاه النص كي لا تظهر «%54»
  // يوحّد تسمية السنة الأكاديمية (مثلاً «فصل اول 2026/2027» ← 2026/2027) لجمع السنوات بين البرامج
  const yearKey = (label) => {
    const t = String(label || "").trim();
    const mm = t.match(/(\d{4})\s*[\/\-]\s*(\d{2,4})/);
    if (mm) { const b = mm[2].length === 2 ? mm[1].slice(0, 2) + mm[2] : mm[2]; return { k: mm[1] + "/" + b, o: Number(mm[1]), partial: t !== mm[0] ? t : "" }; }
    const y = t.match(/(\d{4})/);
    return y ? { k: y[1], o: Number(y[1]), partial: t !== y[1] ? t : "" } : null;
  };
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
  // الحالة: دورات تقييم، ولكل دورة برامجها. تُحفظ في IndexedDB (مساحة أكبر من localStorage).
  const db = (() => {
    let p;
    const open = () => p || (p = new Promise((res, rej) => {
      const r = indexedDB.open("qa-dashboard", 1);
      r.onupgradeneeded = () => r.result.createObjectStore("kv");
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    }));
    const tx = (mode, fn) => open().then((d) => new Promise((res, rej) => {
      const t = d.transaction("kv", mode); const q = fn(t.objectStore("kv"));
      t.oncomplete = () => res(q && q.result); t.onerror = () => rej(t.error);
    }));
    return { get: (k) => tx("readonly", (o) => o.get(k)), set: (k, v) => tx("readwrite", (o) => o.put(v, k)) };
  })();
  const newCycle = (name) => ({ id: "c" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name, programs: {}, createdAt: new Date().toISOString() });
  const fresh = () => { const c = newCycle("دورة " + new Date().getFullYear()); return { cycles: [c], current: c.id }; };
  let st = fresh();
  async function load() {
    try {
      const v = await db.get("state");
      if (v && v.cycles && v.cycles.length) return v;
      // ترحيل من النسخة الأولى من اللوحة (localStorage)
      const old = JSON.parse(localStorage.getItem(KEY) || "null");
      if (old && old.programs && Object.keys(old.programs).length) { const f = fresh(); f.cycles[0].programs = old.programs; return f; }
    } catch (e) { /* يبدأ فارغاً */ }
    return fresh();
  }
  function save() {
    return db.set("state", st).then(() => { localStorage.removeItem(KEY); setState("حُفظت اللوحة على هذا الجهاز"); })
      .catch(() => setState("تعذّر الحفظ على هذا الجهاز — احفظ نسخة احتياطية"));
  }
  const setState = (t) => (document.getElementById("saveState").textContent = t);
  const cycle = (id) => st.cycles.find((c) => c.id === (id || st.current)) || st.cycles[0];
  const P = (id) => cycle(id).programs;
  const list = (id) => Object.values(P(id)).sort((a, b) => a.name.localeCompare(b.name, "ar"));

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
    const progs = P();
    const cur = progs[key] || { key, name, sub: null, review: null };
    const lean = { answers: sub.answers, savedAt: sub.savedAt || null };
    // نحتفظ بأحدث نسخة من إجابات البرنامج
    if (!cur.sub || !cur.sub.savedAt || !lean.savedAt || lean.savedAt >= cur.sub.savedAt) cur.sub = lean;
    if (review && (!cur.review || !cur.review.reviewedAt || (review.reviewedAt || "") >= cur.review.reviewedAt)) cur.review = review;
    cur.name = name; cur.updatedAt = new Date().toISOString();
    progs[key] = cur;
    return { name, kind: review ? "تقييم جودة" : "تقييم ذاتي" };
  }

  async function addFiles(fileList) {
    const done = [], errs = [];
    for (const f of fileList) {
      try {
        const d = await QA.readJsonFile(f);
        if (d && d.type === "qa-dashboard") { restoreBackup(d); continue; }
        done.push(ingest(d, f.name));
      } catch (e) { errs.push(e.message); }
    }
    save(); render();
    if (done.length) QA.toast("أُضيف " + done.length + " ملف إلى «" + cycle().name + "»");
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

    // بيانات سنوية للرسوم: لكل سنة أكاديمية قيمها كما أدخلها البرنامج
    const byYear = (list, f) => {
      const out = {};
      rows(list).forEach((r) => {
        if (!r) return; const y = yearKey(r.year); const v = f(r);
        if (!y || v == null) return;
        const o = out[y.k] || (out[y.k] = { o: y.o, partial: [] });
        Object.entries(v).forEach(([k, x]) => (o[k] = (o[k] || 0) + x));
        if (y.partial) o.partial.push(y.partial);
      });
      return out;
    };
    const hasMF = (r) => num(r.m) != null || num(r.f) != null;
    m.ty = {
      adm: byYear(a.stu_adm, (r) => (hasMF(r) ? { n: (num(r.m) || 0) + (num(r.f) || 0) } : null)),
      grad: byYear(a.stu_grad, (r) => (hasMF(r) ? { n: (num(r.m) || 0) + (num(r.f) || 0) } : null)),
      emp: byYear(a.stu_jobs, (r) => (num(r.n) ? { n: num(r.n), x: num(r.in) || 0 } : null)),
      wd: byYear(a.stu_status, (r) => (num(r.all) && num(r.wd) != null ? { n: num(r.all), x: num(r.wd) } : null)),
    };
    m.wdX = sum(sts.map((r) => r.wd)); m.wdN = all;
    m.empX = sum(jobs.map((r) => r.in));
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
    document.getElementById("btnBackup").hidden = !st.cycles.some((c) => Object.keys(c.programs).length);
    const head = h("div", { class: "dash-head" }, h("h1", null, "متابعة ملفات التقييم الذاتي للبرامج"),
      h("p", { class: "muted" }, "تُحسب الأرقام تلقائياً من ملفات البرامج وملفات تقييم وحدة الجودة المضافة إلى هذه اللوحة. أضف ملفاً أحدث لأي برنامج فتُحدَّث أرقامه."),
      cycleBar());
    if (!has) { main.replaceChildren(head, emptyState()); return; }

    const ms = progs.map(metrics);
    const colleges = [...new Set(ms.map((m) => m.college))].sort((a, b) => a.localeCompare(b, "ar"));
    const degrees = [...new Set(ms.map((m) => m.degree).filter(Boolean))];
    const match = (m) => (!flt.college || m.college === flt.college) && (!flt.degree || m.degree === flt.degree) && (!flt.q || m.p.name.includes(flt.q));
    const view = ms.filter((m) => match(m) && (!flt.status || m.status === flt.status));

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
      head,
      filters,
      kpis(view),
      view.length ? programTable(view) : h("p", { class: "panel muted" }, "لا توجد برامج تطابق التصفية."),
      selected && P()[selected] ? detail(metrics(P()[selected])) : null,
      view.length ? priorities(view) : null,
      view.length ? trends(view) : null,
      compare(view, match),
      view.length ? govHeat(view) : null,
      view.length ? secHeat(view) : null,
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
      h("div", { class: "dp-head" }, h("h2", null, "البرامج"),
        h("div", { class: "seg" }, h("span", { class: "muted small" }, "اضغط على برنامج لعرض تفاصيله"),
          h("button", { type: "button", class: "btn small line", onclick: () => openReports(ms) }, `تقارير النواقص (${ms.length})`))),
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
          h("button", { type: "button", class: "btn small primary", onclick: () => openReports([m]) }, "تقرير النواقص"),
          h("button", { type: "button", class: "btn small line danger", onclick: () => { if (confirm("إزالة «" + p.name + "» من اللوحة؟")) { delete P()[p.key]; selected = null; save(); render(); } } }, "إزالة من اللوحة"),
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
          m.byRank.length ? bars(m.byRank.map((x) => [rankShort(x.r), pct(x.n, m.fac), String(x.n)])) : h("p", { class: "muted small" }, "لم يُعبّأ جدول هيئة التدريس."))),
      h("h3", null, "الاتجاهات عبر السنوات"), trends([m], true),
      h("h3", null, "تنبيهات اتساق البيانات"),
      m.alerts.length ? h("ul", { class: "alerts" }, m.alerts.map((t) => h("li", null, t)))
        : h("p", { class: "muted small" }, "لا توجد تناقضات حسابية بين الأرقام المُدخلة."),
      rv && rv.overall ? [h("h3", null, "ملاحظة وحدة الجودة العامة"), h("p", { class: "quote" }, rv.overall)] : null);
  }

  /* ---------- دورات التقييم ---------- */
  let cycEdit = null; // "new" | "rename" | null
  function cycleBar() {
    const c = cycle();
    const editor = () => {
      const inp = h("input", { type: "text", class: "cyc-input", value: cycEdit === "rename" ? c.name : "", placeholder: "اسم الدورة، مثلاً: 2026/2027" });
      const ok = () => {
        const v = inp.value.trim(); if (!v) return inp.focus();
        if (cycEdit === "new") { const n = newCycle(v); st.cycles.push(n); st.current = n.id; selected = null; cmpWith = null; }
        else c.name = v;
        cycEdit = null; save(); render();
      };
      inp.addEventListener("keydown", (e) => { if (e.key === "Enter") ok(); if (e.key === "Escape") { cycEdit = null; render(); } });
      setTimeout(() => inp.focus(), 0);
      return [inp, h("button", { type: "button", class: "btn small primary", onclick: ok }, cycEdit === "new" ? "إنشاء" : "حفظ"),
        h("button", { type: "button", class: "btn small line", onclick: () => { cycEdit = null; render(); } }, "إلغاء")];
    };
    return h("div", { class: "cycles" },
      h("span", { class: "cyc-l" }, "دورة التقييم"),
      cycEdit ? editor() : [
        h("select", { onchange: (e) => { st.current = e.target.value; selected = null; cmpWith = null; save(); render(); } },
          st.cycles.map((x) => h("option", { value: x.id, selected: x.id === c.id }, x.name + " (" + Object.keys(x.programs).length + ")"))),
        h("button", { type: "button", class: "btn small line", onclick: () => { cycEdit = "new"; render(); } }, "دورة جديدة"),
        h("button", { type: "button", class: "btn small line", onclick: () => { cycEdit = "rename"; render(); } }, "إعادة تسمية"),
        st.cycles.length > 1 ? h("button", { type: "button", class: "btn small line danger", onclick: () => {
          if (!confirm("حذف «" + c.name + "» وكل برامجها من اللوحة؟ (لا يؤثر على ملفات البرامج نفسها)")) return;
          st.cycles = st.cycles.filter((x) => x.id !== c.id); st.current = st.cycles[st.cycles.length - 1].id; selected = null; cmpWith = null; save(); render();
        } }, "حذف الدورة") : null,
        h("span", { class: "muted small" }, "الملفات المضافة تدخل في الدورة المختارة.")]);
  }

  /* ---------- أولويات التحسين ---------- */
  let prioMode = "qa", prioAll = false;
  const clip = (t, n) => (t.length > n ? t.slice(0, n - 1) + "…" : t);
  function priorities(ms) {
    const low = SCALE.filter((s) => s.v <= 2);
    const units = prioMode === "qa" ? allUnits : allUnits.filter((u) => u.rubric);
    const scoreOf = (m, u) => {
      if (prioMode === "qa") { const r = m.p.review && m.p.review.ratings[u.rid]; return r && typeof r.score === "number" ? { v: r.score, c: r.comment || "" } : null; }
      const v = num((m.a.gov_self || {})[u.rid]); return v == null ? null : { v, c: "" };
    };
    const items = units.map((u) => {
      const rated = ms.map((m) => ({ m, s: scoreOf(m, u) })).filter((x) => x.s);
      const weak = rated.filter((x) => x.s.v <= 2).sort((a, b) => a.s.v - b.s.v);
      return { u, rated, weak, mean: avg(rated.map((x) => x.s.v)) };
    }).filter((x) => x.weak.length).sort((a, b) => b.weak.length - a.weak.length || a.mean - b.mean);
    const reviewedN = ms.filter((m) => m.p.review).length;
    const shown = prioAll ? items : items.slice(0, 12);
    const tg = (k, t) => h("button", { type: "button", class: "btn small " + (prioMode === k ? "primary" : "line"), onclick: () => { prioMode = k; prioAll = false; render(); } }, t);
    const body = prioMode === "qa" && !reviewedN
      ? h("p", { class: "muted small" }, "لم يُضَف بعد أي ملف تقييم من وحدة الجودة للبرامج المعروضة. يمكن عرض تقديرات الدوائر لبنود الحوكمة من الزر أعلاه.")
      : !items.length ? h("p", { class: "muted small" }, "لا توجد بنود قُدِّرت بـ 1 أو 2 في البرامج المعروضة.")
        : [h("div", { class: "tbl-wrap" }, h("table", { class: "grid prio" },
          h("thead", null, h("tr", null, h("th", null, "البند"), h("th", null, "البرامج الضعيفة فيه"), h("th", null, "متوسط التقدير"), h("th", null, "البرامج وتقديراتها"))),
          h("tbody", null, shown.map((x) => {
            const comments = x.weak.filter((w) => w.s.c);
            return h("tr", null,
              h("td", { class: "pq", title: x.u.title }, h("small", null, x.u.sec.num + ". " + x.u.sec.title), clip(x.u.title, 150)),
              h("td", { class: "n" }, meter(pct(x.weak.length, x.rated.length)), h("small", { class: "muted" }, `${x.weak.length} من ${x.rated.length} برنامج مقدَّر`)),
              h("td", { class: "n" }, f1(x.mean)),
              h("td", null, h("div", { class: "pchips" }, x.weak.map((w) => h("span", { class: "pchip s" + w.s.v, title: SCALE.find((s) => s.v === w.s.v).label }, w.m.p.name, h("b", null, w.s.v)))),
                comments.length ? h("details", { class: "pcom" }, h("summary", null, "ملاحظات المقيّمين (" + comments.length + ")"),
                  h("ul", null, comments.map((w) => h("li", null, h("b", null, w.m.p.name + ": "), w.s.c)))) : null));
          })))),
        items.length > 12 ? h("button", { type: "button", class: "btn small line", style: "margin-top:10px", onclick: () => { prioAll = !prioAll; render(); } },
          prioAll ? "عرض أول 12 فقط" : `عرض كل البنود (${items.length})`) : null];
    return h("section", { class: "panel dpanel", id: "prio" },
      h("div", { class: "dp-head" }, h("h2", null, "أولويات التحسين على مستوى الجامعة"),
        h("div", { class: "seg" }, tg("qa", "تقدير وحدة الجودة"), tg("self", "تقدير الدوائر (الحوكمة)"))),
      h("p", { class: "muted small" }, `البنود التي قُدِّرت بـ ${low.map((s) => s.v + " (" + s.label + ")").join(" أو ")}، مرتّبة حسب عدد البرامج. تكرار البند في برامج كثيرة يدل على حاجة عامة لا تخص برنامجاً واحداً.`),
      body);
  }

  /* ---------- تقرير النواقص ---------- */
  const condRx = /[اإ]ن\s*وجد/;
  function missing(m) {
    const secs = S.sections.map((s) => ({ s, items: QA.units(s).filter((u) => !u.optional && !QA.unitFilled(m.a, u)).map((u) => u.title) })).filter((x) => x.items.length);
    const att = m.a.def_attach || {};
    const miss = attItems.map((t, i) => ({ t, done: !!(att[i] && (att[i].files || []).length) })).filter((x) => !x.done).map((x) => x.t);
    return { secs, attReq: miss.filter((t) => !condRx.test(t)), attCond: miss.filter((t) => condRx.test(t)), alerts: m.alerts };
  }
  function reportEl(m) {
    const x = missing(m);
    const nothing = !x.secs.length && !x.attReq.length && !x.alerts.length;
    return h("article", { class: "rep" },
      h("header", { class: "rep-head" }, h("img", { src: "assets/logo.png", alt: "" }),
        h("div", null, h("small", null, "نائب الرئيس للتطوير والتخطيط — متابعة التقييم الذاتي"), h("h2", null, "تقرير النواقص: " + m.p.name),
          h("p", null, [m.college, m.degree, cycle().name, "بتاريخ " + new Date().toLocaleDateString("ar-EG-u-nu-latn")].filter(Boolean).join(" · ")))),
      h("p", { class: "rep-sum" }, `اكتمل ${fp(m.completion)} من النموذج (${m.filled} من ${m.total} بنداً) · الملحقات المرفوعة ${m.attDone} من ${m.attTotal}` + (x.alerts.length ? ` · ${x.alerts.length} تنبيه في اتساق الأرقام` : "")),
      nothing ? h("p", null, "لا توجد نواقص: كل بنود النموذج معبّأة، والملحقات المطلوبة مرفوعة، ولا تناقضات حسابية.") : null,
      x.secs.length ? [h("h3", null, "بنود لم تُعبّأ"), x.secs.map((g) => h("div", { class: "rep-sec" }, h("h4", null, g.s.num + ". " + g.s.title + " (" + g.items.length + ")"),
        h("ul", null, g.items.map((t) => h("li", null, clip(t, 220), condRx.test(t) ? h("span", { class: "muted" }, " — إن انطبق على البرنامج") : null)))))] : null,
      x.attReq.length ? [h("h3", null, "ملحقات مطلوبة لم تُرفع"), h("ul", null, x.attReq.map((t) => h("li", null, t)))] : null,
      x.attCond.length ? [h("h3", null, "ملحقات تُرفع إن انطبقت على البرنامج"), h("ul", { class: "muted" }, x.attCond.map((t) => h("li", null, t)))] : null,
      x.alerts.length ? [h("h3", null, "أرقام تحتاج إلى مراجعة"), h("ul", null, x.alerts.map((t) => h("li", null, t)))] : null,
      h("p", { class: "rep-foot" }, "أُعدّ هذا التقرير تلقائياً من ملف التقييم الذاتي الذي سلّمه البرنامج."));
  }
  const reportText = (m) => [...reportEl(m).querySelectorAll("h2,h3,h4,p,li")].map((e) => (e.tagName === "LI" ? "- " : e.tagName === "H3" ? "\n" : "") + e.textContent.trim()).join("\n");
  function openReports(ms) {
    const close = () => { ov.remove(); document.body.classList.remove("rep-open"); };
    const ov = h("div", { class: "rep-overlay" },
      h("div", { class: "rep-bar" },
        h("strong", null, ms.length === 1 ? "تقرير النواقص" : `تقارير النواقص (${ms.length} برنامج)`),
        h("span", { class: "spacer" }),
        ms.length === 1 ? h("button", { type: "button", class: "btn ghost", onclick: () => navigator.clipboard.writeText(reportText(ms[0])).then(() => QA.toast("نُسخ نص التقرير — الصقه في رسالة"), () => QA.toast("تعذّر النسخ")) }, "نسخ النص") : null,
        h("button", { type: "button", class: "btn primary", onclick: () => window.print() }, "طباعة / PDF"),
        h("button", { type: "button", class: "btn ghost", onclick: close }, "إغلاق")),
      h("div", { class: "rep-list" }, ms.map(reportEl)));
    ov.addEventListener("keydown", (e) => { if (e.key === "Escape") close(); });
    document.body.append(ov); document.body.classList.add("rep-open"); ov.tabIndex = -1; ov.focus();
  }

  /* ---------- الرسوم عبر السنوات ---------- */
  const SVGNS = "http://www.w3.org/2000/svg";
  const sv = (tag, attrs, ...kids) => { const e = document.createElementNS(SVGNS, tag); Object.entries(attrs || {}).forEach(([k, v]) => v != null && e.setAttribute(k, v)); kids.flat().forEach((k) => k != null && e.append(k)); return e; };
  let tip;
  const showTip = (ev, lines) => {
    if (!tip) { tip = h("div", { class: "ctip", role: "tooltip" }); document.body.append(tip); }
    tip.replaceChildren(...lines.map((l, i) => h(i ? "span" : "b", null, l)));
    tip.style.display = "block";
    const r = tip.getBoundingClientRect();
    tip.style.left = Math.min(window.innerWidth - r.width - 8, Math.max(8, ev.clientX - r.width / 2)) + "px";
    tip.style.top = Math.max(8, ev.clientY - r.height - 14) + "px";
  };
  const hideTip = () => tip && (tip.style.display = "none");
  const niceStep = (v, int) => { if (v <= 0) return 1; const p = Math.pow(10, Math.floor(Math.log10(v))); const n = v / p; const st = (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p; return int ? Math.max(1, Math.round(st)) : st; };

  // يجمع بيانات سنة بسنة من عدة برامج
  function series(ms, key, rate) {
    const out = {};
    ms.forEach((m) => Object.entries(m.ty[key]).forEach(([k, v]) => {
      const o = out[k] || (out[k] = { k, o: v.o, n: 0, x: 0, progs: 0, partial: [] });
      o.n += v.n || 0; o.x += v.x || 0; o.progs++; o.partial.push(...v.partial);
    }));
    // السنوات الناقصة بين أول سنة وآخرها تظهر فارغة بدل أن تختفي
    const pair = /^\d{4}\/\d{4}$/;
    const os = Object.values(out).filter((o) => pair.test(o.k)).map((o) => o.o);
    for (let y = Math.min(...os) + 1; os.length && y < Math.max(...os); y++) {
      const k = y + "/" + (y + 1);
      if (!out[k] && !Object.values(out).some((o) => o.o === y)) out[k] = { k, o: y, n: 0, x: 0, progs: 0, partial: [], gap: true };
    }
    return Object.values(out).sort((a, b) => a.o - b.o || a.k.localeCompare(b.k))
      .map((o) => Object.assign(o, { y: o.gap ? null : rate ? (o.n ? (o.x / o.n) * 100 : null) : o.n }));
  }
  function chart(pts, o) {
    const W = 480, H = 220, L = 44, R = 10, T = 22, B = 34;
    const data = pts.filter((p) => p.y != null);
    if (!data.length) return h("p", { class: "muted small chart-empty" }, "لا توجد بيانات سنوية.");
    const top = Math.max(...data.map((p) => p.y)) || 1;
    const stp = niceStep(top / 4, !o.rate);
    const max = o.rate ? Math.min(100, Math.ceil(top / stp) * stp) : Math.ceil(top / stp) * stp;
    const step = (W - L - R) / pts.length;
    const X = (i) => L + step * i + step / 2, Y = (v) => T + (H - T - B) * (1 - v / max);
    const g = sv("svg", { viewBox: `0 0 ${W} ${H}`, class: "chart", role: "img", "aria-label": o.title });
    for (let v = 0; v <= max + 1e-9; v += stp) {
      const y = Y(v);
      g.append(sv("line", { x1: L, x2: W - R, y1: y, y2: y, class: v ? "grid" : "base" }),
        sv("text", { x: L - 8, y: y + 4, class: "ax", "text-anchor": "end" }, o.rate ? Math.round(v) + "%" : Math.round(v)));
    }
    pts.forEach((p, i) => g.append(sv("text", { x: X(i), y: H - 12, class: "ax", "text-anchor": "middle" }, p.k)));
    if (o.kind === "bar") {
      const bw = Math.min(34, step * 0.56);
      pts.forEach((p, i) => {
        if (p.y == null || !p.y) return;
        const x = X(i) - bw / 2, y = Y(p.y), y0 = Y(0), r = Math.min(4, (y0 - y) / 2);
        g.append(sv("path", { class: "mark", d: `M${x},${y0}V${y + r}Q${x},${y} ${x + r},${y}H${x + bw - r}Q${x + bw},${y} ${x + bw},${y + r}V${y0}Z` }));
      });
    } else {
      let seg = [];
      const flush = () => { if (seg.length > 1) g.append(sv("polyline", { class: "line", points: seg.join(" ") })); seg = []; };
      pts.forEach((p, i) => (p.y == null ? flush() : seg.push(X(i) + "," + Y(p.y)))); flush();
      pts.forEach((p, i) => p.y != null && g.append(sv("circle", { class: "dot", cx: X(i), cy: Y(p.y), r: 4.5 })));
    }
    // تسمية مباشرة لآخر قيمة فقط
    const li = pts.map((p) => p.y != null).lastIndexOf(true);
    if (li >= 0) g.append(sv("text", { x: X(li), y: Y(pts[li].y) - 9, class: "lbl", "text-anchor": "middle" }, o.fmt(pts[li].y)));
    pts.forEach((p, i) => {
      const hit = sv("rect", { x: X(i) - step / 2, y: T - 10, width: step, height: H - T - B + 10, class: "hit" });
      const lines = () => [p.k, o.title + ": " + (p.y == null ? "—" : o.fmt(p.y)),
        p.gap ? "لم يُدخل أي برنامج هذه السنة" : null, o.rate && p.n ? o.base(p) : null, o.multi && !p.gap ? `من ${p.progs} برنامج أدخل هذه السنة` : null,
        p.partial.length ? "يشمل: " + [...new Set(p.partial)].join("، ") : null].filter(Boolean);
      hit.addEventListener("mousemove", (e) => { showTip(e, lines()); hit.classList.add("on"); });
      hit.addEventListener("mouseleave", () => { hideTip(); hit.classList.remove("on"); });
      g.append(hit);
    });
    return g;
  }
  function trendCard(ms, key, o) {
    const pts = series(ms, key, o.rate);
    const tbl = h("details", { class: "ctbl" }, h("summary", null, "عرض كجدول"),
      h("table", { class: "grid" }, h("thead", null, h("tr", null, h("th", null, "السنة"), h("th", null, o.title), o.rate ? h("th", null, "الأساس") : null, o.multi ? h("th", null, "عدد البرامج") : null)),
        h("tbody", null, pts.map((p) => h("tr", null, h("td", null, p.k), h("td", { class: "comp" }, p.y == null ? "—" : o.fmt(p.y)), o.rate ? h("td", null, o.base(p)) : null, o.multi ? h("td", null, p.progs) : null)))));
    return h("div", { class: "ccard" }, h("h3", null, o.title), h("p", { class: "muted small" }, o.sub), chart(pts, o), pts.length ? tbl : null);
  }
  function trends(ms, single) {
    const multi = !single && ms.length > 1;
    const cards = h("div", { class: "cgrid" },
      trendCard(ms, "adm", { title: "الطلبة المقبولون", sub: "ذكور + إناث لكل سنة أكاديمية", kind: "bar", fmt: f0, multi }),
      trendCard(ms, "grad", { title: "الخريجون", sub: "ذكور + إناث لكل دفعة", kind: "bar", fmt: f0, multi }),
      trendCard(ms, "emp", { title: "التوظيف في مجال التخصص", sub: "يعمل في مجال التخصص ÷ عدد الخريجين", kind: "line", rate: true, fmt: fp, multi, base: (p) => `${f0(p.x)} من ${f0(p.n)} خريجاً` }),
      trendCard(ms, "wd", { title: "نسبة الانسحاب", sub: "المنسحبون ÷ إجمالي الطلبة الملتحقين", kind: "line", rate: true, fmt: fp, multi, base: (p) => `${f0(p.x)} من ${f0(p.n)} طالباً` }));
    if (single) return cards;
    return h("section", { class: "panel dpanel" },
      h("div", { class: "dp-head" }, h("h2", null, "الاتجاهات عبر السنوات")),
      h("p", { class: "muted small" }, multi ? "مجموع البرامج المعروضة لكل سنة أكاديمية. يختلف عدد البرامج التي أدخلت كل سنة، ويظهر عددها عند المرور على السنة." : "أرقام البرنامج المعروض لكل سنة أكاديمية."),
      cards);
  }

  /* ---------- المقارنة بين الدورات ---------- */
  let cmpWith = null;
  const CMP = [
    ["اكتمال النموذج", (m) => m.completion, fp],
    ["الملحقات المرفوعة", (m) => m.attDone, f0],
    ["الحوكمة: الدائرة", (m) => m.govSelf, f1],
    ["الحوكمة: الجودة", (m) => m.govQa, f1],
    ["هيئة التدريس", (m) => m.fac || null, f0],
    ["التوظيف بالتخصص", (m) => m.empIn, fp],
    ["الانسحاب", (m) => m.wdRate, fp],
    ["تنبيهات الاتساق", (m) => m.alerts.length, f0],
  ];
  const aggregate = (ms) => ({
    completion: avg(ms.map((m) => m.completion)), attDone: sum(ms.map((m) => m.attDone)),
    govSelf: avg(ms.map((m) => m.govSelf)), govQa: avg(ms.map((m) => m.govQa)), fac: sum(ms.map((m) => m.fac)) || null,
    empIn: pct(sum(ms.map((m) => m.empX)), sum(ms.map((m) => m.jobsN))), wdRate: pct(sum(ms.map((m) => m.wdX)), sum(ms.map((m) => m.wdN))),
    alerts: { length: sum(ms.map((m) => m.alerts.length)) },
  });
  function cmpCell(cur, prev, fmt) {
    if (cur == null && prev == null) return h("td", { class: "n muted" }, "—");
    const d = cur != null && prev != null ? cur - prev : null;
    const dTxt = d == null ? "" : Math.abs(d) < 0.05 ? "دون تغيير" : (d > 0 ? "▲ " : "▼ ") + (fmt === fp ? f0(Math.abs(d)) + " نقطة" : fmt(Math.abs(d)));
    return h("td", { class: "n cmp" }, h("strong", null, cur == null ? "—" : fmt(cur)),
      h("small", null, "سابقاً " + (prev == null ? "—" : fmt(prev))), d != null ? h("small", { class: "delta" + (d > 0.05 ? " up" : d < -0.05 ? " down" : "") }, dTxt) : null);
  }
  function compare(view, match) {
    const others = st.cycles.filter((c) => c.id !== st.current);
    if (!others.length) return null;
    const idx = st.cycles.findIndex((c) => c.id === st.current);
    const other = others.find((c) => c.id === cmpWith) || st.cycles[idx - 1] || others[0];
    const prevMs = list(other.id).map(metrics).filter(match);
    const prevBy = Object.fromEntries(prevMs.map((m) => [m.p.key, m]));
    const keys = [...new Set([...view.map((m) => m.p.key), ...prevMs.map((m) => m.p.key)])];
    const curBy = Object.fromEntries(view.map((m) => [m.p.key, m]));
    const ac = aggregate(view), ap = aggregate(prevMs);
    return h("section", { class: "panel dpanel" },
      h("div", { class: "dp-head" }, h("h2", null, "المقارنة بين دورات التقييم"),
        h("label", { class: "small" }, "«" + cycle().name + "» مقارنةً مع ",
          h("select", { onchange: (e) => { cmpWith = e.target.value; render(); } }, others.map((c) => h("option", { value: c.id, selected: c.id === other.id }, c.name))))),
      h("p", { class: "muted small" }, "الرقم الكبير من الدورة الحالية، و«سابقاً» من الدورة المقارَنة، والسهم يبيّن الفرق. فرق النسب المئوية بالنقاط. تُطابَق البرامج باسمها الكامل كما في النموذج."),
      h("div", { class: "tbl-wrap" }, h("table", { class: "grid dtable cmpt" },
        h("thead", null, h("tr", null, h("th", null, "البرنامج"), CMP.map(([t]) => h("th", null, t)))),
        h("tbody", null, keys.map((k) => {
          const c = curBy[k], p = prevBy[k];
          return h("tr", null, h("td", { class: "pname" }, (c || p).p.name, !c ? h("small", null, "غير موجود في الدورة الحالية") : !p ? h("small", null, "جديد في هذه الدورة") : null),
            CMP.map(([, f, fmt]) => cmpCell(c ? f(c) : null, p ? f(p) : null, fmt)));
        })),
        h("tfoot", null, h("tr", null, h("td", null, "كل البرامج", h("small", { class: "muted" }, ` (${view.length} مقابل ${prevMs.length})`)),
          CMP.map(([, f, fmt]) => cmpCell(f(ac), f(ap), fmt)))))));
  }

  /* ---------- نسخة احتياطية ---------- */
  function exportBackup() {
    QA.download({ type: "qa-dashboard", version: 2, savedAt: new Date().toISOString(), state: st }, "لوحة-المتابعة-نسخة-احتياطية-" + QA.today() + ".json");
  }
  function restoreBackup(d) {
    if (!d.state || !d.state.cycles) throw new Error("ملف النسخة الاحتياطية غير صالح.");
    if (!confirm("استبدال كل بيانات اللوحة على هذا الجهاز بالنسخة الاحتياطية؟")) return;
    st = d.state; selected = null; cmpWith = null;
    QA.toast("استُعيدت النسخة الاحتياطية");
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
        li("تنبيهات الاتساق: مقارنة بين أرقام أدخلها البرنامج نفسه (مثل نسبة مُدخلة ونسبة ناتجة عن الأعداد)، ولا تعني حكماً على جودة البرنامج."),
        li("أولويات التحسين: لكل بند، عدد البرامج التي قُدِّر فيها بـ 1 أو 2 ÷ عدد البرامج التي قُدِّر فيها أصلاً. «لا ينطبق» لا يُحسب."),
        li("الاتجاهات: تُجمع أرقام كل سنة أكاديمية من البرامج المعروضة. «فصل اول 2026/2027» يُحسب ضمن 2026/2027 ويُذكر ذلك عند المرور على السنة. السنة التي لم يُدخلها أي برنامج تظهر فارغة."),
        li("المقارنة بين الدورات: تُطابَق البرامج باسمها الكامل. الفرق في النسب المئوية بالنقاط (مثلاً من 60% إلى 70% = 10 نقاط). صف «كل البرامج» يحسب كل دورة بجميع برامجها."),
        li("تقرير النواقص: البنود غير المعبّأة (دون الاختيارية)، والملحقات غير المرفوعة مع فصل ما كُتب بجانبه «إن وجد»، وتنبيهات الاتساق.")));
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
    const a = h("a", { href: URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" })), download: "متابعة-البرامج-" + QA.safeName(cycle().name) + "-" + QA.today() + ".csv" });
    document.body.append(a); a.click(); a.remove();
  }

  /* ---------- wiring ---------- */
  document.getElementById("btnAdd").addEventListener("click", pickMany);
  document.getElementById("btnCsv").addEventListener("click", exportCsv);
  document.getElementById("btnBackup").addEventListener("click", exportBackup);
  document.getElementById("btnPrint").addEventListener("click", () => window.print());
  document.getElementById("btnSample").addEventListener("click", () => {
    ingest(QA.clone(window.QA_SAMPLE_TAX), "مثال"); save(); render(); QA.toast("أُضيف مثال برنامج الضرائب");
  });
  document.getElementById("btnClear").addEventListener("click", () => {
    if (!confirm("إزالة كل برامج «" + cycle().name + "» من اللوحة؟ (لا يؤثر ذلك على ملفات البرامج نفسها)")) return;
    cycle().programs = {}; selected = null; save(); render();
  });
  document.addEventListener("dragover", (e) => { e.preventDefault(); document.body.classList.add("dragging"); });
  document.addEventListener("dragleave", (e) => { if (!e.relatedTarget) document.body.classList.remove("dragging"); });
  document.addEventListener("drop", (e) => {
    e.preventDefault(); document.body.classList.remove("dragging");
    const fs = [...(e.dataTransfer.files || [])].filter((f) => /\.json$/i.test(f.name));
    if (fs.length) addFiles(fs);
  });
  window.QA_DASH = { addFiles, ingest, metrics, render, save, state: () => st };
  setState("جارٍ التحميل…");
  load().then((v) => { st = v; setState(""); render(); });
})();
