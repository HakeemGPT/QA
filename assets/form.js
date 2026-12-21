/* صفحة تعبئة نموذج التقييم الذاتي للبرنامج */
(function () {
  "use strict";
  const { S, h } = QA;
  const KEY = "qa-self-assessment:v" + S.version;
  let answers = load() || {};
  let ctx, updateNav, saveTimer;
  const files = QA.fileStore("qa-form-files");

  function load() {
    try { const d = JSON.parse(localStorage.getItem(KEY) || "null"); return d && d.answers; } catch (e) { return null; }
  }
  function save() {
    try {
      localStorage.setItem(KEY, JSON.stringify({ savedAt: new Date().toISOString(), answers }));
      document.getElementById("saveState").textContent = "حُفظ تلقائياً على هذا الجهاز " + new Date().toLocaleTimeString("ar", { hour: "2-digit", minute: "2-digit" });
    } catch (e) {
      document.getElementById("saveState").textContent = "تعذّر الحفظ التلقائي — صدّر الملف للاحتفاظ بعملك";
    }
  }
  function onChange() {
    document.getElementById("saveState").textContent = "جارٍ الحفظ…";
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => { save(); updateNav(); }, 400);
    paintName();
  }
  function paintName() {
    const n = QA.programName(answers);
    const el = document.getElementById("progName");
    el.textContent = n || "اسم البرنامج لم يُدخل بعد (القسم 1)";
    el.classList.toggle("placeholder", !n);
    document.title = (n ? n + " — " : "") + "التقييم الذاتي للبرنامج";
  }
  const progress = (sec) => {
    const units = QA.units(sec).filter((u) => !u.optional);
    return [units.filter((u) => QA.unitFilled(answers, u)).length, units.length];
  };

  function render() {
    ctx = QA.makeCtx(answers, { onChange, files });
    const main = document.getElementById("main");
    main.replaceChildren(introPanel(), ...S.sections.map((s) => QA.renderSection(ctx, s)), endPanel());
    updateNav = QA.buildNav(document.getElementById("nav"), progress);
    paintName();
  }

  function introPanel() {
    const it = S.intro;
    return h("div", { class: "panel lead" },
      h("h2", null, it.title),
      h("p", null, it.greeting), h("p", null, it.lead),
      h("details", { class: "help" }, h("summary", null, "طريقة التعبئة والحفظ"),
        h("p", null,
          "يُحفظ ما تكتبه تلقائياً في هذا المتصفح على هذا الجهاز. للانتقال إلى جهاز آخر أو لمشاركة العمل مع زملائك استخدم «تصدير الملف» ثم «استيراد ملف» على الجهاز الآخر.\n" +
          "الملحقات المطلوبة تُرفع في القسم 1، وتُحفظ على هذا الجهاز، وتُضمَّن داخل الملف المصدَّر.\n" +
          "عند الانتهاء: صدّر الملف وأرسله إلى وحدة ضمان الجودة، ويمكنك أيضاً حفظ نسخة PDF من زر «طباعة / PDF».\n" +
          "الجداول تقبل إضافة صفوف حسب الحاجة، والمجاميع والنسب البسيطة تُحسب تلقائياً.")),
      h("details", { class: "help" }, h("summary", null, "ملاحظة وحدة ضمان الجودة حول المرفقات المرجعية"), h("p", null, S.summary.note)));
  }
  function endPanel() {
    return h("div", { class: "panel lead no-print" },
      h("h2", null, "إنهاء التعبئة"),
      h("p", null, S.intro.closing),
      h("p", { class: "muted small" }, "صدّر الملف وأرسله إلى وحدة ضمان الجودة. سيفتحه موظف الوحدة في صفحة التقييم."),
      h("button", { class: "btn primary", type: "button", onclick: exportFile }, "تصدير الملف لإرساله"));
  }

  async function exportFile() {
    const [embedded, missing] = await QA.embedFiles(answers, files);
    if (missing.length && !confirm("الملفات التالية غير موجودة على هذا الجهاز ولن تُضمَّن:\n" + missing.join("\n") + "\nمتابعة التصدير؟")) return;
    const data = { type: "qa-self-assessment", schemaVersion: S.version, program: QA.programName(answers), savedAt: new Date().toISOString(), answers, files: embedded };
    QA.download(data, "تقييم-ذاتي-" + QA.safeName(data.program) + "-" + QA.today() + ".json");
    const n = Object.keys(embedded).length;
    QA.toast("تم تنزيل الملف" + (n ? " مع " + n + " ملحق" : ""));
  }
  async function importFile() {
    const f = await QA.pickFile();
    if (!f) return;
    try {
      let d = await QA.readJsonFile(f);
      if (d.type === "qa-review" && d.submission) d = d.submission;
      if (d.type !== "qa-self-assessment" || !d.answers) throw new Error("هذا ليس ملف تقييم ذاتي صادر عن هذا النموذج");
      if (!QA.isEmpty(answers, ["year"]) && !confirm("سيستبدل الملف المستورد ما هو مدخل حالياً. متابعة؟")) return;
      await QA.restoreFiles(d.files, files);
      answers = d.answers; save(); render(); QA.toast("تم استيراد ملف: " + (d.program || f.name));
    } catch (e) { alert(e.message); }
  }
  function loadSample() {
    if (!QA.isEmpty(answers, ["year"]) && !confirm("سيستبدل المثال ما هو مدخل حالياً. متابعة؟")) return;
    files.clear().catch(() => {});
    answers = QA.clone(window.QA_SAMPLE_TAX.answers); save(); render(); QA.toast("تم تحميل بيانات برنامج محاسبة الضرائب كمثال");
  }
  function clearAll() {
    if (!confirm("مسح جميع الإجابات المحفوظة على هذا الجهاز؟ (صدّر الملف أولاً إن أردت الاحتفاظ بنسخة)")) return;
    files.clear().catch(() => {});
    answers = {}; localStorage.removeItem(KEY); render(); window.scrollTo(0, 0);
    document.getElementById("saveState").textContent = "النموذج فارغ";
  }

  document.getElementById("btnExport").onclick = exportFile;
  document.getElementById("btnImport").onclick = importFile;
  document.getElementById("btnPrint").onclick = () => window.print();
  document.getElementById("btnSample").onclick = loadSample;
  document.getElementById("btnClear").onclick = clearAll;
  render();
  document.getElementById("saveState").textContent = QA.isEmpty(answers, ["year"]) ? "يُحفظ تلقائياً على هذا الجهاز" : "تم استرجاع آخر حفظ";
})();
