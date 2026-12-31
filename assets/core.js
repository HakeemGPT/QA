/* مكتبة العرض المشتركة بين صفحة التعبئة وصفحة التقييم.
   يُبنى كل جزء من النموذج من وصفه في schema.js، وتُخزَّن الإجابات في كائن واحد (answers). */
(function () {
  "use strict";
  const S = window.QA_SCHEMA;
  const QA = (window.QA = { S });

  /* ---------------- helpers ---------------- */
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    let value;
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v == null || v === false) continue;
        if (k === "class") el.className = v;
        else if (k === "text") el.textContent = v;
        else if (k === "value") value = v;
        else if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v);
        else if (k === "checked" || k === "selected") el[k] = !!v;
        else el.setAttribute(k, v === true ? "" : v);
      }
    }
    for (const kid of kids.flat(Infinity)) {
      if (kid == null || kid === false) continue;
      el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
    }
    if (value !== undefined) el.value = value;
    return el;
  }
  QA.h = h;

  const isEmpty = (v, skip) => {
    if (v == null || v === "" || v === false) return true;
    if (Array.isArray(v)) return v.every((x) => isEmpty(x, skip));
    if (typeof v === "object") return Object.entries(v).every(([k, x]) => (skip && skip.includes(k)) || isEmpty(x, skip));
    return false;
  };
  QA.isEmpty = isEmpty;

  // تأكيد قبل حذف أي صف أو نص فيه بيانات؛ الفارغ يُحذف مباشرة. what: وصف المحذوف، label: نص يدل عليه، extra: تنبيه إضافي
  const okToDelete = (value, what, label, extra) => {
    if (isEmpty(value)) return true;
    const t = String(label == null ? "" : label).replace(/\s+/g, " ").trim();
    return confirm("حذف " + what + (t ? " «" + (t.length > 70 ? t.slice(0, 69) + "…" : t) + "»" : "") + "؟\n" + (extra ? extra + "\n" : "") + "لا يمكن التراجع عن الحذف.");
  };

  const num = (v) => (v === "" || v == null || isNaN(Number(v)) ? null : Number(v));
  const fmt = (v) => (v == null ? "" : Number.isInteger(v) ? String(v) : String(Math.round(v * 100) / 100));
  const pct = (v) => (v == null || !isFinite(v) ? "" : (Math.round(v * 1000) / 10) + "%");
  const shortRank = (r) => (r || "").split("(")[0].trim();
  let uid = 0;
  const nextName = () => "n" + ++uid;

  function roVal(v) {
    if (isEmpty(v)) return h("span", { class: "ro-val ro-empty" }, "—");
    return h("span", { class: "ro-val" }, String(v));
  }

  function helpEl(text) {
    if (!text) return null;
    if (text.length > 160 || text.includes("\n•") || text.includes("\n -"))
      return h("details", { class: "help" }, h("summary", null, "إرشادات"), h("p", null, text));
    return h("p", { class: "help" }, text);
  }

  /* ---------------- basic controls ---------------- */
  function ctrlText(ctx, get, set, kind, placeholder) {
    if (ctx.ro) return roVal(get());
    if (kind === "textarea") {
      return h("textarea", { rows: 2, value: get() ?? "", placeholder, oninput: (e) => set(e.target.value) });
    }
    return h("input", {
      type: kind === "number" ? "number" : "text", value: get() ?? "", placeholder,
      oninput: (e) => set(kind === "number" ? (e.target.value === "" ? "" : Number(e.target.value)) : e.target.value),
    });
  }

  function ctrlChoice(ctx, options, get, set, multi, tight) {
    const wrap = h("div", { class: "chips" + (tight ? " tight" : ""), role: multi ? "group" : "radiogroup" });
    const name = nextName();
    const cur = get();
    if (ctx.ro) {
      options.forEach((o) => {
        const on = multi ? (cur || []).includes(o) : cur === o;
        wrap.append(h("span", { class: "chip ro" + (on ? " on" : "") }, h("span", null, o)));
      });
      if (isEmpty(cur)) wrap.append(h("span", { class: "ro-empty small" }, "لم يُحدَّد"));
      return wrap;
    }
    options.forEach((o) => {
      const inp = h("input", {
        type: multi ? "checkbox" : "radio", name, checked: multi ? (cur || []).includes(o) : cur === o,
      });
      if (multi) {
        inp.addEventListener("change", () => {
          const arr = (get() || []).filter((x) => x !== o);
          if (inp.checked) arr.push(o);
          set(options.filter((x) => arr.includes(x)));
        });
      } else {
        // clicking a selected radio clears it
        inp.addEventListener("click", () => {
          if (get() === o) { inp.checked = false; set(null); } else set(o);
        });
      }
      wrap.append(h("label", { class: "chip" }, inp, h("span", null, o)));
    });
    return wrap;
  }
  const YN = ["نعم", "لا"];

  /* field: {id,label,kind,options,help,otherOption,textLabel,hideLabel} — stored at ctx.a[f.id] */
  function field(ctx, f, store) {
    store = store || ctx.a;
    const get = () => store[f.id];
    const set = (v) => { store[f.id] = v; ctx.changed(); };
    let ctrl;
    const wide = ["textarea", "yesnoText", "checks"].includes(f.kind) || (f.label || "").length > 70;
    switch (f.kind) {
      case "radio": ctrl = ctrlChoice(ctx, f.options, get, set, false); break;
      case "yesno": ctrl = ctrlChoice(ctx, YN, get, set, false); break;
      case "checks": {
        ctrl = h("div", null, ctrlChoice(ctx, f.options, get, (v) => { set(v); syncOther(); }, true));
        let other;
        const syncOther = () => {
          if (!f.otherOption) return;
          const show = (get() || []).includes(f.otherOption) || !isEmpty(store[f.id + "_other"]);
          if (other) other.hidden = !show;
        };
        if (f.otherOption) {
          other = h("div", { class: "other-input" },
            ctrlText(ctx, () => store[f.id + "_other"], (v) => { store[f.id + "_other"] = v; ctx.changed(); }, "text", "حدّد: " + f.otherOption));
          ctrl.append(other);
          syncOther();
        }
        break;
      }
      case "yesnoText": {
        const g2 = () => (store[f.id] || {});
        const s2 = (k, v) => { store[f.id] = Object.assign({}, g2(), { [k]: v }); ctx.changed(); };
        ctrl = h("div", null,
          ctrlChoice(ctx, YN, () => g2().v, (v) => s2("v", v), false),
          h("label", { class: "flabel", style: "margin-top:10px;font-weight:500" }, f.textLabel || "وضح ذلك"),
          ctrlText(ctx, () => g2().text, (v) => s2("text", v), "textarea"));
        break;
      }
      default: ctrl = ctrlText(ctx, get, set, f.kind);
    }
    return h("div", { class: "field" + (wide ? " wide" : "") },
      f.hideLabel ? null : h("label", { class: "flabel" }, f.label),
      ctrl,
      f.srcLabel ? h("p", { class: "help" }, "نص السؤال في الملف: " + f.srcLabel) : null,
      helpEl(f.help));
  }
  QA.field = field;

  /* ---------------- generic editable table ----------------
     cfg: {rows:()=>array, columns, sumLabel, noIndex, firstCol:{id,label}, minRows}
     column: {id,label,kind:number|select|yesno|text, options, computed, sum} */
  function computeCell(col, row, allRows, ctxRows) {
    switch (col.computed) {
      case "m+f": {
        const a = num(row.m), b = num(row.f);
        return a == null && b == null ? null : (a || 0) + (b || 0);
      }
      case "in/n": {
        const a = num(row.in), b = num(row.n);
        return a == null || !b ? null : a / b;
      }
      default: return null;
    }
  }
  const showComputed = (col, v) => (col.computed === "in/n" ? pct(v) : v == null ? "" : fmt(v));

  function cellCtrl(ctx, col, row) {
    const get = () => row[col.id];
    const set = (v) => { row[col.id] = v; ctx.changed(); };
    if (col.kind === "select") {
      if (ctx.ro) return roVal(col.id === "rank" ? shortRank(get()) : get());
      const sel = h("select", { onchange: (e) => set(e.target.value) },
        h("option", { value: "" }, "—"),
        col.options.map((o) => h("option", { value: o }, col.id === "rank" ? shortRank(o) : o)));
      sel.value = get() ?? "";
      return sel;
    }
    if (col.kind === "yesno") return ctrlChoice(ctx, YN, get, set, false, true);
    return ctrlText(ctx, get, set, col.kind === "number" ? "number" : col.long ? "textarea" : "text");
  }

  function editTable(ctx, cfg) {
    const holder = h("div");
    const draw = () => {
      holder.replaceChildren();
      let rows = cfg.getRows();
      const cols = cfg.columns;
      const visible = ctx.ro ? rows.filter((r) => !isEmpty(r, cfg.firstCol ? [cfg.firstCol.id] : [])) : rows;
      if (ctx.ro && !visible.length) { holder.append(h("p", { class: "ro-empty small" }, "لا توجد بيانات مدخلة.")); return; }
      const compCells = [];
      const thead = h("thead", null, h("tr", null,
        cfg.noIndex ? null : h("th", { class: "idx" }, "#"),
        cfg.firstCol ? h("th", null, cfg.firstCol.label) : null,
        cols.map((c) => h("th", null, c.label)),
        ctx.ro ? null : h("th", { class: "del" }, "")));
      const tbody = h("tbody");
      visible.forEach((row, i) => {
        const tr = h("tr");
        if (!cfg.noIndex) tr.append(h("td", { class: "idx" }, i + 1));
        if (cfg.firstCol) tr.append(h("td", { class: "rowlabel" }, cellCtrl(ctx, cfg.firstCol, row)));
        cols.forEach((c) => {
          if (c.computed) {
            const td = h("td", { class: "comp" });
            compCells.push({ td, c, row });
            tr.append(td);
          } else tr.append(h("td", null, cellCtrl(ctx, c, row)));
        });
        if (!ctx.ro) tr.append(h("td", { class: "del" }, h("button", {
          class: "icon-btn", type: "button", title: "حذف الصف", "aria-label": "حذف الصف",
          onclick: () => {
            const data = Object.assign({}, row);
            if (cfg.firstCol) delete data[cfg.firstCol.id]; // السنة وحدها لا تُعدّ بيانات
            if (!okToDelete(data, "الصف " + (i + 1), row.name || (cfg.firstCol && row[cfg.firstCol.id]))) return;
            rows.splice(rows.indexOf(row), 1); ctx.changed(); draw();
          },
        }, "×")));
        tbody.append(tr);
      });
      const sumCols = cols.filter((c) => c.sum);
      let tfoot = null;
      const sumCells = {};
      if (sumCols.length || cfg.totalLabel) {
        const tr = h("tr");
        const lead = (cfg.noIndex ? 0 : 1) + (cfg.firstCol ? 1 : 0);
        if (lead) tr.append(h("td", { colspan: lead }, cfg.totalLabel || cfg.sumLabel || "المجموع"));
        cols.forEach((c, i) => {
          const td = h("td", { class: "comp" });
          if (!lead && i === 0 && !c.sum) td.textContent = cfg.sumLabel || "المجموع";
          if (c.sum || c.computed === "in/n") sumCells[c.id] = td;
          tr.append(td);
        });
        if (!ctx.ro) tr.append(h("td"));
        tfoot = h("tfoot", null, tr);
      }
      const refresh = () => {
        compCells.forEach(({ td, c, row }) => { td.textContent = showComputed(c, computeCell(c, row)); });
        for (const [id, td] of Object.entries(sumCells)) {
          const c = cols.find((x) => x.id === id);
          if (c.computed === "in/n") {
            const a = rows.reduce((s, r) => s + (num(r.in) || 0), 0), b = rows.reduce((s, r) => s + (num(r.n) || 0), 0);
            td.textContent = b ? pct(a / b) : "";
            continue;
          }
          let any = false;
          const s = rows.reduce((acc, r) => {
            const v = c.computed ? computeCell(c, r) : num(r[c.id]);
            if (v != null) any = true;
            return acc + (v || 0);
          }, 0);
          td.textContent = any ? fmt(s) : "";
        }
      };
      refresh();
      holder.refresh = refresh;
      holder.append(h("div", { class: "tbl-wrap" }, h("table", { class: "grid" }, thead, tbody, tfoot)));
      if (!ctx.ro) holder.append(h("button", {
        class: "btn line small add-row", type: "button",
        onclick: () => { rows.push({}); ctx.changed(); draw(); },
      }, "+ إضافة صف"));
    };
    draw();
    ctx.listen("any", () => holder.refresh && holder.refresh());
    return holder;
  }

  function arrayAt(ctx, id, init) {
    return () => {
      if (!Array.isArray(ctx.a[id])) ctx.a[id] = init ? init() : [];
      return ctx.a[id];
    };
  }
  const blankRows = (n) => Array.from({ length: n }, () => ({}));

  /* ---------------- block renderers ---------------- */
  const R = {};

  R.fields = (ctx, b) => h("div", null,
    h("div", { class: "fgrid" }, b.fields.map((f) => field(ctx, f))));

  /* required attachments: each item takes uploaded files (kept in IndexedDB, embedded in the export) */
  R.attachments = (ctx, b) => {
    const st = () => (ctx.a[b.id] = ctx.a[b.id] || {});
    const store = ctx.files;
    const ACCEPT = ".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.jpg,.jpeg,.png,.zip";
    return h("div", null,
      h("p", { class: "bnote" }, b.note + (ctx.ro ? "" : " ارفع ملفاً أو أكثر لكل بند (PDF أو Word أو Excel أو صور)، وأضف ملاحظة عند الحاجة.")),
      b.items.map((it, i) => {
        const row = h("div", { class: "att" });
        const cur = () => st()[i] || {};
        const upd = (k, v) => { st()[i] = Object.assign({}, st()[i], { [k]: v }); ctx.changed(); };
        const draw = () => {
          const files = cur().files || [];
          const list = h("ul", { class: "att-files" }, files.map((f) => h("li", null,
            h("a", { href: "#", onclick: async (e) => {
              e.preventDefault();
              const blob = store && (await store.get(f.id));
              if (!blob) { alert("الملف غير متوفر على هذا الجهاز."); return; }
              const url = URL.createObjectURL(blob);
              const a = h("a", { href: url, download: f.name, target: "_blank", rel: "noopener" });
              if (/pdf|image/.test(f.type)) a.removeAttribute("download");
              document.body.append(a); a.click(); a.remove();
              setTimeout(() => URL.revokeObjectURL(url), 60000);
            } }, f.name),
            h("span", { class: "muted small" }, " " + QA.fmtSize(f.size)),
            ctx.ro ? null : h("button", { class: "icon-btn", type: "button", title: "حذف الملف", "aria-label": "حذف الملف " + f.name, onclick: async () => {
              if (!confirm("حذف الملف «" + f.name + "»؟\nلا يمكن التراجع عن الحذف.")) return;
              await store.del(f.id);
              upd("files", (cur().files || []).filter((x) => x.id !== f.id));
              draw();
            } }, "×"))));
          const picker = ctx.ro ? null : h("label", { class: "btn line small att-up" }, "رفع ملف",
            h("input", { type: "file", multiple: true, accept: ACCEPT, hidden: true, onchange: async (e) => {
              const added = [];
              for (const file of e.target.files) {
                const id = "f" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
                try { await store.put(id, file); } catch (err) { alert("تعذّر حفظ الملف «" + file.name + "»: " + err.message); continue; }
                added.push({ id, name: file.name, type: file.type, size: file.size });
              }
              if (added.length) { upd("files", (cur().files || []).concat(added)); QA.toast("تم رفع " + added.length + " ملف"); }
              draw();
            } }));
          row.replaceChildren(
            h("span", { class: "mark", style: files.length ? "" : "background:#ddd", title: files.length ? "مرفق" : "غير مرفق" }),
            h("div", null, h("span", { class: "t" }, (i + 1) + ". " + it), files.length ? list : (ctx.ro ? h("div", { class: "ro-empty small" }, "لم يُرفق ملف") : null)),
            h("div", { class: "att-side" }, picker,
              ctx.ro ? (cur().note ? roVal(cur().note) : null)
                : h("input", { type: "text", value: cur().note || "", placeholder: "ملاحظة (اختياري)", "aria-label": "ملاحظة: " + it, oninput: (e) => upd("note", e.target.value) })));
        };
        draw();
        return row;
      }));
  };

  R.list = (ctx, b) => {
    const holder = h("div", { class: "list-ed" });
    const rows = arrayAt(ctx, b.id);
    const draw = () => {
      holder.replaceChildren();
      const arr = rows();
      if (ctx.ro) {
        if (isEmpty(arr)) holder.append(roVal(""));
        else holder.append(h("ol", null, arr.filter((x) => !isEmpty(x)).map((x) => h("li", { style: "margin-bottom:6px;white-space:pre-wrap" }, x))));
        return;
      }
      if (!arr.length) arr.push("");
      arr.forEach((txt, i) => holder.append(h("div", { class: "list-row" },
        h("span", { class: "k" }, i + 1),
        h("textarea", { rows: 1, value: txt, oninput: (e) => { arr[i] = e.target.value; ctx.changed(); } }),
        h("button", { class: "icon-btn", type: "button", title: "حذف", "aria-label": "حذف", onclick: () => { if (!okToDelete(arr[i], "البند " + (i + 1), arr[i])) return; arr.splice(i, 1); ctx.changed(); draw(); } }, "×"))));
      holder.append(h("button", { class: "btn line small add-row", type: "button", onclick: () => { arr.push(""); ctx.changed(); draw(); } }, "+ إضافة " + (b.itemLabel || "بند")));
    };
    draw();
    return holder;
  };

  /* governance rubric */
  R.rubric = (ctx, b) => {
    const self = () => (ctx.a.gov_self = ctx.a.gov_self || {});
    const out = h("div");
    out.append(h("div", { class: "panel lead", style: "margin:0" },
      h("p", { class: "flabel" }, "سلّم التقدير المعتمد في النموذج"),
      h("ul", { class: "scale" }, b.scale.map((s) => h("li", null, s))),
      h("p", { class: "help" }, ctx.ro
        ? "التظليل الداكن = " + b.selfLabel + ". اختر " + b.qaLabel + " في المربع أسفل كل معيار."
        : "لكل معيار: اختر المستوى الذي يصف واقع البرنامج (" + b.selfLabel + ")")));
    b.groups.forEach((g) => {
      const gEl = h("div", { class: "rub-group" }, h("h3", null, g.title));
      g.items.forEach((it) => {
        const levelBtns = [];
        const card = h("div", { class: "rub-item", id: "b-" + it.id, "data-rid": it.id });
        const paint = () => levelBtns.forEach(([lv, el]) => el.classList.toggle("on", self()[it.id] === Number(lv)));
        const levels = h("div", { class: "levels" }, ["4", "3", "2", "1"].map((lv) => {
          const el = h(ctx.ro ? "div" : "button", {
            class: "level" + (ctx.ro ? " ro" : ""), type: ctx.ro ? null : "button",
            "aria-pressed": ctx.ro ? null : String(self()[it.id] === Number(lv)),
            onclick: ctx.ro ? null : () => {
              self()[it.id] = self()[it.id] === Number(lv) ? undefined : Number(lv);
              if (self()[it.id] === undefined) delete self()[it.id];
              ctx.changed(); paint();
              levelBtns.forEach(([l, e]) => e.setAttribute("aria-pressed", String(self()[it.id] === Number(l))));
            },
          }, h("b", null, b.levelLabels[lv]), h("span", null, it.levels[lv]));
          levelBtns.push([lv, el]);
          return el;
        }));
        card.append(h("div", { class: "rub-head" }, h("span", { class: "num" }, it.num), h("p", null, it.text)), levels);
        card.levelEls = levelBtns;
        if (ctx.ro) card.append(h("p", { class: "self-tag" }, b.selfLabel + ": ", h("b", null, self()[it.id] ? String(self()[it.id]) : "لم يُحدَّد")));
        paint();
        if (ctx.reviewSlot) card.append(ctx.reviewSlot(it.id, it.num + " " + it.text.slice(0, 80), { selfScore: self()[it.id], card }));
        gEl.append(card);
      });
      out.append(gEl);
    });
    return out;
  };

  /* learning outcomes per domain */
  const iloStore = (ctx) => (ctx.a.ilo = ctx.a.ilo || {});
  QA.iloCodes = (a) => {
    const o = (a && a.ilo) || {};
    const res = [];
    ["A", "B", "C", "D"].forEach((d) => (o[d] || []).forEach((t, i) => res.push({ code: d + (i + 1), text: t, dom: d })));
    return res;
  };
  /* الربط مخزَّن برمز المخرج (B1، B2…) والرمز يتبع ترتيبه، فعند الحذف يُحذف ربط المخرج وتنتقل روابط ما بعده مع مخرجاتها */
  const iloBlocks = (types) => S.sections.flatMap((s) => s.blocks).filter((x) => types.includes(x.type)).map((x) => x.id);
  QA.iloLinked = (a, code) => iloBlocks(["mapping", "clomap"]).some((id) => (a[id] || []).some((r) => r && (r.links || []).includes(code))) ||
    iloBlocks(["practices"]).some((id) => !isEmpty((a[id] || {})[code]));
  QA.removeIlo = (a, dom, i) => {
    const gone = i + 1;
    const move = (code) => { // null = المخرج المحذوف نفسه
      const n = code[0] === dom ? Number(code.slice(1)) : 0;
      return n === gone ? null : n > gone ? dom + (n - 1) : code;
    };
    a.ilo[dom].splice(i, 1);
    iloBlocks(["mapping", "clomap"]).forEach((id) => (a[id] || []).forEach((r) => {
      if (r && r.links) r.links = r.links.map(move).filter(Boolean);
    }));
    iloBlocks(["practices"]).forEach((id) => {
      if (a[id]) a[id] = Object.fromEntries(Object.entries(a[id]).map(([c, v]) => [move(c), v]).filter(([c]) => c));
    });
  };
  R.outcomes = (ctx, b) => {
    const out = h("div");
    out.append(h("p", { class: "bnote" }, b.note));
    b.domains.forEach((d) => {
      const holder = h("div", { class: "list-ed" });
      const draw = () => {
        holder.replaceChildren();
        const arr = (iloStore(ctx)[d.code] = iloStore(ctx)[d.code] || []);
        if (ctx.ro) {
          if (isEmpty(arr)) holder.append(roVal(""));
          arr.forEach((t, i) => { if (!isEmpty(t)) holder.append(h("div", { class: "list-row" }, h("span", { class: "k" }, d.code + (i + 1)), roVal(t), h("span"))); });
          return;
        }
        if (!arr.length) arr.push("");
        arr.forEach((t, i) => holder.append(h("div", { class: "list-row" },
          h("span", { class: "k" }, d.code + (i + 1)),
          h("textarea", { rows: 1, value: t, "aria-label": d.code + (i + 1), oninput: (e) => { arr[i] = e.target.value; ctx.changed(); ctx.emit("ilo-text"); } }),
          h("button", { class: "icon-btn", type: "button", title: "حذف", "aria-label": "حذف", onclick: () => {
            const linked = QA.iloLinked(ctx.a, d.code + (i + 1));
            if (!okToDelete([arr[i], linked], "المخرج " + d.code + (i + 1), arr[i], linked ? "سيُحذف معه ربطه بالمساقات وبممارسات التعليم والتقييم." : "")) return;
            QA.removeIlo(ctx.a, d.code, i); ctx.changed(); draw(); ctx.emit("ilo");
          } }, "×"))));
        holder.append(h("button", { class: "btn line small add-row", type: "button", onclick: () => { arr.push(""); ctx.changed(); ctx.emit("ilo"); draw(); } }, "+ إضافة مخرج"));
      };
      draw();
      out.append(h("div", { class: "dom" }, h("div", { class: "dom-title" }, d.title), holder));
    });
    return out;
  };

  /* course x ILO mapping (also used for optional CLO-PLO) */
  function iloMatrix(ctx, b, lead) {
    const holder = h("div");
    const rows = arrayAt(ctx, b.id, () => (ctx.ro ? [] : blankRows(3)));
    const draw = () => {
      holder.replaceChildren();
      const codes = QA.iloCodes(ctx.a);
      const arr = rows();
      const vis = ctx.ro ? arr.filter((r) => !isEmpty(r)) : arr;
      if (!codes.length) { holder.append(h("p", { class: "help" }, "أدخل مخرجات التعلم أعلاه أولاً لتظهر أعمدتها هنا.")); }
      if (ctx.ro && !vis.length) { holder.append(h("p", { class: "ro-empty small" }, "لا توجد بيانات مدخلة.")); return; }
      const thead = h("thead", null, h("tr", null, h("th", { class: "idx" }, "#"),
        lead.map((c) => h("th", null, c.label)),
        codes.map((c) => h("th", { class: "ch", title: c.text }, c.code)),
        ctx.ro ? null : h("th", { class: "del" })));
      const tbody = h("tbody", null, vis.map((row, i) => h("tr", null,
        h("td", { class: "idx" }, i + 1),
        lead.map((c) => h("td", { class: c.long ? "otext" : c.id === "code" ? null : "lead" }, ctrlText(ctx, () => row[c.id], (v) => { row[c.id] = v; ctx.changed(); }, c.long ? "textarea" : "text"))),
        codes.map((c) => {
          const on = (row.links || []).includes(c.code);
          return h("td", { class: "ck" }, ctx.ro ? (on ? h("span", { class: "mark", title: c.code }) : "")
            : h("input", { type: "checkbox", checked: on, "aria-label": c.code, onchange: (e) => {
              row.links = (row.links || []).filter((x) => x !== c.code);
              if (e.target.checked) row.links.push(c.code);
              ctx.changed();
            } }));
        }),
        ctx.ro ? null : h("td", { class: "del" }, h("button", { class: "icon-btn", type: "button", "aria-label": "حذف الصف", onclick: () => { if (!okToDelete(row, "الصف " + (i + 1), row.name || row.course)) return; arr.splice(arr.indexOf(row), 1); ctx.changed(); draw(); } }, "×")))));
      holder.append(h("div", { class: "tbl-wrap" }, h("table", { class: "grid matrix" }, thead, tbody)));
      if (!ctx.ro) holder.append(h("button", { class: "btn line small add-row", type: "button", onclick: () => { arr.push({}); ctx.changed(); draw(); } }, "+ إضافة صف"));
    };
    draw();
    ctx.listen("ilo", draw);
    return holder;
  }
  R.mapping = (ctx, b) => h("div", null, h("p", { class: "bnote" }, b.note),
    iloMatrix(ctx, b, [{ id: "name", label: b.cols.name }, { id: "code", label: b.cols.code }]));
  R.clomap = (ctx, b) => h("div", null,
    h("p", { class: "bnote" }, "جدول اختياري: لكل مساق، اكتب مخرج تعلّم المساق (CLO) وحدّد مخرجات البرنامج (PLO) المرتبطة به."),
    iloMatrix(ctx, b, [{ id: "course", label: "المساق" }, { id: "clo", label: "مخرج تعلّم المساق (CLO)", long: true }]));

  R.glossary = (ctx, b) => {
    const items = b.items.map((t) => {
      const i = t.indexOf(":");
      return i > 0 && i < 90 ? h("li", null, h("b", null, t.slice(0, i + 1)), t.slice(i + 1)) : h("li", null, t);
    });
    return h("details", { class: "help", open: ctx.ro ? null : true },
      h("summary", null, b.head),
      h("ol", { style: "font-size:14px;color:var(--ink);padding-inline-start:22px" }, items),
      h("div", { class: "fgrid" }, field(ctx, { id: b.otherId, label: b.otherLabel, kind: "textarea" })));
  };

  R.practices = (ctx, b) => {
    const holder = h("div");
    const st = () => (ctx.a[b.id] = ctx.a[b.id] || {});
    const draw = () => {
      holder.replaceChildren();
      const codes = QA.iloCodes(ctx.a);
      if (!codes.length) { holder.append(h("p", { class: "help" }, "أدخل مخرجات التعلم في القسم 4 أولاً لتظهر صفوفها هنا.")); return; }
      /* one card per outcome: its text on top, then the practices and assessment methods as
         labelled chips, so nobody has to scroll back to a header to know what a column means */
      const groups = [["p", b.pcols, b.pHead.split("(")[0].trim()], ["a", b.acols, b.aHead.split("(")[0].trim()]];
      const domTitles = Object.fromEntries(S.sections.find((s) => s.id === "ilo").blocks[0].domains.map((d) => [d.code, d.title]));
      const rec = (code) => (st()[code] = st()[code] || { p: [], a: [] });
      let lastDom = null, prev = null;
      codes.forEach((c) => {
        if (c.dom !== lastDom) { lastDom = c.dom; holder.append(h("div", { class: "dom-title pr-dom" }, domTitles[c.dom])); }
        const cur = st()[c.code] || { p: [], a: [] };
        const count = h("span", { class: "pr-count" });
        const paintCount = () => {
          const r = st()[c.code] || {};
          count.textContent = (r.p || []).length + " ممارسة · " + (r.a || []).length + " طريقة تقييم";
        };
        const body = h("div", { class: "pr-groups" }, groups.map(([g, cols, title]) => {
          const chips = h("div", { class: "chips" });
          if (ctx.ro) {
            const on = cols.filter((col) => (cur[g] || []).includes(col.id));
            on.forEach((col) => chips.append(h("span", { class: "chip ro on" }, h("span", null, col.label))));
            if (!on.length) chips.append(h("span", { class: "ro-empty small" }, "لم يُحدَّد"));
          } else {
            cols.forEach((col) => {
              const inp = h("input", { type: "checkbox", checked: (cur[g] || []).includes(col.id), onchange: () => {
                const r = rec(c.code);
                r[g] = cols.map((x) => x.id).filter((id) => id === col.id ? inp.checked : (r[g] || []).includes(id));
                paintCount(); ctx.changed();
              } });
              chips.append(h("label", { class: "chip" }, inp, h("span", null, col.label)));
            });
          }
          return h("div", { class: "pr-group" }, h("p", { class: "pr-gtitle" }, title), chips);
        }));
        const copyFrom = prev;
        const card = h("div", { class: "pr-card" },
          h("div", { class: "pr-head" }, h("span", { class: "num" }, c.code), h("p", null, c.text || "—"), ctx.ro ? null : count),
          body,
          !ctx.ro && copyFrom ? h("button", { class: "btn line small pr-copy", type: "button", onclick: () => {
            const src = st()[copyFrom] || { p: [], a: [] };
            st()[c.code] = { p: (src.p || []).slice(), a: (src.a || []).slice() };
            ctx.changed(); draw();
            QA.toast("نُسخت اختيارات " + copyFrom + " إلى " + c.code);
          } }, "نفس اختيارات " + copyFrom) : null);
        paintCount();
        holder.append(card);
        prev = c.code;
      });
    };
    draw();
    ctx.listen("ilo", draw);
    ctx.listen("ilo-text", () => { if (!holder.contains(document.activeElement)) draw(); });
    return h("div", null, holder,
      h("div", { class: "fgrid" },
        field(ctx, { id: "tlp_pOther", label: "تحديد الممارسات الأخرى (خيار «اخرى»)", kind: "text" }),
        field(ctx, { id: "tlp_aOther", label: "تحديد طرائق التقييم الأخرى (خيار «اخرى»)", kind: "text" })));
  };

  /* fixed-row table (rows given by schema) */
  R.fixedTable = (ctx, b) => {
    const st = () => (ctx.a[b.id] = ctx.a[b.id] || {});
    const out = h("div");
    if (b.subtitle) out.append(h("p", { class: "tcap" }, b.subtitle));
    if (b.note) out.append(h("p", { class: "bnote" }, b.note));
    const comp = [];
    const sumTd = {};
    const tbody = h("tbody", null, b.rows.map((r) => {
      const row = () => (st()[r.key] = st()[r.key] || {});
      const rowObj = new Proxy({}, { get: (_, k) => row()[k], set: (_, k, v) => { row()[k] = v; return true; } });
      return h("tr", null,
        h("td", { class: "rowlabel" }, r.label,
          r.other ? h("div", { style: "margin-top:6px" }, ctrlText(ctx, () => rowObj.spec, (v) => { rowObj.spec = v; ctx.changed(); }, "text", "حدّد")) : null),
        b.columns.map((c) => {
          if (c.computed) { const td = h("td", { class: "comp" }); comp.push({ td, r, c }); return td; }
          return h("td", null, cellCtrl(ctx, c, rowObj));
        }));
    }));
    const hasSum = b.columns.some((c) => c.sum || c.computed);
    const tfoot = hasSum ? h("tfoot", null, h("tr", null, h("td", null, b.totalLabel || "المجموع"),
      b.columns.map((c) => { const td = h("td", { class: "comp" }); sumTd[c.id] = td; return td; }))) : null;
    const refresh = () => {
      const totalHours = b.rows.reduce((s, r) => s + (num((st()[r.key] || {}).hours) || 0), 0);
      comp.forEach(({ td, r }) => {
        const hv = num((st()[r.key] || {}).hours);
        td.textContent = hv == null || !totalHours ? "" : pct(hv / totalHours);
      });
      b.columns.forEach((c) => {
        if (!sumTd[c.id]) return;
        if (c.computed === "shareOfHours") { sumTd[c.id].textContent = totalHours ? "100%" : ""; return; }
        if (!c.sum) return;
        let any = false;
        const s = b.rows.reduce((acc, r) => { const v = num((st()[r.key] || {})[c.id]); if (v != null) any = true; return acc + (v || 0); }, 0);
        sumTd[c.id].textContent = any ? fmt(s) + (c.suffix || "") : "";
      });
    };
    refresh();
    ctx.listen("any", refresh);
    out.append(h("div", { class: "tbl-wrap" }, h("table", { class: "grid" },
      h("thead", null, h("tr", null, h("th", null, b.rowHead || ""), b.columns.map((c) => h("th", null, c.label)))), tbody, tfoot)));
    if (b.after) out.append(h("ul", { class: "after-notes" }, b.after.map((t) => h("li", null, t))));
    return out;
  };

  /* several dynamic tables in one block */
  R.tables = (ctx, b) => h("div", null, b.tables.map((t) => h("div", null,
    t.title ? h("p", { class: "tcap" }, t.title) : null,
    editTable(ctx, {
      getRows: arrayAt(ctx, t.id, () => blankRows(ctx.ro ? 0 : t.noIndex ? 1 : 3)),
      columns: t.columns, noIndex: t.noIndex,
      sumLabel: t.sumLabel,
    }))));

  /* tables keyed by academic year */
  R.yearTable = (ctx, b) => h("div", null,
    editTable(ctx, {
      getRows: arrayAt(ctx, b.id, () => b.defaultYears.map((y) => ({ year: y }))),
      columns: b.columns, firstCol: { id: "year", label: b.yearLabel }, noIndex: true, totalLabel: b.totalLabel,
    }),
    b.note ? h("p", { class: "help" }, b.note) : null,
    b.extraField ? h("div", { class: "fgrid" }, field(ctx, b.extraField)) : null);

  /* faculty table + per-rank totals */
  R.faculty = (ctx, b) => {
    const rows = arrayAt(ctx, b.id, () => blankRows(ctx.ro ? 0 : 3));
    const totals = h("div", { class: "tbl-wrap", style: "margin-top:14px" });
    const drawTotals = () => {
      const arr = rows();
      const counts = b.ranks.map((r) => [shortRank(r), arr.filter((x) => x.rank === r).length]);
      const named = arr.filter((x) => !isEmpty(x)).length;
      totals.replaceChildren(h("table", { class: "grid" },
        h("thead", null, h("tr", null, counts.map(([r]) => h("th", null, r)), h("th", null, b.totalLabel))),
        h("tbody", null, h("tr", null, counts.map(([, n]) => h("td", { class: "comp" }, n)), h("td", { class: "comp" }, named)))));
    };
    drawTotals();
    ctx.listen("any", drawTotals);
    return h("div", null,
      editTable(ctx, { getRows: rows, columns: b.columns }),
      h("p", { class: "tcap" }, "العدد حسب المرتبة العلمية"),
      totals,
      helpEl(b.note));
  };

  /* academic CVs */
  R.cv = (ctx, b) => {
    const holder = h("div");
    const list = arrayAt(ctx, b.id);
    const draw = () => {
      holder.replaceChildren();
      const arr = list();
      if (ctx.ro && !arr.length) { holder.append(h("p", { class: "ro-empty small" }, "لا توجد سير ذاتية مدخلة.")); return; }
      arr.forEach((cv, i) => {
        cv.personal = cv.personal || {}; cv.quals = cv.quals || [{}, {}, {}]; cv.profile = cv.profile || {};
        cv.years = cv.years || b.defaultYears.slice(); cv.ind = cv.ind || b.indicators.map(() => ({}));
        const title = h("span", null, cv.personal.name || "عضو هيئة تدريس " + (i + 1));
        const words = (t) => (t || "").trim().split(/\s+/).filter(Boolean).length;
        const wc = h("div", { class: "wc" });
        const updWc = () => { const n = words(cv.bio); wc.textContent = n + " كلمة من 150"; wc.classList.toggle("over", n > 150); };
        updWc();
        const sub = (txt) => h("h4", null, txt);
        const body = h("div", { class: "cv-body" },
          sub(b.parts.personal),
          h("div", { class: "fgrid" }, b.personal.map((f) => field(ctx, Object.assign({ kind: "text" }, f), new Proxy(cv.personal, {
            set: (o, k, v) => { o[k] = v; if (k === "name") title.textContent = v || "عضو هيئة تدريس " + (i + 1); return true; },
          })))),
          sub(b.parts.quals),
          h("div", { class: "tbl-wrap" }, h("table", { class: "grid" },
            h("thead", null, h("tr", null, h("th", null, b.qualHead), b.qualCols.map((c) => h("th", null, c.label)))),
            h("tbody", null, b.qualRows.map((lab, qi) => {
              const row = (cv.quals[qi] = cv.quals[qi] || {});
              return h("tr", null, h("td", { class: "rowlabel" }, lab), b.qualCols.map((c) => h("td", null, cellCtrl(ctx, c, row))));
            })))),
          sub(b.parts.bio),
          ctx.ro ? roVal(cv.bio) : h("textarea", { rows: 4, value: cv.bio || "", oninput: (e) => { cv.bio = e.target.value; updWc(); ctx.changed(); } }),
          wc,
          sub(b.parts.positions),
          ctrlText(ctx, () => cv.positions, (v) => { cv.positions = v; ctx.changed(); }, "textarea"),
          sub(b.parts.research),
          h("div", { class: "tbl-wrap" }, h("table", { class: "grid" },
            h("thead", null, h("tr", null, h("th", null, b.indHead),
              [0, 1, 2].map((k) => h("th", null, ctx.ro ? cv.years[k] : h("input", { type: "text", value: cv.years[k] || "", "aria-label": "السنة", style: "min-width:60px", oninput: (e) => { cv.years[k] = e.target.value; ctx.changed(); } }))),
              h("th", null, b.indNotes))),
            h("tbody", null, b.indicators.map((lab, ri) => {
              const row = (cv.ind[ri] = cv.ind[ri] || {});
              return h("tr", null, h("td", { class: "rowlabel" }, lab),
                ["y0", "y1", "y2"].map((k) => h("td", null, cellCtrl(ctx, { id: k, kind: "number" }, row))),
                h("td", null, cellCtrl(ctx, { id: "notes" }, row)));
            })))),
          sub(b.parts.profile),
          h("div", { class: "fgrid" }, b.profile.map((f) => field(ctx, Object.assign({ kind: "text" }, f), cv.profile))));
        const card = h("details", { class: "cv-card", open: ctx.ro || arr.length === 1 ? true : null },
          h("summary", null, title, h("span", { class: "sp" }),
            ctx.ro ? null : h("button", { class: "btn line small danger", type: "button", onclick: (e) => {
              e.preventDefault();
              if (!confirm("حذف هذه السيرة الذاتية؟\nلا يمكن التراجع عن الحذف.")) return;
              arr.splice(i, 1); ctx.changed(); draw();
            } }, "حذف")),
          body);
        holder.append(card);
      });
      if (!ctx.ro) holder.append(h("button", { class: "btn line small add-row", type: "button", onclick: () => { arr.push({}); ctx.changed(); draw(); holder.querySelectorAll(".cv-card")[arr.length - 1].open = true; } }, "+ إضافة سيرة ذاتية لعضو هيئة تدريس"));
    };
    draw();
    return h("div", null, h("p", { class: "bnote" }, b.org + " — سيرة مختصرة لكل عضو من أعضاء هيئة التدريس في البرنامج."), holder);
  };

  R.yesnoList = (ctx, b) => h("div", { class: "tbl-wrap" }, h("table", { class: "grid yn" },
    h("thead", null, h("tr", null, h("th", { class: "idx" }, "#"), h("th", null, b.qLabel), h("th", null, "الإجابة"), h("th", null, b.notesLabel))),
    h("tbody", null, b.items.map((it, i) => {
      const g = () => ctx.a[it.id] || {};
      const s = (k, v) => { ctx.a[it.id] = Object.assign({}, g(), { [k]: v }); ctx.changed(); };
      return h("tr", null, h("td", { class: "idx" }, i + 1), h("td", { class: "q" }, it.q),
        h("td", { class: "ans" }, ctrlChoice(ctx, YN, () => g().v, (v) => s("v", v), false, true)),
        h("td", null, ctrlText(ctx, () => g().notes, (v) => s("notes", v), "text")));
    }))));

  /* ---------------- data keys per block (progress + review) ---------------- */
  QA.blockKeys = (b) => {
    switch (b.type) {
      case "fields": return b.fields.flatMap((f) => [f.id, f.id + "_other"]);
      case "yesnoList": return b.items.map((i) => i.id);
      case "tables": return b.tables.map((t) => t.id);
      case "yearTable": return [b.id, b.extraField && b.extraField.id].filter(Boolean);
      case "outcomes": return ["ilo"];
      case "practices": return [b.id, "tlp_pOther", "tlp_aOther"];
      case "glossary": return [b.otherId];
      default: return [b.id];
    }
  };
  QA.blockFilled = (a, b) => QA.blockKeys(b).some((k) => !isEmpty(a[k], ["year"]));

  /* units = progress/review items: every block with rid, plus each rubric item */
  QA.units = (sec) => {
    const out = [];
    sec.blocks.forEach((b) => {
      if (b.type === "rubric") b.groups.forEach((g) => g.items.forEach((it) => out.push({ rid: it.id, title: it.num + " " + it.text, rubric: true, block: b, item: it })));
      else if (b.rid) out.push({ rid: b.rid, title: b.title, block: b, optional: !!b.optional });
    });
    return out;
  };
  QA.unitFilled = (a, u) => (u.rubric ? !!(a.gov_self || {})[u.rid] : QA.blockFilled(a, u.block));

  /* ---------------- section renderer ---------------- */
  QA.renderSection = (ctx, sec) => {
    const el = h("section", { class: "sec", id: "s-" + sec.id },
      h("header", { class: "sec-head" }, h("span", { class: "sec-num" }, sec.num),
        h("div", null, h("h2", null, sec.title), sec.heading && sec.heading !== sec.title ? h("p", null, sec.heading) : null)));
    if (sec.intro) el.append(h("div", { class: "sec-intro" }, sec.intro));
    sec.blocks.forEach((b) => {
      const body = R[b.type](ctx, b);
      if (b.type === "rubric") { el.append(body); return; }
      const blk = h("div", { class: "block", id: "b-" + b.id },
        b.title ? h("h3", null, (b.num ? b.num + ". " : "") + b.title, b.optional ? h("span", { class: "muted small" }, " (اختياري)") : null) : null,
        b.type === "fields" && b.note ? h("p", { class: "bnote" }, b.note) : null,
        body);
      if (ctx.reviewSlot && b.rid) blk.append(ctx.reviewSlot(b.rid, b.title));
      el.append(blk);
    });
    return el;
  };

  /* context: answers + readonly flag + tiny event bus */
  QA.makeCtx = (answers, opts) => {
    const subs = {};
    const ctx = {
      a: answers, ro: !!(opts && opts.ro), reviewSlot: opts && opts.reviewSlot, files: opts && opts.files,
      listen: (ev, fn) => (subs[ev] = subs[ev] || []).push(fn),
      emit: (ev) => (subs[ev] || []).forEach((f) => f()),
      changed: () => { ctx.emit("any"); opts && opts.onChange && opts.onChange(); },
    };
    return ctx;
  };

  /* ---------------- uploaded files ----------------
     Blobs live in IndexedDB (localStorage is too small for files); the answers only keep
     {id,name,type,size}. On export the blobs are embedded as data URLs under `files`. */
  QA.fileStore = (dbName) => {
    let dbp;
    const db = () => (dbp = dbp || new Promise((res, rej) => {
      const r = indexedDB.open(dbName, 1);
      r.onupgradeneeded = () => r.result.createObjectStore("files");
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    }));
    const tx = (mode, fn) => db().then((d) => new Promise((res, rej) => {
      const t = d.transaction("files", mode);
      const req = fn(t.objectStore("files"));
      t.oncomplete = () => res(req && req.result);
      t.onerror = () => rej(t.error);
      t.onabort = () => rej(t.error || new Error("تجاوز المساحة المتاحة في المتصفح"));
    }));
    return {
      put: (id, blob) => tx("readwrite", (s) => s.put(blob, id)),
      get: (id) => tx("readonly", (s) => s.get(id)),
      del: (id) => tx("readwrite", (s) => s.delete(id)),
      clear: () => tx("readwrite", (s) => s.clear()),
    };
  };
  QA.fmtSize = (n) => (n == null ? "" : n < 1024 * 1024 ? Math.max(1, Math.round(n / 1024)) + " ك.ب" : (Math.round(n / 104857.6) / 10) + " م.ب");
  QA.fileRefs = (answers) => {
    const out = [];
    const att = (answers && answers.def_attach) || {};
    Object.values(att).forEach((v) => (v && v.files || []).forEach((f) => out.push(f)));
    return out;
  };
  const blobToDataUrl = (blob) => new Promise((res, rej) => {
    const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsDataURL(blob);
  });
  /* build {id:{name,type,data}} for every file referenced in answers; returns [files, missing[]] */
  QA.embedFiles = async (answers, store) => {
    const files = {}, missing = [];
    for (const f of QA.fileRefs(answers)) {
      const blob = await store.get(f.id);
      if (blob) files[f.id] = { name: f.name, type: f.type, data: await blobToDataUrl(blob) };
      else missing.push(f.name);
    }
    return [files, missing];
  };
  /* put embedded files into a store (after clearing it) */
  QA.restoreFiles = async (files, store) => {
    await store.clear();
    for (const [id, f] of Object.entries(files || {})) {
      const blob = await (await fetch(f.data)).blob();
      await store.put(id, blob);
    }
  };

  /* ---------------- nav, files, toast ---------------- */
  QA.buildNav = (navEl, progressFn) => {
    const ol = h("ol");
    S.sections.forEach((s) => ol.append(h("li", null, h("a", { href: "#s-" + s.id, "data-sec": s.id },
      h("span", { class: "n" }, s.num), h("span", null, s.title), h("span", { class: "p" })))));
    navEl.replaceChildren(h("p", { class: "nav-title" }, "أقسام النموذج"), ol);
    const update = () => S.sections.forEach((s) => {
      const [d, t] = progressFn(s);
      const p = navEl.querySelector(`[data-sec="${s.id}"] .p`);
      p.textContent = d + "/" + t;
      const full = t > 0 && d === t;
      p.classList.toggle("full", full);
      p.parentElement.classList.toggle("done", full); // دائرة الرقم خضراء عند اكتمال القسم
    });
    update();
    const io = new IntersectionObserver((ents) => ents.forEach((e) => {
      if (e.isIntersecting) navEl.querySelectorAll("a").forEach((a) => a.classList.toggle("active", "s-" + a.dataset.sec === e.target.id));
    }), { rootMargin: "-30% 0px -65% 0px" });
    S.sections.forEach((s) => { const el = document.getElementById("s-" + s.id); if (el) io.observe(el); });
    return update;
  };

  QA.download = (obj, name) => {
    const blob = new Blob([JSON.stringify(obj, null, 1)], { type: "application/json" });
    const a = h("a", { href: URL.createObjectURL(blob), download: name });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  QA.readJsonFile = (file) => new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => { try { res(JSON.parse(r.result)); } catch (e) { rej(new Error("الملف ليس بصيغة JSON صحيحة")); } };
    r.onerror = () => rej(r.error);
    r.readAsText(file, "utf-8");
  });
  QA.pickFile = () => new Promise((res) => {
    const i = h("input", { type: "file", accept: ".json,application/json", style: "display:none" });
    i.addEventListener("change", () => { res(i.files[0] || null); i.remove(); });
    document.body.append(i); i.click();
  });
  QA.safeName = (s) => (s || "برنامج").replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, "-").slice(0, 60);
  QA.today = () => new Date().toISOString().slice(0, 10);
  QA.toast = (msg) => {
    let t = document.querySelector(".toast");
    if (!t) { t = h("div", { class: "toast", role: "status" }); document.body.append(t); }
    t.textContent = msg; t.classList.add("show");
    clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove("show"), 2600);
  };
  QA.clone = (o) => JSON.parse(JSON.stringify(o));
  QA.programName = (a) => (a && a.def_fullName) || "";
  /* open all collapsibles before printing */
  window.addEventListener("beforeprint", () => document.querySelectorAll("details").forEach((d) => { d.dataset.wasOpen = d.open ? "1" : ""; d.open = true; }));
  window.addEventListener("afterprint", () => document.querySelectorAll("details").forEach((d) => { if (d.dataset.wasOpen === "") d.open = false; }));
})();
