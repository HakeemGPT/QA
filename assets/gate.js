/* شاشة رمز الدخول. لا تُحمَّل ملفات الصفحة إلا بعد إدخال الرمز الصحيح.
   المخزَّن هنا بصمة الرمز (PBKDF2) وليس الرمز نفسه. لتغيير الرموز: python tools/set_codes.py
   تنبيه: الموقع ثابت وعام، فهذه الشاشة تمنع الدخول العابر ولا تحمي بيانات سرية. */
(function () {
  "use strict";
  var ITER = 300000;
  var CODES = {"form": {"title": "تعبئة نموذج التقييم الذاتي", "salt": "643bebdef238b5ea9bfc08dd943eaac6", "hash": "cde0bc423561a5cb19cc6fb1aebc7abac91deeebf2a14448183aac2d16414153"}, "review": {"title": "تقييم برنامج — وحدة ضمان الجودة", "salt": "e0f18d0eeef998d62911f2adce750528", "hash": "176501125abc69773255d6d0f7732e23ef821612d5b0f33a92dbc96f9b8e1b89"}, "dashboard": {"title": "لوحة متابعة البرامج — نائب الرئيس", "salt": "2d58d60f718221aaa5bf1e4eceee8130", "hash": "ffc72ecd4e9cb4628ab35eb59dd0218d4ada5bc48e57951ecfd0d1201a88fd54"}};
  var me = document.currentScript, page = me.dataset.page, cfg = CODES[page], KEY = "qa-gate:" + page;

  function start() {
    var gate = document.querySelector(".gate"); if (gate) gate.remove();
    document.documentElement.classList.remove("locked");
    me.dataset.load.trim().split(/\s+/).forEach(function (src) {
      var s = document.createElement("script"); s.src = src; s.async = false; document.body.append(s);
    });
  }
  var hex = function (buf) { return Array.from(new Uint8Array(buf), function (b) { return b.toString(16).padStart(2, "0"); }).join(""); };
  // يُقبل الرمز بأحرف كبيرة أو صغيرة، ومع الشرطة أو بدونها
  var clean = function (t) { return t.toUpperCase().replace(/[^A-Z0-9]/g, ""); };
  async function digest(code) {
    var enc = new TextEncoder();
    var k = await crypto.subtle.importKey("raw", enc.encode(clean(code)), "PBKDF2", false, ["deriveBits"]);
    return hex(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: enc.encode(cfg.salt), iterations: ITER }, k, 256));
  }

  var saved = null;
  try { saved = sessionStorage.getItem(KEY); } catch (e) { /* يُطلب الرمز كل مرة */ }
  if (saved === cfg.hash) { start(); return; }

  var box = document.createElement("div");
  box.className = "gate";
  box.innerHTML = '<form class="gate-card" novalidate>' +
    '<img src="assets/logo.png" alt="جامعة القدس"><h1></h1>' +
    '<label for="gateCode">أدخل رمز الدخول لفتح هذه الصفحة</label>' +
    '<input id="gateCode" type="text" dir="ltr" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="20" placeholder="XXXX-XXXX" aria-describedby="gateErr">' +
    '<p id="gateErr" class="gate-err" role="alert"></p>' +
    '<button class="btn primary" type="submit">دخول</button>' +
    '<a href="index.html">العودة إلى الصفحة الرئيسية</a></form>';
  box.querySelector("h1").textContent = cfg.title;
  document.body.append(box);
  var input = box.querySelector("input"), err = box.querySelector(".gate-err"), btn = box.querySelector("button");
  input.focus();
  input.addEventListener("input", function () { err.textContent = ""; });
  box.querySelector("form").addEventListener("submit", async function (e) {
    e.preventDefault();
    if (!clean(input.value)) { err.textContent = "اكتب الرمز أولاً."; input.focus(); return; }
    if (!window.crypto || !crypto.subtle) { err.textContent = "افتح الموقع عبر رابط يبدأ بـ https حتى يعمل التحقق من الرمز."; return; }
    btn.disabled = true; btn.textContent = "جارٍ التحقق…";
    var d = null;
    try { d = await digest(input.value); } catch (x) { /* يُعامل كرمز غير صحيح */ }
    btn.disabled = false; btn.textContent = "دخول";
    if (d === cfg.hash) { try { sessionStorage.setItem(KEY, d); } catch (x) { /* لا شيء */ } start(); return; }
    err.textContent = "الرمز غير صحيح. تأكد منه وحاول مرة أخرى."; input.select();
  });
})();
