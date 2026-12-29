// =====================================================================
// الحضور والانصراف — واجهة الموظف والإدارة العامة (صفحة staff.html)
// ---------------------------------------------------------------------
// السجلات تُحفظ في ملف جوجل شيت عبر Google Apps Script (apps-script/).
// إذا كان ATT_API_URL فارغًا يشتغل القسم بوضع تجريبي ببيانات وهمية
// داخل المتصفح فقط — مفيد للمعاينة قبل ربط الشيت.
// =====================================================================
(function(){
"use strict";

const ATT_API_URL = "https://script.google.com/macros/s/AKfycbwu4D9_kR2wWv7EVFQ7UA06IvILceQSRb-7q6wO1H521ErCtoRxfaXKjtD6GWfKm4lTdQ/exec";   // رابط تطبيق الويب من Apps Script
const ATT_SHEET_URL = ""; // رابط ملف جوجل شيت (لزر "فتح الشيت" عند الإدارة)
// ATT_LIVE = false: القسم مخفي عن الموظفين، ويظهر للتجربة فقط بفتح staff.html?att-test
// (التجربة تحفظ في الشيت الحقيقي). بعد الموافقة يصير true فيظهر للجميع.
const ATT_LIVE = true;
const DEMO = !ATT_API_URL || /att-demo/.test(location.search);
if (!ATT_LIVE && !/att-(demo|test)/.test(location.search)) return;
const LS_EMP = "jadu_att_emp";
const LS_LOG_SEEN = "jadu_att_log_seen";
const LS_DEV = "jadu_att_device";   // معرّف ثابت لهذا الهاتف
const LS_CFG = "jadu_att_cfg";      // نسخة محفوظة من القواعد وأسماء الموظفين (لفتح أسرع)
const LS_MY = "jadu_att_my";        // آخر بيانات الموظف (لعرض فوري قبل وصول الرد)
const LS_ADM = "jadu_att_adm";      // آخر بيانات الإدارة

const $ = (s, r) => (r || document).querySelector(s);
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[c]));
const pad = n => (n < 10 ? "0" : "") + n;
const nowHM = () => { const d = new Date(); return pad(d.getHours()) + ":" + pad(d.getMinutes()); };
// وقت بعد الآن بأكثر من دقيقة في نفس اليوم = مستقبلي (تسامح دقيقة لفرق الساعات)
const isFutureTime = t => { const a = attToMin(t), b = attToMin(nowHM()); return a !== null && b !== null && a > b + 1; };
const FUTURE_MSG = "لا يمكن تسجيل وقت لم يأتِ بعد";
const todayStr = () => { const d = new Date(); return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); };
const firstName = n => String(n || "").split(" ")[0];
const shortDate = s => { const p = s.split("-"); return attDayName(s) + " " + Number(p[2]) + "/" + Number(p[1]); };
const fmtDays = n => { n = Math.round(n * 100) / 100; return n === 0 ? "0" : n === 0.5 ? "نصف" : String(n); };

// "حضور 10:30 ص · وقت التسجيل الفعلي 10:45 ص (فرق 15 د)"
function timePair(label, chosen, real){
  if (!chosen) return label + ": —";
  const d = attTimeDiff(chosen, real);
  return label + " " + attFmt12(chosen) + (real && d > 0 ? " · وقت التسجيل الفعلي " + attFmt12(real) + " (فرق " + d + " د)" : "");
}

const ICON = {
  clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  pin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s7-6.2 7-12a7 7 0 1 0-14 0c0 5.8 7 12 7 12z"/><circle cx="12" cy="10" r="2.5"/></svg>',
  back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>',
  chev: '<svg class="chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg>',
  rules: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6h16M4 12h10M4 18h7"/></svg>',
  users: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8"/></svg>',
  log: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l3 2"/></svg>',
  sheet: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M3 15h18M9 3v18"/></svg>'
};

// =====================================================================
// الاتصال بالخادم (أو الخادم التجريبي)
// =====================================================================
// أي إجراء يبدأ بـ emp_ أو admin_ ويكتب في الشيت يحمل معرّف طلب rid، فيتجاهل الخادم تكراره (ضغطتان أو إعادة إرسال).
// القراءة فقط مستثناة. إجراء جديد (مثل خروج مؤقت/رجوع) يُعدّ كتابة تلقائيًا ما لم يُضف هنا.
const READ_ACTIONS = new Set(["device_check", "config", "emp_status", "emp_request_status", "admin_month", "admin_log"]);
const isWriteAction = a => /^(emp_|admin_)/.test(a) && !READ_ACTIONS.has(a);
const newRid = () => "r" + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
async function call(action, data, opts){
  data = Object.assign({ action }, data || {});
  if (isWriteAction(action)) data.rid = (opts && opts.rid) || newRid();
  if (action.indexOf("admin_") === 0) {
    const u = (typeof auth !== "undefined" && auth) ? auth.currentUser : null;
    if (DEMO) data.adminEmail = (u && u.email) || "admin1@example.com";
    else {
      if (!u) throw new Error("لازم تسجيل دخول الإدارة");
      data.idToken = await u.getIdToken();
    }
  }
  if (action.indexOf("emp_") === 0) data.deviceId = deviceId();
  if (DEMO) {
    await new Promise(r => setTimeout(r, 180));
    const fn = Mock[action];
    if (!fn) throw new Error("طلب غير معروف");
    return JSON.parse(JSON.stringify(fn(JSON.parse(JSON.stringify(data)))));
  }
  let res;
  try {
    res = await fetch(ATT_API_URL, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(data) });
  } catch (e) { const err = new Error("لا يوجد اتصال بالإنترنت"); err.network = true; throw err; }
  const body = await res.json().catch(() => null);
  if (!body) { const err = new Error("تعذّر الوصول للخادم، حاول مرة أخرى"); err.network = true; throw err; }
  if (!body.ok) {
    const err = new Error(body.error || "حدث خطأ");
    err.temporary = /مشغول|بعد لحظات|^Service |timed out|too many/i.test(err.message);
    throw err;
  }
  return body.data;
}

// توحيد صيغة الوقت "HH:MM" (بعض الهواتف ترجع الثواني أو أرقامًا عربية)
function normTime(v){
  const t = String(v || "").trim().replace(/[٠-٩]/g, d => "٠١٢٣٤٥٦٧٨٩".indexOf(d)).replace(/[۰-۹]/g, d => "۰۱۲۳۴۵۶۷۸۹".indexOf(d));
  const m = t.match(/^(\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?\s*(AM|PM|ص|م)?$/i);
  if (!m) return "";
  let h = +m[1]; const mi = +m[2], ap = (m[3] || "").toUpperCase();
  if (ap === "PM" || ap === "م") { if (h < 12) h += 12; } else if ((ap === "AM" || ap === "ص") && h === 12) h = 0;
  return h > 23 || mi > 59 ? "" : pad(h) + ":" + pad(mi);
}

// =====================================================================
// قائمة انتظار الإرسال: التسجيل يظهر فورًا للموظف ويُرسل للخادم في الخلفية،
// وإذا انقطع الإنترنت يبقى محفوظًا على الهاتف ويُرسل تلقائيًا لاحقًا
// =====================================================================
const LS_Q = "jadu_att_queue";
function qGet(){ return lsGet(LS_Q) || []; }
function qSet(q){ lsSet(LS_Q, q.length ? q : null); }
let Q_BUSY = false;
// نتيجة كل مهمة بعد وصول ردّ الخادم، والمهام التي ينتظرها زر التسجيل الآن (شاشة التحميل) فلا يُنبَّه عليها مرتين
const JOB_RESULT = {}, AWAITED = new Set();
function waitJob(id, ms){
  return new Promise(resolve => {
    const t0 = Date.now(), iv = setInterval(() => {
      const o = JOB_RESULT[id];
      if (o) { clearInterval(iv); resolve(o); } else if (Date.now() - t0 > ms) { clearInterval(iv); resolve({}); }
    }, 150);
  });
}
async function qFlush(){
  if (Q_BUSY || DEMO && !Mock.emp_checkin) return;
  Q_BUSY = true;
  try {
    let q = qGet();
    while (q.length) {
      const job = q[0];
      // أقدم من يوم: الخادم سيسجّله بوقت الإرسال (تاريخ خاطئ)، فنُسقطه وننبّه
      if (Date.now() - job.at > 23.5 * 3600000) {
        q = q.filter(x => x.id !== job.id); qSet(q);
        alertMsg(`تسجيل محفوظ بتاريخ ${job.date} الساعة ${attFmt12(job.real)} لم يصل للخادم خلال يوم. سجّله من «نسيت التسجيل في يوم سابق».`, "تنبيه");
        continue;
      }
      if (job.waitLoc && Date.now() - job.at < 20000) break; // ننتظر تحديد الموقع
      try {
        // rid = رقم المهمة: لو وصل الطلب للخادم وضاع الرد ثم أُعيد الإرسال، يرجع الخادم النتيجة نفسها ولا يكرر التسجيل
        const r = await call(job.action, Object.assign({}, job.payload, { clientDate: job.date, clientTime: job.real }), { rid: job.id });
        q = qGet().filter(x => x.id !== job.id); qSet(q);
        JOB_RESULT[job.id] = { r };
        onQueuedResult(job, r, null);
      } catch (e) {
        if (e.network || e.temporary) break; // انقطاع أو خادم مشغول: تبقى المهمة ونعيد لاحقًا
        q = qGet().filter(x => x.id !== job.id); qSet(q);
        JOB_RESULT[job.id] = { err: e };
        onQueuedResult(job, null, e);
      }
    }
  } finally { Q_BUSY = false; updateEmpCard(); }
  if (qGet().length) setTimeout(qFlush, 15000);
  else refreshMe().then(() => { if ($("#view-att-emp").classList.contains("active")) renderEmployee(); }).catch(() => {});
}
function onQueuedResult(job, r, err){
  if (AWAITED.has(job.id)) return; // زر التسجيل ينتظر هذه المهمة خلف شاشة التحميل وسيعرض النتيجة بنفسه
  const word = job.action === "emp_checkin" ? "الحضور" : "الانصراف";
  if (err) { alertMsg(`لم يُقبل تسجيل ${word}: ${err.message}`, "تنبيه"); return; }
  // إذا تبيّن من الخادم أن التسجيل بانتظار الموافقة ولم يعرفه الهاتف مسبقًا، ننبّه الموظف
  if (r && r.status === ATT_STATUS.PENDING && !job.knownPending) showPunchResult(job.action === "emp_checkin" ? "in" : "out", r);
}
window.addEventListener("online", () => setTimeout(qFlush, 1000));
setInterval(() => { if (qGet().length) qFlush(); }, 30000);

function lsGet(k){ try { return JSON.parse(localStorage.getItem(k) || "null"); } catch (e) { return null; } }
function lsSet(k, v){ try { v ? localStorage.setItem(k, JSON.stringify(v)) : localStorage.removeItem(k); } catch (e) {} }
function getMe(){ return lsGet(LS_EMP); }
function setMe(v){ lsSet(LS_EMP, v); if (!v) lsSet(LS_MY, null); }
let DEVICE_ID = null;
function deviceId(){
  if (DEVICE_ID) return DEVICE_ID;
  let id = null;
  try { id = localStorage.getItem(LS_DEV); } catch (e) {}
  if (!id) {
    id = "d" + Date.now().toString(36) + Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 10);
    try { localStorage.setItem(LS_DEV, id); } catch (e) {}
  }
  return (DEVICE_ID = id);
}

// =====================================================================
// تحديد الموقع
// =====================================================================
// يبدأ تحديد الموقع مبكرًا عند دخول الموظف، فيكون جاهزًا عند الضغط على "تسجيل"
let LOC_CACHE = null; // { at, promise }
function prefetchLocation(){
  if (LOC_CACHE && Date.now() - LOC_CACHE.at < 60000) return LOC_CACHE.promise;
  const c = LOC_CACHE = { at: Date.now(), done: false, result: null };
  c.promise = getLocation().then(l => { c.done = true; c.result = l; return l; });
  return LOC_CACHE.promise;
}
function getLocation(){
  return new Promise(resolve => {
    if (!navigator.geolocation) return resolve(null);
    navigator.geolocation.getCurrentPosition(
      p => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, acc: Math.round(p.coords.accuracy) }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 });
  });
}

// =====================================================================
// بناء الشاشات وإضافتها للصفحة
// =====================================================================
const app = $(".app");
function addView(id, title, bodyId){
  const v = document.createElement("div");
  v.className = "view"; v.id = "view-" + id;
  v.innerHTML = `<div class="back-row"><button class="back-btn att-back" aria-label="رجوع">${ICON.back}</button><h2>${esc(title)}</h2></div>
    ${DEMO ? '<div class="att-demo">وضع تجريبي — بيانات وهمية للمعاينة فقط، لا شيء يُحفظ</div>' : ""}
    <div id="${bodyId}"></div>`;
  app.appendChild(v);
  v.querySelector(".att-back").addEventListener("click", () => history.back());
  return v;
}
addView("att-emp", "الحضور والانصراف", "attEmpBody");
addView("att-admin", "الحضور والانصراف", "attAdminBody");
addView("att-rules", "قواعد الدوام والخصم", "attRulesBody");
addView("att-log", "سجل التعديلات", "attLogBody");
addView("att-staff", "الموظفون", "attStaffBody");
addView("att-person", "سجل الموظف", "attPersonBody");
addView("att-sec", "الحضور والانصراف", "attSecBody");

const overlay = document.createElement("div");
overlay.className = "att-overlay"; overlay.id = "attOverlay";
overlay.setAttribute("role", "dialog"); overlay.setAttribute("aria-modal", "true");
overlay.innerHTML = '<div class="att-sheet" id="attSheet"></div>';
document.body.appendChild(overlay);
overlay.addEventListener("click", e => { if (e.target === overlay) closeSheet(); });
function openSheet(html){
  $("#attSheet").innerHTML = html;
  overlay.classList.add("open");
  if (typeof openFocusTrap === "function") openFocusTrap(overlay);
}
function closeSheet(){
  if (!overlay.classList.contains("open")) return;
  overlay.classList.remove("open");
  if (typeof closeFocusTrap === "function") closeFocusTrap();
}
// زر الرجوع بالهاتف يغلق النافذة المفتوحة (ونافذة "من أنت؟" تُعامل كضغط "لاحقًا/إلغاء")
if (typeof registerBackLayer === "function") registerBackLayer(overlay, () => { const c = $("#attWhoCancel"); if (c) c.click(); else closeSheet(); });
function alertMsg(msg, title){
  if (typeof showAlert === "function") return showAlert(msg, { title: title || "تنبيه" });
  alert(msg);
}

// =====================================================================
// شاشة التحميل + guardedWrite: غلاف واحد لكل عملية تكتب في الشيت
//  • يمنع أي ضغطة ثانية فورًا (قبل أي رد من الخادم) ويحجب الصفحة بشاشة تحميل
//  • عند النجاح: رسالة «تم» ثم تختفي. عند الفشل: رسالة خطأ، وزر «إعادة المحاولة» لأخطاء الشبكة
//  • إعادة المحاولة تستعمل نفس rid، فلا يتكرر التسجيل حتى لو كان الطلب الأول قد وصل
// الاستعمال:  await guardedWrite("جارٍ حفظ القرار…", rid => call("admin_decide", {...}, { rid }), { okText: "تم" })
// أي ميزة جديدة تكتب في الشيت (خروج مؤقت/رجوع وغيرها) تمرّ من هنا نفسه.
// =====================================================================
const busyEl = document.createElement("div");
busyEl.className = "att-busy"; busyEl.id = "attBusy"; busyEl.setAttribute("role", "alertdialog"); busyEl.setAttribute("aria-live", "assertive"); busyEl.tabIndex = -1;
busyEl.innerHTML = '<div class="att-busy-box"><div class="att-spin" id="attBusySpin"></div><div class="att-busy-ic" id="attBusyIc"></div>' +
  '<div class="att-busy-t" id="attBusyT"></div><div class="att-busy-s" id="attBusyS"></div><div class="att-btns" id="attBusyBtns"></div></div>';
document.body.appendChild(busyEl);
const sleep = ms => new Promise(r => setTimeout(r, ms));
let WRITE_BUSY = false;
function busyShow(title){
  busyEl.className = "att-busy open wait";
  $("#attBusyT").textContent = title || "جارٍ التنفيذ…";
  $("#attBusyS").textContent = "لا تغلق الصفحة ولا تضغط مرة أخرى، لحظات ويتم التنفيذ.";
  $("#attBusyBtns").innerHTML = ""; $("#attBusyIc").textContent = "";
  try { busyEl.focus(); } catch (e) {}
}
function busyOk(title, dup, dupNote){
  busyEl.className = "att-busy open ok"; $("#attBusyIc").textContent = "✓";
  $("#attBusyT").textContent = title || "تم"; $("#attBusyS").textContent = dup ? (dupNote || "كان هذا موجودًا مسبقًا، فلم يتكرر.") : "";
}
function busyHide(){ busyEl.className = "att-busy"; }
function busyError(msg, canRetry){
  return new Promise(resolve => {
    busyEl.className = "att-busy open err"; $("#attBusyIc").textContent = "!";
    $("#attBusyT").textContent = "لم يتم التنفيذ"; $("#attBusyS").textContent = msg || "حدث خطأ";
    $("#attBusyBtns").innerHTML = (canRetry ? '<button type="button" class="att-btn main" id="attBusyRetry">إعادة المحاولة</button>' : "") + '<button type="button" class="att-btn" id="attBusyClose">إغلاق</button>';
    if (canRetry) $("#attBusyRetry").onclick = () => resolve(true);
    $("#attBusyClose").onclick = () => resolve(false);
  });
}
// أخطاء مُعالَجة (ظهرت في شاشة التحميل) أو مكررة (ضغطة أثناء تنفيذ سابق) لا تُعرض مرة ثانية
function showErr(e){ if (e && (e.handled || e.silent)) return; alertMsg(e && e.message || "حدث خطأ"); }
async function guardedWrite(label, run, o){
  o = o || {};
  if (WRITE_BUSY) { const e = new Error("عملية قيد التنفيذ"); e.silent = true; throw e; }
  WRITE_BUSY = true;
  if (o.btn) o.btn.disabled = true;
  const rid = newRid();
  busyShow(label);
  try {
    for (;;) {
      try {
        const r = await run(rid);
        busyOk(r && r.duplicate && o.dupTitle ? o.dupTitle : (o.okText || "تم"), r && r.duplicate, o.dupNote);
        await sleep(r && r.duplicate ? 1500 : 900);
        return r;
      } catch (e) {
        const retry = !!e.network || /مشغول|تعذّر|بعد لحظات/.test(String(e.message || ""));
        if (await busyError(e.message, retry)) { busyShow(label); continue; }
        e.handled = true; throw e;
      }
    }
  } finally { WRITE_BUSY = false; busyHide(); if (o.btn) o.btn.disabled = false; }
}

// بطاقة الحضور أعلى شاشة الموظف
const empCard = document.createElement("button");
empCard.type = "button"; empCard.className = "att-card"; empCard.id = "attEmpCard";
empCard.innerHTML = `<span class="ic">${ICON.clock}</span><span class="tx"><strong>الحضور والانصراف</strong><span id="attEmpCardSub">سجّل حضورك وشاهد سجلك</span></span>${ICON.chev}`;
const catScreen = $("#employeeCategoryScreen");
if (catScreen) catScreen.insertBefore(empCard, catScreen.firstChild);
empCard.addEventListener("click", () => openEmployeeView());

// زر الحضور في قائمة الإدارة العامة
const adminList = $("#view-admin .list");
if (adminList) {
  const label = document.createElement("div");
  label.className = "section-label"; label.style.marginTop = "18px"; label.textContent = "الموظفون";
  const list = document.createElement("div"); list.className = "list";
  list.innerHTML = `<button class="list-btn" id="adminAttBtn">
      <div class="list-icon">${ICON.clock}</div>
      <div class="list-text"><strong>الحضور والانصراف <span class="list-badge" id="attPendingBadge" style="display:none;">0</span></strong><span>الحضور اليومي، الموافقات، التقرير الشهري والقواعد</span></div>${ICON.chev}</button>`;
  adminList.after(label); label.after(list);
  $("#adminAttBtn").addEventListener("click", () => { showView("att-admin"); loadAdmin(); });
}

// =====================================================================
// الموظف
// =====================================================================
setTimeout(() => { try { loadConfig().catch(() => {}); updateEmpCard(); if (qGet().length) qFlush(); } catch (e) {} }, 0);
let CONFIG = null;     // { employees, rules, now }
let MY = null;         // آخر رد emp_status
// القواعد وأسماء الموظفين: نستخدم النسخة المحفوظة فورًا ونحدّثها بالخلفية
let CONFIG_FRESH = null;
async function loadConfig(fresh){
  if (!CONFIG) CONFIG = lsGet(LS_CFG);
  const get = () => CONFIG_FRESH || (CONFIG_FRESH = call("config").then(c => { CONFIG = c; lsSet(LS_CFG, c); return c; })
    .catch(e => { CONFIG_FRESH = null; throw e; }));
  if (CONFIG && !fresh) { get().catch(() => {}); return CONFIG; }
  return get();
}

// نافذة "من أنت؟" — أول مرة على الهاتف تُعتمد مباشرة، وأي تغيير بعدها يحتاج موافقة الإدارة
function askIdentity(change){
  return new Promise(resolve => {
    const me = getMe();
    openSheet(`<h2>${change ? "تغيير الاسم" : "من أنت؟"}</h2>
      <p>${change ? `هذا الهاتف مسجّل باسم <b>${esc(me.name)}</b>. تغيير الاسم يحتاج موافقة الإدارة، ويبقى الهاتف باسمك الحالي حتى يوافقوا.`
                  : "اختر اسمك مرة واحدة على هذا الهاتف، وبعدها يعرفك الموقع تلقائيًا كل يوم."}</p>
      <div id="attWhoBody"><div class="att-empty" style="padding:10px"><span class="spinner"></span> جارِ تحميل الأسماء…</div></div>
      <div class="msg" id="attWhoMsg"></div>
      <div class="att-btns"><button class="att-btn main" id="attWhoOk" disabled>${change ? "إرسال الطلب" : "متابعة"}</button><button class="att-btn" id="attWhoCancel">${change ? "إلغاء" : "لاحقًا"}</button></div>`);
    $("#attWhoCancel").onclick = () => { closeSheet(); resolve(null); };
    const fill = cfg => {
      if (!$("#attWhoBody")) return;
      const list = cfg.employees.filter(e => !change || !me || e.name !== me.name);
      // هاتف جديد: الأسماء المسجّلة على هواتف أخرى لا يمكن اختيارها
      const free = change ? list : list.filter(e => !e.taken);
      if (!free.length) {
        $("#attWhoBody").innerHTML = `<div class="att-alert warn"><b>لا يمكن تسجيل هذا الهاتف</b>جميع الموظفين مسجّلون على هواتفهم. إذا غيّرت هاتفك، راجع الإدارة لإلغاء ربط هاتفك القديم.</div>`;
        $("#attWhoOk").style.display = "none"; return;
      }
      $("#attWhoBody").innerHTML = `<div class="att-field"><label for="attWho">الاسم</label><select id="attWho">
        ${list.map(e => `<option value="${esc(e.id)}" ${!change && e.taken ? "disabled" : ""}>${esc(e.name)}${!change && e.taken ? " — مسجّل على هاتف آخر" : ""}</option>`).join("")}</select></div>
        ${!change && free.length < list.length ? '<div class="att-hint" style="margin:-6px 0 10px">الأسماء المسجّلة على هواتف أخرى لا يمكن اختيارها. إذا غيّرت هاتفك راجع الإدارة.</div>' : ""}`;
      $("#attWho").value = String(free[0].id);
      $("#attWhoOk").disabled = false;
    };
    const cached = CONFIG || lsGet(LS_CFG);
    if (cached) fill(cached);
    loadConfig(true).then(fill).catch(e => { if (!cached && $("#attWhoBody")) $("#attWhoBody").innerHTML = `<div class="att-empty">${esc(e.message)}</div>`; });
    $("#attWhoOk").onclick = async () => {
      const id = $("#attWho").value, msg = $("#attWhoMsg"), btn = $("#attWhoOk");
      btn.disabled = true;
      msg.innerHTML = '<span class="spinner"></span> جارِ الإرسال…'; msg.className = "msg";
      try {
        const r = await guardedWrite("جارٍ تسجيل الهاتف…", rid => call("emp_register", { empId: id }, { rid }), { okText: "تم" });
        if (r.status === "approved") {
          MY = r.status_data; setMe({ name: MY.emp.name }); lsSet(LS_MY, MY);
          CONFIG_FRESH = null; loadConfig(true).catch(() => {});
          updateEmpCard(); closeSheet(); resolve(MY);
        } else {
          const cur = getMe();
          setMe(cur && cur.name ? Object.assign(cur, { pending: r.requested, code: r.code }) : { name: "", pending: r.requested, code: r.code });
          openSheet(`<div class="att-alert warn"><b>بانتظار موافقة الإدارة</b>طلبت تسجيل هذا الهاتف باسم ${esc(r.requested)}.
            ${r.current ? `يبقى الهاتف باسم ${esc(r.current)} حتى توافق الإدارة.` : ""}
            </div>${codeBox(r.code)}<div class="att-btns"><button class="att-btn main" id="attResOk">حسنًا</button></div>`);
          $("#attResOk").onclick = closeSheet;
          resolve(null);
        }
      } catch (e) { msg.textContent = e.message; msg.className = "msg err"; btn.disabled = false; }
    };
  });
}

// رمز الطلب الذي تقارنه الإدارة قبل الموافقة
function codeBox(code){
  return code ? `<div class="att-code"><span>رمز هذا الهاتف</span><b dir="ltr">${esc(code)}</b><small>أعطِ الرمز للإدارة لتوافق. الطلب صالح 24 ساعة.</small></div>` : "";
}
// يحدّث حالة طلب الربط المعلّق. يرجع رسالة إن رُفض الطلب أو انتهت صلاحيته
async function syncPending(){
  if (!(getMe() || {}).pending) return "";
  const s = await call("emp_request_status"), me = getMe();
  if (!me || !me.pending) return "";
  if (s.state === "pending") { setMe(Object.assign(me, { code: s.code })); return ""; }
  if (s.state === "approved") { if (!me.name) setMe({ name: me.pending }); else setMe({ name: me.name }); return ""; }
  setMe(me.name ? { name: me.name } : null);
  updateEmpCard();
  return s.state === "rejected" ? "رفضت الإدارة طلب تسجيل هذا الهاتف."
    : s.state === "expired" ? "انتهت صلاحية طلب التسجيل (24 ساعة). أرسله من جديد." : "لم يعد طلب التسجيل قائمًا. أرسله من جديد.";
}
async function refreshMe(){
  if (!getMe()) return null;
  // خادم أقدم لا يعرف حالة الطلب: نتجاهل الخطأ ونكمل
  const note = await syncPending().catch(() => "");
  if (note) alertMsg(note);
  const me = getMe();
  if (!me || !me.name) return null;
  try {
    MY = await call("emp_status"); lsSet(LS_MY, MY);
    if (me.name !== MY.emp.name || (me.pending && me.pending === MY.emp.name)) setMe({ name: MY.emp.name });
    updateEmpCard(); return MY;
  } catch (e) {
    if (/غير مسجّل/.test(e.message) && !me.pending) setMe(null);
    throw e;
  }
}
// آخر بيانات محفوظة لهذا اليوم (لعرض فوري)
function cachedMy(){
  const c = lsGet(LS_MY);
  return c && c.now && c.now.date === todayStr() ? c : null;
}

function updateEmpCard(){
  const sub = $("#attEmpCardSub"); if (!sub) return;
  const me = getMe();
  if (!me || !me.name) {
    sub.textContent = me && me.pending ? "طلب تسجيل الهاتف بانتظار موافقة الإدارة" : "لم تسجّل هذا الهاتف بعد — اضغط لاختيار اسمك";
    empCard.classList.add("att-card-alert"); return;
  }
  empCard.classList.remove("att-card-alert");
  if (qGet().length) { sub.textContent = firstName(me.name) + " — ⏳ تسجيلك محفوظ وبانتظار الإرسال"; return; }
  if (!MY) { sub.textContent = firstName(me.name) + " — سجّل حضورك وشاهد سجلك"; return; }
  const t = MY.today;
  if (!t || (!t.inTime && !t.inStatus)) sub.textContent = firstName(MY.emp.name) + " — لم تسجّل حضورك اليوم";
  else if (t.inStatus && !t.inTime) sub.textContent = firstName(MY.emp.name) + " — " + t.inStatus;
  else if (!t.outTime) sub.textContent = firstName(MY.emp.name) + " — حضور " + attFmt12(t.inTime) + (t.inStatus === ATT_STATUS.PENDING ? " (بانتظار الموافقة)" : "");
  else sub.textContent = firstName(MY.emp.name) + " — حضور " + attFmt12(t.inTime) + " · انصراف " + attFmt12(t.outTime);
}

// يُستدعى عند دخول الموظف للتطبيق: يعرض إشعار الحضور أو الانصراف إذا حان وقته
const SNOOZE_KEY = "jadu_att_snooze";
async function onEmployeeEnter(){
  try {
    const cfg = await loadConfig();
    const rules = attMergeRules(cfg.rules);
    const today = todayStr(), now = attToMin(nowHM());
    const me = getMe();
    if (me && me.name) { const c = cachedMy(); if (c) { MY = c; updateEmpCard(); } }
    const quiet = !attIsWorkday(today, rules) || Date.now() < Number(sessionStorage.getItem(SNOOZE_KEY) || 0) || now < attToMin(rules.prompt_from);
    if (quiet) { if (me && me.name) refreshMe().catch(() => {}); return; }
    prefetchLocation();
    if (!me || (!me.name && !me.pending)) { const st = await askIdentity(); if (st) promptIfDue(st, rules); return; }
    if (!me.name) return; // ينتظر موافقة الإدارة على أول تسجيل
    // نعرض الإشعار فورًا من آخر بيانات محفوظة، ونحدّث بالخلفية
    const c = cachedMy();
    if (c) { promptIfDue(c, rules); refreshMe().catch(() => {}); }
    else promptIfDue(await refreshMe(), rules);
  } catch (e) { console.warn("الحضور:", e); }
}
function promptIfDue(st, rules){
  if (!st || overlay.classList.contains("open")) return;
  const t = st.today, now = attToMin(nowHM());
  const queued = a => qGet().some(x => x.action === a && x.date === todayStr());
  if ((!t || (!t.inTime && !t.inStatus)) && !queued("emp_checkin")) openCheckIn();
  else if (queued("emp_checkout")) return;
  else if (t.inTime && !t.outTime && now >= attToMin(rules.work_end)) openCheckOut();
}
// أثناء فتح التطبيق: تذكير بالانصراف عند نهاية الدوام
setInterval(() => {
  if (!MY || !CONFIG || overlay.classList.contains("open")) return;
  const active = $(".view.active");
  if (!active || !/view-(employee|att-emp)/.test(active.id)) return;
  const rules = attMergeRules(CONFIG.rules), t = MY.today;
  if (t && t.inTime && !t.outTime && nowHM() === rules.work_end && !sessionStorage.getItem("jadu_att_out_reminded_" + todayStr())) {
    sessionStorage.setItem("jadu_att_out_reminded_" + todayStr(), "1");
    openCheckOut();
  }
}, 30000);

// نافذة تسجيل الحضور / الانصراف
function openCheckIn(){ openPunch("in"); }
function openCheckOut(){ openPunch("out"); }
function openPunch(kind){
  const rules = attMergeRules((MY && MY.rules) || (CONFIG && CONFIG.rules));
  const name = firstName(MY && MY.emp.name);
  const isIn = kind === "in";
  const afterClose = !isIn && attToMin(nowHM()) > attToMin(rules.work_end);
  const hours = (MY && MY.emp.hours) || attHoursFor(MY && MY.emp.name, rules);
  const openedBy = ((MY && MY.openedBy) || []).filter(n => n !== (MY && MY.emp.name));
  const closedBy = ((MY && MY.closedBy) || []).filter(n => n !== (MY && MY.emp.name));
  const t = MY && MY.today;
  const workedSoFar = !isIn && t && t.inTime ? Math.max(0, attToMin(nowHM()) - attToMin(t.inTime)) : null;
  const hour = new Date().getHours();
  const greet = isIn ? (hour < 12 ? "صباح الخير يا " : "أهلًا يا ") + name : "مساء الخير يا " + name;
  // انصراف مع خروج مؤقت مفتوح: تحذير واضح — الانصراف لا يُغلق الخروج تلقائيًا
  const openEx = !isIn && MY && (MY.openExits || []).find(x => x.date === todayStr());
  openSheet(`<h2>${esc(greet)}</h2>
    ${openEx ? `<div class="att-alert warn" id="attOpenExWarn"><b>لديك خروج مؤقت مفتوح منذ ${esc(attFmt12(openEx.out))}</b>لم تسجّل رجوعك. تسجيل الانصراف لا يُغلق الخروج — يبقى مفتوحًا ولا يُحسب حتى تسجّل وقت رجوعك.
      <div class="att-btns"><button type="button" class="att-btn main" id="attOpenExBack">تسجيل الرجوع أولًا</button></div></div>` : ""}
    <p>${isIn ? "هل تريد تسجيل حضورك الآن؟" : "هل تريد تسجيل انصرافك الآن؟"}</p>
    <div class="att-field"><label for="attTime">${isIn ? "وقت الحضور" : "وقت الانصراف"}</label>
      <input type="time" id="attTime" value="${nowHM()}" step="60">
      <div class="att-hint">الوقت الحالي مكتوب تلقائيًا، ويمكنك تعديله. وقت التسجيل الفعلي يُحفظ معه ويظهر للإدارة.</div></div>
    ${isIn ? `<label class="att-check att-key"><input type="checkbox" id="attOpener"><span><b>أنا من فتح المحل اليوم</b>
      <small>إذا فتحت المحل يُحسب تأخيرك من الساعة ${esc(attFmt12(rules.work_start))}. وإذا لم تفتحه لا يُحسب تأخير، بل تُحسب ساعات عملك (${hours} ساعات).</small>
      ${openedBy.length ? `<small style="color:#FFC94D">سجّل ${esc(openedBy.join("، "))} أنه فتح المحل اليوم.</small>` : ""}</span></label>
    <label class="att-check"><input type="checkbox" id="attAllow"><span>استخدام السماح الشهري (حتى ${rules.allowance_max} دقيقة)
      <small id="attAllowHint">بشرط أنك أبلغت المسؤول مسبقًا، ومرة واحدة في الشهر</small></span></label>` : ""}
    ${!isIn ? `${workedSoFar !== null ? `<div class="att-hint" style="margin:-4px 0 12px">عملت اليوم حتى الآن <b>${attFmtDur(workedSoFar)}</b> من ${fmtHours(hours * 60)}${workedSoFar < hours * 60 ? ` — باقٍ ${attFmtDur(hours * 60 - workedSoFar)}` : ""}.</div>` : ""}
    <label class="att-check att-key"><input type="checkbox" id="attCloser"><span><b>أنا من أغلق المحل اليوم</b>
      <small>للتسجيل فقط، ولا يعفيك من أي نقص في ساعاتك. إذا أغلقت قبل ${esc(attFmt12(rules.work_end))} تظهر ملاحظة للإدارة. للإعفاء اختر «أغلقت بأمر الإدارة» أدناه وانتظر موافقة الإدارة.</small>
      ${closedBy.length ? `<small style="color:#FFC94D">سجّل ${esc(closedBy.join("، "))} أنه أغلق المحل اليوم.</small>` : ""}</span></label>
    <div id="attMcBox" hidden>
      <label class="att-check att-key"><input type="checkbox" id="attMgmtClose"><span><b>أغلقت بأمر الإدارة</b>
        <small>للإغلاق قبل ${esc(attFmt12(rules.work_end))} بأمر من الإدارة. يبقى بانتظار موافقتها، ولا يُخصم شيء حتى تقرر. إن وافقت صار المطلوب حتى وقت الإغلاق لك ولكل من بقي حتى الإغلاق، وإن رفضت يُحسب النقص بلا عذر.</small></span></label>
      <div class="att-field" id="attMcNoteBox" hidden><label for="attMcNote">من أمرك بالإغلاق ولماذا (إلزامي)</label><input type="text" id="attMcNote" maxlength="200" placeholder="مثال: قال عبد الوهاب نغلق بسبب انقطاع الكهرباء"></div>
    </div>` : ""}
    ${afterClose ? `<label class="att-check"><input type="checkbox" id="attStay"><span>بقيت بعد الإغلاق لخدمة زبون أو عمل فعلي
      <small>تُحتسب لك نقاط بعد موافقة الإدارة</small></span></label>` : ""}
    <div class="att-field"><label for="attNote">ملاحظة (اختياري)</label><input type="text" id="attNote" maxlength="200" placeholder="${isIn ? "مثال: أبلغت المسؤول بالتأخير" : "مثال: زبون حتى 8:20"}"></div>
    <div class="att-loc wait" id="attLoc">${ICON.pin}<span>جارِ تحديد موقعك…</span></div>
    <div class="att-alert warn" id="attLocHelp" hidden style="font-size:13px"></div>
    <div class="msg" id="attPunchMsg"></div>
    <div class="att-btns"><button class="att-btn main" id="attPunchOk">${isIn ? "تسجيل الحضور" : "تسجيل الانصراف"}</button><button class="att-btn" id="attPunchLater">لاحقًا</button></div>`);
  // الموقع الجغرافي: يُطلب في كل تسجيل، وإذا رُفض تظهر طريقة السماح وزر لإعادة الطلب
  let loc = null, locDone = false, locPromise;
  const okBtnLabel = isIn ? "تسجيل الحضور" : "تسجيل الانصراف";
  const showLoc = l => {
    loc = l; locDone = true;
    const el = $("#attLoc"); if (!el) return l;
    const help = $("#attLocHelp"), btn = $("#attPunchOk");
    if (!l) {
      el.className = "att-loc bad"; el.lastElementChild.textContent = "لم يُسمح بتحديد الموقع";
      if (btn) btn.textContent = okBtnLabel + " بدون موقع";
      if (help) {
        help.hidden = false;
        const fill = denied => {
          help.innerHTML = `<b>يجب السماح بالموقع الجغرافي لتسجيل ${isIn ? "حضورك" : "انصرافك"}</b>
            ${denied ? `المتصفح محظور من معرفة موقعك. للسماح:<br>
              ١. اضغط على رمز القفل أو الإعدادات بجانب رابط الموقع في الأعلى.<br>
              ٢. اختر <strong>الأذونات</strong> ثم <strong>الموقع الجغرافي</strong> ← <strong>سماح</strong>.<br>
              ٣. تأكد أن الموقع (GPS) مفعّل في الهاتف، ثم اضغط "طلب الإذن مرة أخرى".`
              : `اضغط "طلب الإذن مرة أخرى" ثم اختر <strong>سماح</strong> في النافذة التي تظهر. وتأكد أن الموقع (GPS) مفعّل في الهاتف.`}
            <br><small>إذا سجّلت بدون موقع يبقى تسجيلك بانتظار موافقة الإدارة.</small>
            <div class="att-btns"><button type="button" class="att-btn" id="attLocRetry">طلب الإذن مرة أخرى</button></div>`;
          $("#attLocRetry").onclick = () => startLoc(true);
        };
        fill(false);
        try { navigator.permissions && navigator.permissions.query({ name: "geolocation" }).then(p => fill(p.state === "denied")).catch(() => {}); } catch (e) {}
      }
    } else {
      if (help) help.hidden = true;
      if (btn) btn.textContent = okBtnLabel;
      const d = attDistance(l.lat, l.lng, rules.shop_lat, rules.shop_lng);
      const inside = d <= rules.radius_m;
      el.className = "att-loc " + (inside ? "ok" : "bad");
      el.lastElementChild.textContent = inside ? `أنت داخل نطاق المحل (${d} م)` : `أنت خارج نطاق المحل (${d} م) — سيُسجَّل بانتظار موافقة الإدارة`;
    }
    return l;
  };
  function startLoc(force){
    locDone = false;
    // نعيد الطلب إذا ضغط "طلب الإذن مرة أخرى" أو كان الموقع المحفوظ مرفوضًا
    if (force === true || (LOC_CACHE && LOC_CACHE.done && !LOC_CACHE.result)) LOC_CACHE = null;
    const el = $("#attLoc");
    if (el) { el.className = "att-loc wait"; el.lastElementChild.textContent = "جارِ تحديد موقعك…"; }
    if ($("#attLocHelp")) $("#attLocHelp").hidden = true;
    locPromise = prefetchLocation().then(showLoc);
  }
  startLoc();
  if (openEx) $("#attOpenExBack").onclick = () => openExitLive("back", openEx);
  // الإغلاق بأمر الإدارة: يظهر فقط إذا كان وقت الانصراف قبل نهاية الدوام، والملاحظة إلزامية
  if (!isIn) {
    const syncMc = () => {
      const early = attToMin(normTime($("#attTime").value)) !== null && attToMin(normTime($("#attTime").value)) < attToMin(rules.work_end);
      $("#attMcBox").hidden = !early;
      if (!early) { $("#attMgmtClose").checked = false; $("#attCloser").disabled = false; }
      $("#attMcNoteBox").hidden = !(early && $("#attMgmtClose").checked);
    };
    $("#attTime").oninput = syncMc; $("#attTime").onchange = syncMc;
    $("#attMcNote").addEventListener("input", () => { const m = $("#attPunchMsg"); m.textContent = ""; m.className = "msg"; });
    $("#attMgmtClose").onchange = () => {
      const on = $("#attMgmtClose").checked;
      if (on) $("#attCloser").checked = true;
      $("#attCloser").disabled = on; syncMc();
      if (on) $("#attMcNote").focus();
    };
    syncMc();
  }
  if (isIn) $("#attOpener").onchange = () => {
    const on = $("#attOpener").checked, al = $("#attAllow");
    al.disabled = on; if (on) al.checked = false;
    $("#attAllowHint").textContent = on ? "لا يُطبَّق على من فتح المحل" : "بشرط أنك أبلغت المسؤول مسبقًا، ومرة واحدة في الشهر";
  };
  $("#attPunchLater").onclick = () => { sessionStorage.setItem(SNOOZE_KEY, String(Date.now() + 30 * 60000)); closeSheet(); };
  $("#attPunchOk").onclick = async () => {
    const msg = $("#attPunchMsg");
    // منع التسجيل المكرر: الضغطة الأولى فقط تُحتسب
    if ($("#attPunchOk").dataset.done) return;
    // الإغلاق بأمر الإدارة: يُتحقق منه قبل أي إرسال (الملاحظة إلزامية والوقت قبل نهاية الدوام)
    const mc = !isIn && $("#attMgmtClose") && !$("#attMcBox").hidden && $("#attMgmtClose").checked;
    if (mc) {
      const e = attClosureCheck(MY && MY.today, normTime($("#attTime").value), rules, $("#attMcNote").value);
      if (e) { msg.textContent = e; msg.className = "msg err"; return; }
    }
    { const tt = normTime($("#attTime").value); if (tt && isFutureTime(tt)) { msg.textContent = FUTURE_MSG + " — الوقت الحالي " + attFmt12(nowHM()); msg.className = "msg err"; return; } }
    const act = isIn ? "emp_checkin" : "emp_checkout";
    if (qGet().some(x => x.action === act && x.date === todayStr())) { closeSheet(); alertMsg("تسجيلك محفوظ ويُرسل الآن، لا داعي للضغط مرة أخرى.", "تم"); return; }
    $("#attPunchOk").dataset.done = "1"; $("#attPunchOk").disabled = true;
    const time = normTime($("#attTime").value);
    if (!time) { msg.textContent = "اختر الوقت"; msg.className = "msg err"; return; }
    const payload = { time, note: $("#attNote").value };
    if (isIn) { payload.allowance = !!$("#attAllow").checked; payload.opener = !!$("#attOpener").checked; }
    else { payload.stay = !!($("#attStay") && $("#attStay").checked); payload.closer = !!$("#attCloser").checked || !!mc;
      if (mc) { payload.mgmtClose = true; payload.closeNote = $("#attMcNote").value.trim(); } }
    const job = { id: "q" + Date.now(), action: isIn ? "emp_checkin" : "emp_checkout", payload, at: Date.now(),
                  date: todayStr(), real: nowHM(), waitLoc: !locDone };
    let dist = null;
    const fillLoc = l => {
      if (l) { job.payload.lat = l.lat; job.payload.lng = l.lng; job.payload.acc = l.acc; dist = attDistance(l.lat, l.lng, rules.shop_lat, rules.shop_lng); }
      job.knownPending = !l || dist > rules.radius_m;
    };
    if (locDone) fillLoc(loc);
    qSet(qGet().concat([job]));
    // تحديث فوري لما يراه الموظف
    if (MY) {
      const t = MY.today || (MY.today = { date: todayStr(), emp: MY.emp.name });
      if (isIn) Object.assign(t, { inTime: time, inReal: job.real, inStatus: ATT_STATUS.OK, opener: payload.opener });
      else Object.assign(t, { outTime: time, outReal: job.real, outStatus: ATT_STATUS.OK, closer: payload.closer,
                              workedMin: Math.max(0, attToMin(time) - attToMin(t.inTime)) });
      lsSet(LS_MY, MY); updateEmpCard();
      if ($("#view-att-emp").classList.contains("active")) renderEmployee();
    }
    LOC_CACHE = null;
    const res = { time, distance: dist, reasons: [], status: ATT_STATUS.OK, openExit: openEx || null, mgmtClose: !!mc };
    if (locDone && job.knownPending) { res.status = ATT_STATUS.PENDING; res.reasons = [loc ? "خارج النطاق (" + dist + " م)" : "لم يُسمح بتحديد الموقع"]; }
    // شاشة التحميل تحجب الصفحة حتى يردّ الخادم (أو تمرّ 30 ثانية / ينقطع الإنترنت فيبقى التسجيل محفوظًا على الهاتف ويُرسل لاحقًا)
    AWAITED.add(job.id);
    busyShow(isIn ? "جارٍ تسجيل الحضور…" : "جارٍ تسجيل الانصراف…");
    if (!locDone) locPromise.then(l => {
      fillLoc(l);
      const q = qGet().map(x => x.id === job.id ? Object.assign(x, { payload: job.payload, waitLoc: false, knownPending: false }) : x);
      qSet(q); qFlush();
    });
    else qFlush();
    const out = await waitJob(job.id, 30000);
    AWAITED.delete(job.id);
    busyHide();
    if (out.err) { alertMsg(`لم يُقبل تسجيل ${isIn ? "الحضور" : "الانصراف"}: ${out.err.message}`, "تنبيه"); return; }
    if (out.r) showPunchResult(kind, Object.assign({ openExit: openEx || null }, out.r), false);
    else showPunchResult(kind, res, true); // لم يصل ردّ بعد (ضعف الإنترنت): محفوظ على الهاتف ويُرسل تلقائيًا
  };
}

function showPunchResult(kind, r, sending){
  const word = kind === "in" ? "حضورك" : "انصرافك";
  let html;
  if (r.status === ATT_STATUS.PENDING) {
    const outside = r.reasons.some(x => /خارج النطاق|الموقع/.test(x));
    html = `<div class="att-alert warn"><b>بانتظار موافقة الإدارة</b>
      ${outside ? `تم تسجيل ${word} خارج نطاق الشركة${r.distance !== null && r.distance !== undefined ? " (" + r.distance + " م)" : ""}.` : `تم تسجيل ${word}.`}
      يجب التواصل مع الإدارة فورًا للموافقة عليه في نفس اليوم.</div>
      <p style="font-size:12px;color:var(--steel-500);margin:0 0 14px;">السبب: ${esc(r.reasons.join("، "))}</p>`;
  } else {
    html = `<div class="att-alert ok"><b>تم تسجيل ${word}</b>الساعة ${esc(attFmt12(r.time))}${r.distance !== null && r.distance !== undefined ? " — داخل نطاق المحل" : ""}.
      ${sending ? '<br><small style="opacity:.8">يُرسل للإدارة في الخلفية، ولو انقطع الإنترنت يُرسل تلقائيًا عند عودته.</small>' : ""}</div>`;
  }
  if (kind === "out" && (r.closure || r.mgmtClose)) html += `<div class="att-alert info"><b>الإغلاق المبكر بانتظار موافقة الإدارة</b>لا يُخصم شيء من نقص ساعاتك حتى تقرر الإدارة. إن وافقت صار المطلوب حتى وقت الإغلاق، وإن رفضت يُحسب النقص بلا عذر.</div>`;
  if (kind === "out" && r.openExit) html +=`<div class="att-alert warn"><b>الخروج المؤقت ما زال مفتوحًا</b>خرجت الساعة ${esc(attFmt12(r.openExit.out))} ولم تسجّل رجوعك.
    لم يُغلق بالانصراف، ولا يُحسب حتى تسجّل وقت رجوعك من صفحة الحضور.</div>`;
  openSheet(html + '<div class="att-btns"><button class="att-btn main" id="attResOk">حسنًا</button></div>');
  $("#attResOk").onclick = closeSheet;
}

async function openEmployeeView(){
  showView("att-emp");
  const body = $("#attEmpBody"), me = getMe();
  if (!me || (!me.name && !me.pending)) {
    body.innerHTML = '<div class="att-empty">اختر اسمك أولًا</div>';
    const st = await askIdentity();
    if (!st) { renderNoIdentity(); return; }
  } else if (!me.name) {
    renderNoIdentity();
    const note = await syncPending().catch(() => "");
    const cur = getMe();
    if (!cur || !cur.name) { renderNoIdentity(note); return; }
  }
  else {
    const c = cachedMy();
    if (c) { MY = c; renderEmployee(true); }
    else body.innerHTML = '<div class="att-empty"><span class="spinner"></span> جارِ التحميل…</div>';
  }
  try { await refreshMe(); renderEmployee(); }
  catch (e) { if (!MY) body.innerHTML = `<div class="att-empty">${esc(e.message)}</div>`; else renderEmployee(); }
}
function renderNoIdentity(note){
  const me = getMe();
  $("#attEmpBody").innerHTML = me && me.pending
    ? `<div class="att-alert warn"><b>بانتظار موافقة الإدارة</b>طلب تسجيل هذا الهاتف باسم ${esc(me.pending)} لم يُعتمد بعد.</div>${codeBox(me.code)}
       <div class="att-btns"><button class="att-btn" id="attPickAgain">تحديث</button></div>`
    : (note ? `<div class="att-alert warn">${esc(note)}</div>` : "") + '<div class="att-empty">لم يتم اختيار الموظف</div><div class="att-btns"><button class="att-btn main" id="attPickAgain">اختيار الموظف</button></div>';
  $("#attPickAgain").onclick = async () => {
    openEmployeeView();
  };
}

// وصف مختصر لساعات اليوم: "فتح المحل · عمل 7:45 من 8:00"
// "8 ساعات" أو "7:30 ساعات"
function fmtHours(min){ return (min % 60 ? attFmtDur(min) : String(min / 60)) + " ساعات"; }
function dayBits(r){
  const b = [];
  if (r.opener) b.push("فتح المحل");
  if (r.closer) b.push("أغلق المحل");
  if (r.workedMin !== null && r.workedMin !== undefined) b.push("عمل " + attFmtDur(r.workedMin) + " من " + fmtHours(r.reqMin));
  if (r.opener && r.lateMin) b.push("تأخير " + r.lateMin + " د");
  if (!r.opener && r.shortMin) b.push("نقص " + r.shortMin + " د");
  if (r.exitOk) b.push("خروج بعذر " + r.exitOk + " د");
  if (r.exitBad) b.push("خروج مرفوض " + r.exitBad + " د");
  return b;
}

// ---------------------------------------------------------------------
// الخروج المؤقت — عرض مشترك للموظف والإدارة
// ---------------------------------------------------------------------
const EXIT_PILL = { "مفتوح": "warn", "بانتظار": "info", "موافق": "ok", "مرفوض": "bad" };
const EXIT_WORD = { "مفتوح": "مفتوح — لم يُسجَّل الرجوع", "بانتظار": "بانتظار الموافقة", "موافق": "موافق (بعذر)", "مرفوض": "مرفوض (نقص ساعات)" };
function exitPill(x){ return `<span class="att-pill ${EXIT_PILL[x.status] || "mute"}">${esc(EXIT_WORD[x.status] || x.status)}</span>`; }
// "خروج 2:10 م – 3:05 م (55 د)"
function exitSpan(x){ return "خروج " + attFmt12(x.out) + " – " + (x.back ? attFmt12(x.back) + " (" + x.dur + " د)" : "…"); }
// وقت التسجيل الفعلي المحفوظ: "خروج 2026-12-01 14:05 | رجوع 2026-12-01 15:10" أو "طلب 2026-12-03 09:12"
function exitReal(x){
  const parts = [];
  String(x.real || "").split(" | ").forEach(p => {
    const m = p.match(/^(خروج|رجوع|طلب) (\d{4}-\d{2}-\d{2}) (\d{2}:\d{2})/); if (!m) return;
    const when = (m[2] !== x.date ? dm(m[2]) + " " : "") + attFmt12(m[3]);
    parts.push(m[1] === "طلب" ? "أُدخل يدويًا " + when : m[1] + " فعليًا " + when);
  });
  return parts.join("، ");
}
// ملاحظات اليوم كما يراها الموظف (الخروج المفتوح له تنبيه خاص فوق، فلا نكرره هنا)
function empFlags(r){ return (r.flags || []).filter(f => !/^خروج مؤقت مفتوح/.test(f)); }
function exitLines(list){
  return (list || []).map(x => `<small class="att-exit-line">🚪 ${esc(exitSpan(x))} ${exitPill(x)}${x.note ? ` <span class="att-exit-note">${esc(x.note)}</span>` : ""}</small>`).join("");
}

// ---------------------------------------------------------------------
// الإغلاق المبكر بأمر الإدارة — الحالة (بانتظار / معتمد / مرفوض) للموظف وللإدارة
// ---------------------------------------------------------------------
const CL_PILL = { "بانتظار": "info", "معتمد": "ok", "مرفوض": "bad" };
const CL_WORD = { "بانتظار": "إغلاق بانتظار موافقة الإدارة", "معتمد": "إغلاق معتمد (النقص بعذر)", "مرفوض": "إغلاق مرفوض (النقص بلا عذر)" };
function closurePill(c, late){
  return `<span class="att-pill ${CL_PILL[c.status] || "mute"}">${esc(CL_WORD[c.status] || c.status)}</span>${late ? ' <span class="att-pill warn">متأخر</span>' : ""}`;
}
// وسم الاعتماد نيابةً عن الإدارة: يظهر فقط حين اعتمد إسلام (c.proxy / c.via محفوظان بالخادم)
const CL_PROXY_NAMES = ["عبد الوهاب", "عبد المنعم"], CL_VIA = ["اتصال", "واتساب", "حضوري"];
function proxyText(c){ return c && c.status === ATT_CLOSE.OK && c.proxy ? `اعتُمد نيابةً عن الإدارة (وافق: ${c.proxy}، ${c.via || "—"})` : ""; }
function proxyTag(c){ const t = proxyText(c); return t ? ` <span class="att-pill info">${esc(t)}</span>` : ""; }
// سطر الإغلاق المبكر داخل سجل يوم (r.closure من حساب الخادم)
function closureLine(r, rules){
  const c = r && r.closure; if (!c) return "";
  const late = attClosureOverdue({ status: c.status, date: r.date }, todayStr(), rules || (MY && MY.rules));
  const mine = MY && MY.emp && c.emp === MY.emp.name;
  const extra = c.status === ATT_CLOSE.REJECTED && c.reason ? ` · السبب: ${c.reason}`
    : c.status === ATT_CLOSE.OK && !c.covered && !mine ? " · لا يشملك (انصرفت قبل الإغلاق)"
    : c.status === ATT_CLOSE.PENDING ? " · لا خصم حتى تقرر الإدارة" : "";
  return `<small class="att-exit-line">🔒 إغلاق بأمر الإدارة ${esc(attFmt12(c.time))} — ${esc(mine ? "أنت" : firstName(c.emp))} ${closurePill(c, late)}${proxyTag(c)}<span class="att-exit-note">${esc(extra)}</span></small>`;
}
// إغلاق مبكر ليوم سابق (أو اليوم): تاريخ + وقت الإغلاق + ملاحظة إلزامية، ويمرّ بموافقة الإدارة
function openCloseAdd(){
  const today = todayStr();
  const dateStyle = "font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:center;color-scheme:dark";
  const rules = attMergeRules(MY && MY.rules);
  openSheet(`<h2>إغلاق مبكر بأمر الإدارة</h2>
    <p>إذا أغلقت المحل قبل ${esc(attFmt12(rules.work_end))} بأمر الإدارة ولم تسجّله (اليوم أو في أي يوم سابق)، سجّله هنا. يجب أن يكون بعد حضورك في ذلك اليوم، ويبقى بانتظار موافقة الإدارة ولا يُخصم شيء حتى تقرر.</p>
    <div class="att-field"><label for="attClDate">التاريخ</label><input type="date" id="attClDate" value="${today}" max="${today}" style="${dateStyle}"></div>
    <div class="att-hint" id="attClDay" style="margin:-8px 0 12px"></div>
    <div class="att-field"><label for="attClTime">وقت الإغلاق</label><input type="time" id="attClTime" value="" step="60"></div>
    <div class="att-field"><label for="attClNote">من أمرك بالإغلاق ولماذا (إلزامي)</label><input type="text" id="attClNote" maxlength="200" placeholder="مثال: قال عبد الوهاب نغلق بسبب انقطاع الكهرباء"></div>
    <div class="msg" id="attClMsg"></div>
    <div class="att-btns"><button class="att-btn main" id="attClOk">إرسال للإدارة</button><button class="att-btn" id="attClCancel">إلغاء</button></div>`);
  const dayRec = () => (MY.records || []).find(r => r.date === $("#attClDate").value);
  const info = () => {
    const v = $("#attClDate").value, r = dayRec();
    $("#attClDay").textContent = !v ? "" : attDayName(v) + (r && r.inTime ? " — حضورك " + attFmt12(r.inTime) + (r.outTime ? " · انصراف " + attFmt12(r.outTime) : "")
      : v.slice(0, 7) === (MY.month || today.slice(0, 7)) ? " — لا يوجد حضور مسجّل لك لهذا اليوم" : "");
  };
  $("#attClDate").oninput = info; $("#attClDate").onchange = info; info();
  // أي تعديل يمسح رسالة الخطأ السابقة
  ["attClDate", "attClTime", "attClNote"].forEach(id => $("#" + id).addEventListener("input", () => { const m = $("#attClMsg"); m.textContent = ""; m.className = "msg"; }));
  $("#attClCancel").onclick = closeSheet;
  $("#attClOk").onclick = async () => {
    const msg = $("#attClMsg"), date = $("#attClDate").value, time = normTime($("#attClTime").value), note = $("#attClNote").value.trim();
    const err = t => { msg.textContent = t; msg.className = "msg err"; };
    if (!date) return err("اختر التاريخ");
    if (date > today) return err("لا يمكن تسجيل إغلاق ليوم لم يأتِ بعد");
    const r = dayRec();
    // تحقق مبكر إذا كان اليوم ضمن الشهر المعروض (والخادم يتحقق دائمًا ولأي شهر)
    const e = (r || date.slice(0, 7) === MY.month) ? attClosureCheck(r, time, rules, note) : (!note ? "اكتب ملاحظة: من أمرك بالإغلاق ولماذا" : !time ? "اختر وقت الإغلاق" : "");
    if (e) return err(e);
    $("#attClOk").disabled = true; msg.innerHTML = '<span class="spinner"></span> جارِ الإرسال…'; msg.className = "msg";
    try {
      const res = await guardedWrite("جارٍ إرسال طلب الإغلاق…", rid => call("emp_close_add", { date, time, note }, { rid }), { okText: "تم الإرسال" });
      closeSheet();
      alertMsg(`تم إرسال طلب الإغلاق المبكر للإدارة (${shortDate(date)}، ${attFmt12(res.closure.time)}). يبقى بانتظار موافقتها ولا يُخصم شيء حتى تقرر.`, "تم الإرسال");
      refreshMe().then(() => renderEmployee()).catch(() => {});
    } catch (e2) { err(e2.message); $("#attClOk").disabled = false; }
  };
}

function catPill(r){
  if (r.inStatus === ATT_STATUS.LEAVE) return '<span class="att-pill lv">عطلة</span>';
  if (attIsLeaveRequest(r)) return '<span class="att-pill info">طلب عطلة — بانتظار الموافقة</span>';
  if (r.inStatus === ATT_STATUS.TRIP) return '<span class="att-pill tr">سفر عمل</span>';
  if (attIsTripRequest(r)) return '<span class="att-pill info">طلب سفر عمل — بانتظار الموافقة</span>';
  if (r.inStatus === ATT_STATUS.CLOSED) return '<span class="att-pill cl">الشركة مغلقة</span>';
  if (r.inStatus === ATT_STATUS.PENDING || r.outStatus === ATT_STATUS.PENDING || r.pending) return '<span class="att-pill info">بانتظار الموافقة</span>';
  if (r.inStatus === ATT_STATUS.ABSENT || r.inStatus === ATT_STATUS.REJECTED) return `<span class="att-pill bad">${esc(r.cat || "غياب")}</span>`;
  if (r.inStatus === ATT_STATUS.ABSENT_EXCUSED) return '<span class="att-pill mute">غياب بعذر</span>';
  if (r.cat === "منتظم") return '<span class="att-pill ok">منتظم</span>';
  if (r.cat === "سماح شهري" || r.cat === "عذر طارئ") return `<span class="att-pill mute">${esc(r.cat)}</span>`;
  if (!r.cat) return "";
  if (r.cat === "لم يسجّل انصرافه") return '<span class="att-pill mute">لم يسجّل انصرافه</span>';
  return `<span class="att-pill ${r.deduct > 0 ? "bad" : "warn"}">${esc(r.cat)}</span>`;
}

function renderEmployee(syncing){
  const body = $("#attEmpBody"); if (!MY) return;
  const me = getMe() || {};
  const rules = attMergeRules(MY.rules);
  const s = MY.summary || { deduct: 0, points: 0, t2: 0, t3: 0, t4: 0, pending: 0 };
  const t = MY.today;
  const workday = attIsWorkday(todayStr(), rules);
  let todayHtml;
  if (!workday) todayHtml = '<div class="att-empty" style="padding:6px">اليوم عطلة</div>';
  else if (!t || (!t.inTime && !t.inStatus)) todayHtml = `<p style="margin:0;font-size:13px;color:var(--steel-500)">لم تسجّل حضورك اليوم بعد.</p><div class="att-btns"><button class="att-btn main" id="attDoIn">تسجيل الحضور</button></div>`;
  else if (!t.inTime) todayHtml = `<p style="margin:0;font-size:13px">${catPill(t)}</p>${(t.inStatus === ATT_STATUS.CLOSED || t.inStatus === ATT_STATUS.TRIP) && t.note ? `<small style="color:var(--steel-500)">${esc(prettyReq(t.note))}</small>` : ""}`;
  else {
    const hrs = MY.emp.hours || attHoursFor(MY.emp.name, rules);
    const so = t.outTime ? t.workedMin : Math.max(0, attToMin(nowHM()) - attToMin(t.inTime));
    todayHtml = `<div class="att-row" style="border:none;padding:0"><div class="l"><b>حضور ${esc(attFmt12(t.inTime))}${t.outTime ? " · انصراف " + esc(attFmt12(t.outTime)) : ""}</b>
      <small>${t.opener ? "فتحت المحل · " : ""}${t.closer ? "أغلقت المحل · " : ""}${t.outTime ? "عملت " : "عملت حتى الآن "}${attFmtDur(so)} من ${fmtHours(hrs * 60)}</small>
      ${empFlags(t).length ? `<small style="color:#FFC94D">${esc(empFlags(t).join("، "))}</small>` : ""}
      ${t.pending ? `<small>${esc(t.pending)}</small>` : ""}${closureLine(t)}</div><div class="r">${t.outTime ? catPill(t) : ""}</div></div>`;
  }
  // الخروج المؤقت: اليوم «خروج مؤقت» ← ثم «رجوع»، وأي خروج بقي مفتوحًا يظهر في الأعلى لتسجيل رجوعه
  const today = todayStr();
  const openExits = MY.openExits || [];
  const openToday = t && t.inTime && !t.outTime ? openExits.find(x => x.date === today) : null;
  const todayExits = (MY.exits || []).filter(x => x.date === today);
  if (t && t.inTime) todayHtml += `
      ${todayExits.length ? `<div class="att-exit-today">${exitLines(todayExits)}</div>` : ""}
      ${openToday ? `<div class="att-alert warn" style="margin:10px 0 0;padding:10px;font-size:12.5px"><b>أنت في خروج مؤقت منذ ${esc(attFmt12(openToday.out))}</b>اضغط «رجوع» عند عودتك.</div>` : ""}
      ${!t.outTime ? `<div class="att-btns">${openToday
        ? `<button class="att-btn main" data-exback="${esc(openToday.id)}">رجوع</button><button class="att-btn" id="attDoOut">تسجيل الانصراف</button>`
        : `<button class="att-btn main" id="attDoOut">تسجيل الانصراف</button><button class="att-btn" id="attDoExit">🚪 خروج مؤقت</button>`}</div>` : ""}`;
  const staleOpen = openExits.filter(x => x !== openToday);
  const rows = MY.records.slice().reverse().map(r => `
    <div class="att-row"><div class="l"><b>${esc(shortDate(r.date))}</b>
      <small>${r.inTime ? `<span class="times">${esc(attFmt12(r.inTime))}${r.outTime ? " – " + esc(attFmt12(r.outTime)) : ""}</span>` : ""}
      ${r.inDiff ? " · سُجّل فعليًا " + esc(attFmt12(r.inReal)) : ""}${dayBits(r).length ? " · " + esc(dayBits(r).join(" · ")) : ""}${r.deduct ? " · خصم " + fmtDays(r.deduct) + " يوم" : ""}${r.points ? " · +" + r.points + " نقطة" : ""}</small>
      ${exitLines(r.exits)}${closureLine(r)}
      ${empFlags(r).length ? `<small style="color:#FFC94D">${esc(empFlags(r).join("، "))}</small>` : ""}
      ${r.pending ? `<small style="color:#9DB8FF">${esc(prettyReq(r.pending))}</small>` : ""}
      ${r.inTime ? `<button class="att-link" data-edit="${esc(r.id)}">طلب تعديل الوقت</button>` : ""}${r.inTime && !r.outTime && r.date < todayStr() && r.inStatus !== ATT_STATUS.REJECTED ? ` <button class="att-link" data-addout="${esc(r.date)}">أضف وقت الانصراف</button>` : ""}</div>
      <div class="r">${catPill(r)}</div></div>`).join("");
  body.innerHTML = `
    <div class="att-row" style="border:none;padding:0 0 12px"><div class="l"><b style="font-size:15px">${esc(MY.emp.name)}</b><small>${esc(attMonthTitle(MY.month))}</small></div>
      <div class="r"><button class="att-link" id="attNotMe">لست ${esc(firstName(MY.emp.name))}؟</button></div></div>
    ${syncing ? '<div class="att-hint" style="margin:-6px 0 10px"><span class="spinner"></span> جارِ التحديث…</div>' : ""}
    ${me.pending ? `<div class="att-alert warn" style="padding:10px;font-size:12.5px">طلب تغيير الاسم إلى ${esc(me.pending)} بانتظار موافقة الإدارة.</div>${codeBox(me.code)}` : ""}
    ${rangeGroups(MY.records.filter(r => r.inStatus === ATT_STATUS.CLOSED && r.date > todayStr())).map(g => `<div class="att-alert info" style="padding:10px;font-size:12.5px"><strong>الشركة مغلقة ${esc(rangeText(g.dates))}</strong>${esc(g.note.replace(/^إغلاق الشركة — /, "السبب: "))}</div>`).join("")}
    ${staleOpen.map(x => `<div class="att-alert warn" style="padding:10px;font-size:12.5px"><b>خروج مؤقت مفتوح — ${esc(shortDate(x.date))}</b>خرجت الساعة ${esc(attFmt12(x.out))} ولم تسجّل رجوعك. لا يُحسب هذا الخروج حتى تسجّل وقت الرجوع.
      <div class="att-btns"><button class="att-btn main" data-exback="${esc(x.id)}">تسجيل وقت الرجوع</button></div></div>`).join("")}
    ${MY.monthComplete === false ? `<div class="att-alert info" style="padding:10px;font-size:12.5px"><b>الشهر غير مكتمل في الحساب</b>يوجد إغلاق مبكر بانتظار قرار الإدارة. لا يُخصم شيء من الأيام المرتبطة به حتى تقرر.</div>` : ""}
    <div class="att-box"><h3>اليوم <span class="sub">${esc(shortDate(todayStr()))}</span></h3>${todayHtml}</div>
    <div class="att-stats">
      <div class="att-stat"><span class="k">خصم الشهر</span><span class="v">${fmtDays(s.deduct)} <small>يوم</small></span></div>
      <div class="att-stat"><span class="k">النقاط</span><span class="v">${s.points}</span></div>
      <div class="att-stat"><span class="k">ساعات الشهر</span><span class="v">${attFmtDur(s.workedMin || 0)}</span></div>
      <div class="att-stat"><span class="k">أيام العطل</span><span class="v">${s.leave || 0}${s.leavePending ? ` <small>+${s.leavePending} طلب</small>` : ""}</span></div>
      ${s.trip || s.tripPending ? `<div class="att-stat"><span class="k">أيام سفر العمل</span><span class="v">${s.trip || 0}${s.tripPending ? ` <small>+${s.tripPending} بانتظار الموافقة</small>` : ""}</span></div>` : ""}
      ${s.closed ? `<div class="att-stat"><span class="k">إغلاق الشركة</span><span class="v">${s.closed} <small>أيام</small></span></div>` : ""}
      ${s.exitOkMin || s.exitPending || s.exitOpen ? `<div class="att-stat"><span class="k">خروج مؤقت بعذر</span><span class="v">${attFmtDur(s.exitOkMin || 0)}${s.exitPending || s.exitOpen ? ` <small>+${(s.exitPending || 0) + (s.exitOpen || 0)} بانتظار</small>` : ""}</span></div>` : ""}
    </div>
    <div class="att-btns" style="margin:-4px 0 14px"><button class="att-btn" id="attAddDay">➕ نسيت التسجيل في يوم سابق</button><button class="att-btn" id="attAddLeave">🌴 طلب عطلة</button><button class="att-btn" id="attAddTrip">✈️ سفر عمل</button><button class="att-btn" id="attAddExit">🚪 إذن خروج</button><button class="att-btn" id="attAddClose">🔒 إغلاق مبكر بأمر الإدارة</button></div>
    <div class="att-box"><h3>سجل الشهر</h3>${rows || '<div class="att-empty">لا توجد سجلات بعد</div>'}</div>`;
  $("#attAddDay").onclick = () => openAddDay("work");
  $("#attAddLeave").onclick = () => openAddDay("leave");
  $("#attAddTrip").onclick = () => openRangeSheet("trip");
  $("#attAddExit").onclick = () => openExitManual();
  $("#attAddClose").onclick = () => openCloseAdd();
  $("#attDoIn") && ($("#attDoIn").onclick = openCheckIn);
  $("#attDoOut") && ($("#attDoOut").onclick = openCheckOut);
  $("#attDoExit") && ($("#attDoExit").onclick = () => openExitLive("out"));
  body.querySelectorAll("[data-exback]").forEach(b => b.onclick = () => openExitLive("back", openExits.find(x => x.id === b.dataset.exback)));
  $("#attNotMe").onclick = async () => { await askIdentity(true); renderEmployee(); };
  body.querySelectorAll("[data-edit]").forEach(b => b.onclick = () => openEditRequest(MY.records.find(r => r.id === b.dataset.edit)));
  body.querySelectorAll("[data-addout]").forEach(b => b.onclick = () => openAddDay("work", { date: b.dataset.addout, part: "out" }));
}

// إضافة يوم سابق نسي تسجيله، أو طلب عطلة — بانتظار موافقة الإدارة
function addDays(ds, n){ const d = attParseDate(ds); d.setDate(d.getDate() + n); return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
function openAddDay(kind, preset){
  const rules = attMergeRules(MY.rules), today = todayStr(), isLeave = kind === "leave";
  const def = preset && preset.date ? preset.date : isLeave ? today : addDays(today, -1);
  openSheet(`<h2>${isLeave ? "طلب عطلة" : "تسجيل يوم سابق"}</h2>
    <p>${isLeave ? "اختر يوم العطلة (اليوم، أو يومًا سابقًا، أو قادمًا). يُرسل الطلب للإدارة، ولا يُعتمد إلا بموافقتها." : "إذا نسيت تسجيل حضورك أو انصرافك في يوم سابق، سجّله هنا. لا يُعتمد إلا بموافقة الإدارة."}</p>
    <div class="att-field"><label for="attAdDate">التاريخ</label><input type="date" id="attAdDate" value="${def}" max="${isLeave ? addDays(today, 45) : today}" min="${addDays(today, -45)}" style="font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:center;color-scheme:dark"></div>
    <div class="att-hint" id="attAdDayName" style="margin:-8px 0 12px"></div>
    ${isLeave ? "" : `<div class="att-field"><label>ماذا تريد أن تسجّل؟</label>
        <div class="att-seg" id="attAdPart"><button type="button" data-part="in">الحضور فقط</button><button type="button" data-part="out">الانصراف فقط</button><button type="button" data-part="both">الحضور والانصراف</button></div></div>
      <div class="att-grid2"><div class="att-field" id="attAdInBox"><label for="attAdIn">وقت الحضور</label><input type="time" id="attAdIn" value="${esc(rules.work_start)}"></div>
      <div class="att-field" id="attAdOutBox"><label for="attAdOut">وقت الانصراف</label><input type="time" id="attAdOut" value=""></div></div>
      <label class="att-check" id="attAdOpenerBox"><input type="checkbox" id="attAdOpener"><span>فتحت المحل ذلك اليوم</span></label>
      <label class="att-check" id="attAdCloserBox"><input type="checkbox" id="attAdCloser"><span>أغلقت المحل ذلك اليوم</span></label>`}
    <div class="att-field"><label for="attAdWhy">${isLeave ? "سبب العطلة" : "لماذا لم تسجّل في وقتها؟"}</label><input type="text" id="attAdWhy" maxlength="200" placeholder="${isLeave ? "مثال: ظرف عائلي" : "مثال: نسيت، أو كان الإنترنت مقطوعًا"}"></div>
    <div class="msg" id="attAdMsg"></div>
    <div class="att-btns"><button class="att-btn main" id="attAdOk">إرسال للإدارة</button><button class="att-btn" id="attAdCancel">إلغاء</button></div>`);
  // الاختيار: حضور فقط / انصراف فقط / الاثنان — يُظهر الخانات المطلوبة فقط
  let part = (preset && preset.part) || "in", partTouched = !!(preset && preset.part);
  const setPart = p => {
    part = p; if (isLeave) return;
    $("#attAdPart").querySelectorAll("button").forEach(b => b.classList.toggle("on", b.dataset.part === p));
    $("#attAdInBox").style.display = $("#attAdOpenerBox").style.display = p === "out" ? "none" : "";
    $("#attAdOutBox").style.display = $("#attAdCloserBox").style.display = p === "in" ? "none" : "";
    $("#attAdWhy").placeholder = p === "out" ? "مثال: نسيت تسجيل الانصراف" : "مثال: نسيت، أو كان الإنترنت مقطوعًا";
  };
  if (!isLeave) { $("#attAdPart").querySelectorAll("button").forEach(b => b.onclick = () => { partTouched = true; setPart(b.dataset.part); showDay(); }); setPart(part); }
  const showDay = () => {
    const v = $("#attAdDate").value, el = $("#attAdDayName"); if (!v) { el.textContent = ""; return; }
    const ex = MY.records.find(r => r.date === v);
    const noOut = !isLeave && ex && ex.inTime && !ex.outTime;
    if (noOut && !partTouched && part !== "out") setPart("out");
    el.textContent = attDayName(v) + (!attIsWorkday(v, rules) ? " — عطلة أسبوعية" : noOut && part === "out" ? " — حضورك مسجّل " + attFmt12(ex.inTime) + " بدون انصراف" : noOut ? " — حضورك مسجّل لهذا اليوم، اختر «الانصراف فقط»" : !isLeave && part === "out" && !(ex && ex.inTime) ? " — لا يوجد حضور مسجّل لهذا اليوم" : ex && ex.inTime ? " — يوجد تسجيل لهذا اليوم، استخدم طلب تعديل الوقت" : ex && ex.inStatus === ATT_STATUS.LEAVE ? " — مسجّل عطلة" : ex && ex.inStatus === ATT_STATUS.TRIP ? " — مسجّل سفر عمل" : ex && ex.inStatus === ATT_STATUS.CLOSED ? " — الشركة مغلقة" : "");
  };
  $("#attAdDate").onchange = showDay; showDay();
  $("#attAdCancel").onclick = closeSheet;
  $("#attAdOk").onclick = async () => {
    const msg = $("#attAdMsg"), date = $("#attAdDate").value, reason = $("#attAdWhy").value.trim();
    const err = t => { msg.textContent = t; msg.className = "msg err"; };
    if (!date) return err("اختر التاريخ");
    if (!isLeave && date > today) return err("لا يمكن تسجيل حضور ليوم لم يأتِ بعد");
    if (!attIsWorkday(date, rules)) return err("هذا اليوم عطلة أسبوعية");
    const payload = { kind, date, reason };
    if (!isLeave) {
      const ex = MY.records.find(r => r.date === date);
      payload.part = part;
      payload.inTime = part === "out" ? "" : normTime($("#attAdIn").value); payload.outTime = part === "in" ? "" : normTime($("#attAdOut").value);
      payload.opener = part !== "out" && $("#attAdOpener").checked; payload.closer = part !== "in" && $("#attAdCloser").checked;
      if (date === today && ((payload.inTime && isFutureTime(payload.inTime)) || (payload.outTime && isFutureTime(payload.outTime)))) return err(FUTURE_MSG);
      if (part === "out") {
        if (date >= today) return err("انصراف اليوم يُسجَّل من زر «تسجيل الانصراف»");
        if (!ex || !ex.inTime) return err("لا يوجد حضور مسجّل لهذا اليوم — اختر «الحضور والانصراف»");
        if (ex.outTime) return err("انصرافك مسجّل لهذا اليوم — استخدم «طلب تعديل الوقت» من السجل");
        if (!payload.outTime) return err("اختر وقت الانصراف");
        if (attToMin(payload.outTime) <= attToMin(ex.inTime)) return err("وقت الانصراف لازم يكون بعد وقت الحضور (" + attFmt12(ex.inTime) + ")");
      } else {
        if (ex && ex.inTime) return err(ex.outTime ? "يوجد تسجيل لهذا اليوم — استخدم «طلب تعديل الوقت» من السجل" : "حضورك مسجّل لهذا اليوم — اختر «الانصراف فقط»");
        if (!payload.inTime) return err("اختر وقت الحضور");
        if (part === "both" && !payload.outTime) return err("اختر وقت الانصراف");
        if (payload.outTime && attToMin(payload.outTime) <= attToMin(payload.inTime)) return err("وقت الانصراف لازم يكون بعد وقت الحضور");
      }
    }
    if (!reason) return err(isLeave ? "اكتب سبب العطلة" : "اكتب السبب");
    $("#attAdOk").disabled = true; msg.innerHTML = '<span class="spinner"></span> جارِ الإرسال…'; msg.className = "msg";
    try {
      await guardedWrite("جارٍ إرسال الطلب…", rid => call("emp_add_day", payload, { rid }), { okText: "تم الإرسال" });
      closeSheet();
      alertMsg(isLeave ? "تم إرسال طلب العطلة للإدارة، ويظهر في سجلك بعد الموافقة." : part === "out" ? "تم إرسال وقت الانصراف للإدارة، ويُعتمد بعد موافقتها." : "تم إرسال تسجيل اليوم للإدارة، ويُعتمد بعد موافقتها.", "تم الإرسال");
      refreshMe().then(() => renderEmployee()).catch(() => {});
    } catch (e) { err(e.message); $("#attAdOk").disabled = false; }
  };
}

// أيام العمل بين تاريخين (شاملة)
function workdaysBetween(from, to, rules){
  const out = []; if (!from || !to || to < from) return out;
  for (let d = from; d <= to && out.length < 400; d = addDays(d, 1)) if (attIsWorkday(d, rules)) out.push(d);
  return out;
}
const dm = ds => Number(ds.slice(8)) + "/" + Number(ds.slice(5, 7));
// نص الطلب للعرض: بدون رقم الطلب والتواريخ الكاملة
function prettyReq(t){
  return String(t || "").replace(/#\w+ /, "").replace(/(تعديل (?:الحضور|الانصراف) إلى )(\d{1,2}:\d{2})/g, (m, a, b) => a + attFmt12(b)).replace(/\((\d{4}-\d{2}-\d{2}) → (\d{4}-\d{2}-\d{2})\)/g, (m, a, b) => "من " + dm(a) + " إلى " + dm(b));
}
// «11:52 م ← 11:52 ص» لكل تعديل وقت معلّق (الوقت الحالي في السجل ← الوقت المطلوب)
function editArrows(r){
  const out = [];
  String(r.pending || "").split(" | ").forEach(p => {
    const m = p.match(/تعديل (الحضور|الانصراف) إلى (\d{1,2}:\d{2})/);
    if (m) out.push(m[1] + " " + attFmt12(m[1] === "الحضور" ? r.inTime : r.outTime) + " ← " + attFmt12(m[2]));
  });
  return out.join(" · ");
}
function rangeText(dates){ return dates.length === 1 ? "يوم " + attDayName(dates[0]) + " " + dm(dates[0]) : "من " + dm(dates[0]) + " إلى " + dm(dates[dates.length - 1]); }
// تجميع أيام متتالية بنفس الملاحظة (للإغلاق وسفر العمل)
function rangeGroups(records, byEmp){
  const g = {};
  records.slice().sort((a, b) => a.date < b.date ? -1 : 1).forEach(r => {
    const note = String(r.note || "").split(" | ").filter(x => /إغلاق الشركة|سفر عمل/.test(x)).pop() || "";
    const k = (byEmp ? r.emp : "") + "|" + note;
    (g[k] || (g[k] = { emp: r.emp, note, dates: [] })).dates.push(r.date);
  });
  Object.values(g).forEach(x => { x.dates = [...new Set(x.dates)]; });
  return Object.values(g);
}

// سفر عمل (طلب من الموظف أو إضافة من الإدارة) أو إغلاق الشركة — لفترة من تاريخ إلى تاريخ
function openRangeSheet(kind){
  const admin = kind !== "trip", rules = attMergeRules(admin ? ADM.rules : MY.rules), today = todayStr();
  const title = { trip: "طلب سفر عمل", admin_trip: "إضافة سفر عمل لموظف", closure: "إغلاق الشركة" }[kind];
  const intro = { trip: "إذا كنت مسافرًا في مهمة للشركة، اختر بداية ونهاية السفر. تُحسب كل الأيام أيام عمل كاملة بدون خصم، ولا تُحسب من عطلك. يُرسل الطلب للإدارة ولا يُعتمد إلا بموافقتها.",
    admin_trip: "يُعتمد مباشرة بدون طلب. تُحسب الأيام أيام عمل كاملة بدون خصم، ولا تُحسب عطلة.",
    closure: "لكل الموظفين: لا يُحسب غيابًا ولا عطلة ولا خصمًا، ولا يُطلب تسجيل الحضور في هذه الأيام. الموظف الذي سجّل حضوره فعلًا في أحد هذه الأيام يبقى سجله كما هو." }[kind];
  const emps = admin ? ADM.employees.filter(e => e.active && e.counted !== false) : [];
  const dateIn = (id, label, v) => `<div class="att-field"><label for="${id}">${label}</label><input type="date" id="${id}" value="${v}" style="font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:center;color-scheme:dark"></div>`;
  openSheet(`<h2>${title}</h2><p>${intro}</p>
    ${kind === "admin_trip" ? `<div class="att-field"><label for="attRgEmp">الموظف</label><select id="attRgEmp">${emps.map(e => `<option value="${esc(e.id)}">${esc(e.name)}</option>`).join("")}</select></div>` : ""}
    <div class="att-grid2">${dateIn("attRgFrom", "من تاريخ", today)}${dateIn("attRgTo", "إلى تاريخ", today)}</div>
    <div class="att-hint" id="attRgInfo" style="margin:-8px 0 12px"></div>
    <div class="att-field"><label for="attRgWhy">${kind === "closure" ? "سبب الإغلاق" : "الوجهة أو سبب السفر"}</label><input type="text" id="attRgWhy" maxlength="200" placeholder="${kind === "closure" ? "مثال: مناسبة عائلية للإدارة" : "مثال: طرابلس — استلام بضاعة"}"></div>
    <div class="msg" id="attRgMsg"></div>
    <div class="att-btns"><button class="att-btn main" id="attRgOk">${kind === "trip" ? "إرسال للإدارة" : kind === "closure" ? "إغلاق الشركة" : "حفظ"}</button><button class="att-btn" id="attRgCancel">إلغاء</button></div>`);
  const info = () => {
    const f = $("#attRgFrom").value, t = $("#attRgTo").value, el = $("#attRgInfo");
    if (!f || !t) { el.textContent = ""; return; }
    if (t < f) { el.textContent = "تاريخ النهاية قبل البداية"; return; }
    const n = workdaysBetween(f, t, rules).length;
    el.textContent = `من ${attDayName(f)} ${dm(f)} إلى ${attDayName(t)} ${dm(t)} — ${n} ${n === 1 ? "يوم عمل" : "أيام عمل"} (العطلة الأسبوعية لا تُحسب)`;
  };
  $("#attRgFrom").onchange = () => { if (!$("#attRgTo").value || $("#attRgTo").value < $("#attRgFrom").value) $("#attRgTo").value = $("#attRgFrom").value; info(); };
  $("#attRgTo").onchange = info; info();
  $("#attRgCancel").onclick = closeSheet;
  $("#attRgOk").onclick = async () => {
    const msg = $("#attRgMsg"), from = $("#attRgFrom").value, to = $("#attRgTo").value, reason = $("#attRgWhy").value.trim();
    const err = t => { msg.textContent = t; msg.className = "msg err"; };
    if (!from || !to) return err("اختر تاريخ البداية والنهاية");
    if (to < from) return err("تاريخ النهاية قبل البداية");
    const n = workdaysBetween(from, to, rules).length;
    if (!n) return err("لا توجد أيام عمل في هذه الفترة");
    if (!reason) return err(kind === "closure" ? "اكتب سبب الإغلاق" : "اكتب الوجهة أو سبب السفر");
    if (admin && typeof showConfirm === "function") {
      const who = kind === "closure" ? "لكل الموظفين" : "لـ " + $("#attRgEmp").selectedOptions[0].textContent;
      if (!(await showConfirm(`${title} ${who}\n${rangeText(workdaysBetween(from, to, rules))} (${n} أيام عمل)\nسيُسجَّل باسمك في سجل التعديلات.`, { title: "تأكيد", okText: "نعم" }))) return;
    }
    $("#attRgOk").disabled = true; msg.innerHTML = '<span class="spinner"></span> جارِ الحفظ…'; msg.className = "msg";
    try {
      let res;
      if (kind === "trip") res = await guardedWrite("جارٍ إرسال طلب السفر…", rid => call("emp_trip", { from, to, reason }, { rid }), { okText: "تم الإرسال" });
      else if (kind === "admin_trip") { const empId = $("#attRgEmp").value; res = await guardedWrite("جارٍ حفظ السفر…", rid => call("admin_trip_add", { empId, from, to, reason }, { rid })); }
      else res = await guardedWrite("جارٍ حفظ الإغلاق…", rid => call("admin_closure", { from, to, reason }, { rid }));
      closeSheet();
      const sk = res && res.skipped && res.skipped.length ? `\nهذه الأيام لم تتغير لأنها مسجّلة من قبل (حضور أو عطلة أو إغلاق الشركة): ${res.skipped.join("، ")}` : "";
      if (kind === "trip") { alertMsg("تم إرسال طلب سفر العمل للإدارة، ويُعتمد بعد موافقتها." + sk, "تم الإرسال"); refreshMe().then(() => renderEmployee()).catch(() => {}); }
      else { alertMsg((kind === "closure" ? "تم تسجيل إغلاق الشركة." : "تم تسجيل سفر العمل.") + sk, "تم"); await reloadAfterChange(); }
    } catch (e) { err(e.message); $("#attRgOk").disabled = false; }
  };
}

function openEditRequest(r){
  openSheet(`<h2>طلب تعديل الوقت</h2><p>${esc(shortDate(r.date))} — يبقى الوقت الحالي حتى توافق الإدارة على التعديل.</p>
    <div class="att-field"><label for="attEdField">ماذا تريد أن تعدّل؟</label><select id="attEdField"><option value="in">وقت الحضور (${esc(attFmt12(r.inTime))})</option>${r.outTime ? `<option value="out">وقت الانصراف (${esc(attFmt12(r.outTime))})</option>` : ""}</select></div>
    <div class="att-field"><label for="attEdTime">الوقت الصحيح</label><input type="time" id="attEdTime" value="${esc(normTime(r.inTime))}"></div>
    <div class="att-field"><label for="attEdWhy">السبب</label><input type="text" id="attEdWhy" maxlength="200" placeholder="مثال: نسيت التسجيل عند وصولي"></div>
    <div class="msg" id="attEdMsg"></div>
    <div class="att-btns"><button class="att-btn main" id="attEdOk">إرسال للإدارة</button><button class="att-btn" id="attEdCancel">إلغاء</button></div>`);
  $("#attEdField").onchange = () => { $("#attEdTime").value = normTime($("#attEdField").value === "in" ? r.inTime : r.outTime); };
  $("#attEdCancel").onclick = closeSheet;
  $("#attEdOk").onclick = async () => {
    const msg = $("#attEdMsg");
    if (!$("#attEdWhy").value.trim()) { msg.textContent = "اكتب سبب التعديل"; msg.className = "msg err"; return; }
    try {
      const et = normTime($("#attEdTime").value);
      if (!et) { msg.textContent = "اختر الوقت الصحيح"; msg.className = "msg err"; return; }
      if (r.date === todayStr() && isFutureTime(et)) { msg.textContent = FUTURE_MSG; msg.className = "msg err"; return; }
      $("#attEdOk").disabled = true; msg.innerHTML = '<span class="spinner"></span> جارِ الإرسال…'; msg.className = "msg";
      const edPayload = { id: r.id, date: r.date, field: $("#attEdField").value, time: et, reason: $("#attEdWhy").value };
      const edRes = await guardedWrite("جارٍ إرسال طلب التعديل…", rid => call("emp_edit", edPayload, { rid }), { okText: "تم الإرسال", dupTitle: "لديك طلب مماثل قيد المراجعة", dupNote: "لا حاجة لإرسال طلب جديد." });
      closeSheet(); await refreshMe(); renderEmployee();
      if (edRes && edRes.duplicate) alertMsg("تعديل " + (edPayload.field === "out" ? "الانصراف" : "الحضور") + " إلى " + attFmt12(et) + " بانتظار موافقة الإدارة. لا حاجة لإرسال طلب جديد.", "لديك طلب مماثل قيد المراجعة");
      else alertMsg("تم إرسال طلب التعديل للإدارة (" + (edPayload.field === "out" ? "الانصراف" : "الحضور") + " إلى " + attFmt12(et) + "). تواصل معهم للموافقة عليه.", "تم الإرسال");
    } catch (e) { msg.textContent = e.message; msg.className = "msg err"; if ($("#attEdOk")) $("#attEdOk").disabled = false; }
  };
}

// خروج مؤقت حي، أو الرجوع منه (اليوم أو خروج بقي مفتوحًا من يوم سابق)
// الوقت الحالي مكتوب ويمكن تعديله، ووقت التسجيل الفعلي يُحفظ معه دائمًا
function openExitLive(kind, x){
  const isOut = kind === "out", today = todayStr();
  if (!isOut && !x) return;
  const past = !isOut && x.date !== today;
  const dayRec = !isOut ? MY.records.find(r => r.date === x.date) : null;
  const def = past ? normTime(dayRec && dayRec.outTime) : nowHM();
  openSheet(`<h2>${isOut ? "خروج مؤقت" : "رجوع من الخروج"}</h2>
    <p>${isOut ? "سجّل وقت خروجك، وعند عودتك اضغط «رجوع». المدة تُحسب تلقائيًا، ولا تُعتمد إلا بموافقة الإدارة."
      : past ? `خروجك يوم ${esc(shortDate(x.date))} الساعة ${esc(attFmt12(x.out))} بقي مفتوحًا. اختر وقت رجوعك ذلك اليوم.`
      : `خرجت الساعة ${esc(attFmt12(x.out))}. سجّل وقت رجوعك.`}</p>
    <div class="att-field"><label for="attExTime">${isOut ? "وقت الخروج" : "وقت الرجوع"}</label>
      <input type="time" id="attExTime" value="${esc(def)}" step="60">
      <div class="att-hint">${past ? "" : "الوقت الحالي مكتوب تلقائيًا، ويمكنك تعديله. "}وقت التسجيل الفعلي يُحفظ معه ويظهر للإدارة.</div></div>
    ${isOut ? "" : '<div class="att-hint" id="attExDur" style="margin:-6px 0 12px"></div>'}
    <div class="att-field"><label for="attExNote">ملاحظة (اختياري)</label><input type="text" id="attExNote" maxlength="200" placeholder="${isOut ? "مثال: مراجعة طبية، أو مشوار للشركة" : "اختياري"}"></div>
    <div class="msg" id="attExMsg"></div>
    <div class="att-btns"><button class="att-btn main" id="attExOk">${isOut ? "تسجيل الخروج" : "تسجيل الرجوع"}</button><button class="att-btn" id="attExCancel">إلغاء</button></div>`);
  const dur = () => {
    const el = $("#attExDur"); if (!el) return;
    const b = attToMin(normTime($("#attExTime").value)), a = attToMin(x.out);
    el.textContent = b !== null && b > a ? "المدة: " + (b - a) + " دقيقة (" + attFmtDur(b - a) + " ساعة)" : "";
  };
  if (!isOut) { $("#attExTime").oninput = dur; dur(); }
  $("#attExCancel").onclick = closeSheet;
  $("#attExOk").onclick = async () => {
    const msg = $("#attExMsg"), time = normTime($("#attExTime").value), note = $("#attExNote").value.trim();
    const err = t => { msg.textContent = t; msg.className = "msg err"; };
    if (!time) return err(isOut ? "اختر وقت الخروج" : "اختر وقت الرجوع");
    if (!isOut && attToMin(time) <= attToMin(x.out)) return err("وقت الرجوع لازم يكون بعد وقت الخروج (" + attFmt12(x.out) + ")");
    $("#attExOk").disabled = true; msg.innerHTML = '<span class="spinner"></span> جارِ الإرسال…'; msg.className = "msg";
    try {
      const r = await guardedWrite(isOut ? "جارٍ تسجيل الخروج…" : "جارٍ تسجيل الرجوع…",
        rid => call(isOut ? "emp_exit_out" : "emp_exit_back", isOut ? { time, note } : { id: x.id, time, note }, { rid }), { okText: isOut ? "تم تسجيل الخروج" : "تم تسجيل الرجوع" });
      closeSheet();
      alertMsg(isOut ? `تم تسجيل خروجك الساعة ${attFmt12(r.exit.out)}. اضغط «رجوع» عند عودتك.`
                     : `تم تسجيل رجوعك الساعة ${attFmt12(r.exit.back)} — مدة الخروج ${r.exit.dur} دقيقة. أُرسل للإدارة للموافقة.`, "تم");
      await refreshMe(); renderEmployee();
    } catch (e) { err(e.message); $("#attExOk").disabled = false; }
  };
}

// إذن خروج بإدخال يدوي: اليوم أو أي يوم سابق — وقت الخروج ووقت الرجوع (أو عدد الساعات)
function openExitManual(){
  const today = todayStr();
  const dateStyle = "font-family:'IBM Plex Mono',monospace;direction:ltr;text-align:center;color-scheme:dark";
  openSheet(`<h2>إذن خروج</h2>
    <p>إذا خرجت أثناء الدوام (اليوم أو في يوم سابق) ولم تسجّله في وقته، سجّله هنا. يجب أن يكون بين حضورك وانصرافك في ذلك اليوم، ولا يُعتمد إلا بموافقة الإدارة.</p>
    <div class="att-field"><label for="attXmDate">التاريخ</label><input type="date" id="attXmDate" value="${today}" max="${today}" style="${dateStyle}"></div>
    <div class="att-hint" id="attXmDay" style="margin:-8px 0 12px"></div>
    <div class="att-field"><label>كيف تحدد المدة؟</label>
      <div class="att-seg" id="attXmMode"><button type="button" data-m="back">وقت الرجوع</button><button type="button" data-m="hours">عدد الساعات</button></div></div>
    <div class="att-grid2"><div class="att-field"><label for="attXmOut">وقت الخروج</label><input type="time" id="attXmOut" value=""></div>
      <div class="att-field" id="attXmBackBox"><label for="attXmBack">وقت الرجوع</label><input type="time" id="attXmBack" value=""></div>
      <div class="att-field" id="attXmHrsBox"><label for="attXmHrs">عدد الساعات</label><input type="number" id="attXmHrs" min="0.25" max="12" step="0.25" value="1"></div></div>
    <div class="att-hint" id="attXmInfo" style="margin:-8px 0 12px"></div>
    <div class="att-field"><label for="attXmNote">الملاحظة (اختياري)</label><input type="text" id="attXmNote" maxlength="200" placeholder="مثال: مراجعة طبية"></div>
    <div class="msg" id="attXmMsg"></div>
    <div class="att-btns"><button class="att-btn main" id="attXmOk">إرسال للإدارة</button><button class="att-btn" id="attXmCancel">إلغاء</button></div>`);
  let mode = "back";
  const setMode = m => {
    mode = m;
    $("#attXmMode").querySelectorAll("button").forEach(b => b.classList.toggle("on", b.dataset.m === m));
    $("#attXmBackBox").style.display = m === "back" ? "" : "none";
    $("#attXmHrsBox").style.display = m === "hours" ? "" : "none";
    info();
  };
  // وقت الرجوع المحسوب (من وقت الرجوع أو من عدد الساعات)
  const backTime = () => {
    const a = attToMin(normTime($("#attXmOut").value)); if (a === null) return "";
    if (mode === "back") return normTime($("#attXmBack").value);
    const h = Number($("#attXmHrs").value); if (!(h > 0)) return "";
    const m = a + Math.round(h * 60); return m < 1440 ? attFromMin(m) : "";
  };
  const dayRec = () => (MY.records || []).find(r => r.date === $("#attXmDate").value);
  const info = () => {
    const v = $("#attXmDate").value, el = $("#attXmDay"), r = dayRec();
    el.textContent = !v ? "" : attDayName(v) + (r && r.inTime ? " — حضور " + attFmt12(r.inTime) + (r.outTime ? " · انصراف " + attFmt12(r.outTime) : " · لم يُسجَّل الانصراف")
      : v.slice(0, 7) === (MY.month || today.slice(0, 7)) ? " — لا يوجد حضور مسجّل لهذا اليوم" : "");
    const a = normTime($("#attXmOut").value), b = backTime(), inf = $("#attXmInfo");
    inf.textContent = a && b && attToMin(b) > attToMin(a) ? "من " + attFmt12(a) + " إلى " + attFmt12(b) + " — " + (attToMin(b) - attToMin(a)) + " دقيقة" : "";
  };
  $("#attXmMode").querySelectorAll("button").forEach(b => b.onclick = () => setMode(b.dataset.m));
  ["attXmDate", "attXmOut", "attXmBack", "attXmHrs"].forEach(id => { $("#" + id).oninput = info; $("#" + id).onchange = info; });
  setMode("back");
  $("#attXmCancel").onclick = closeSheet;
  $("#attXmOk").onclick = async () => {
    const msg = $("#attXmMsg"), date = $("#attXmDate").value, out = normTime($("#attXmOut").value), back = backTime();
    const err = t => { msg.textContent = t; msg.className = "msg err"; };
    if (!date) return err("اختر التاريخ");
    if (date > today) return err("لا يمكن تسجيل خروج ليوم لم يأتِ بعد");
    if (!out) return err("اختر وقت الخروج");
    if (!back) return err(mode === "back" ? "اختر وقت الرجوع" : "اكتب عدد الساعات");
    // تحقق مبكر إذا كان اليوم ضمن الشهر المعروض (والخادم يتحقق دائمًا)
    const r = dayRec();
    if (r) { const e = attExitCheck(r, r.exits || [], { id: "", out, back }); if (e) return err(e); }
    const payload = { date, out, note: $("#attXmNote").value.trim() };
    if (mode === "back") payload.back = back; else payload.hours = Number($("#attXmHrs").value);
    $("#attXmOk").disabled = true; msg.innerHTML = '<span class="spinner"></span> جارِ الإرسال…'; msg.className = "msg";
    try {
      const res = await guardedWrite("جارٍ إرسال إذن الخروج…", rid => call("emp_exit_add", payload, { rid }), { okText: "تم الإرسال" });
      closeSheet();
      alertMsg(`تم إرسال إذن الخروج للإدارة (${shortDate(date)}، ${attFmt12(res.exit.out)} – ${attFmt12(res.exit.back)}، ${res.exit.dur} دقيقة). يُعتمد بعد موافقتها.`, "تم الإرسال");
      refreshMe().then(() => renderEmployee()).catch(() => {});
    } catch (e) { err(e.message); $("#attXmOk").disabled = false; }
  };
}

// مراقبة دخول الموظف لشاشة الأصناف (بعد إدخال الرمز المشترك)
const empView = $("#view-employee");
let empWasActive = false;
if (empView) new MutationObserver(() => {
  const active = empView.classList.contains("active");
  if (active && !empWasActive && typeof currentViewerRole !== "undefined" && currentViewerRole === "employee") {
    empCard.style.display = "";
    onEmployeeEnter();
  }
  if (active && typeof currentViewerRole !== "undefined" && currentViewerRole !== "employee") empCard.style.display = "none";
  empWasActive = active;
}).observe(empView, { attributes: true, attributeFilter: ["class"] });

// =====================================================================
// الإدارة العامة
// =====================================================================
let ADM = null;
const adminView = $("#view-admin");
if (adminView) new MutationObserver(() => { if (adminView.classList.contains("active")) refreshAdminBadge(); })
  .observe(adminView, { attributes: true, attributeFilter: ["class"] });

function pendingItems(records){
  const out = [], trips = {};
  records.forEach(r => {
    if (attIsTripRequest(r)) { const k = r.emp + "|" + attTripGroup(r); if (trips[k]) trips[k].days.push(r.date); else out.push(trips[k] = { r, kind: "trip", days: [r.date] }); return; }
    if (r.inStatus === ATT_STATUS.PENDING || r.outStatus === ATT_STATUS.PENDING || r.pending) out.push({ r, kind: "pending" });
    if (r.inStatus === ATT_STATUS.ABSENT && /سُجّل تلقائيًا/.test(r.note || "")) out.push({ r, kind: "absent" });
    if (/^طلب نقاط/.test(r.stay || "")) out.push({ r, kind: "stay" });
  });
  return out;
}
async function refreshAdminBadge(){
  try {
    const d = await call("admin_month", {});
    ADM = d; lsSet(LS_ADM, d);
    const n = pendingItems(d.records).length + (d.deviceRequests || []).length + (d.exitsPending || []).length + (d.closuresPending || []).length, b = $("#attPendingBadge");
    if (b) { b.textContent = n; b.style.display = n ? "" : "none"; }
  } catch (e) {}
}

async function loadAdmin(month){
  const body = $("#attAdminBody");
  const want = month || (ADM && ADM.month);
  if (!ADM) { const c = lsGet(LS_ADM); if (c && (!want || c.month === want)) ADM = c; }
  if (ADM && (!want || ADM.month === want)) { renderAdmin(true); }
  else body.innerHTML = '<div class="att-empty"><span class="spinner"></span> جارِ تحميل البيانات…</div>';
  try { ADM = await call("admin_month", { month: want }); lsSet(LS_ADM, ADM); renderAdmin(); }
  catch (e) { if (ADM) renderAdmin(); else body.innerHTML = `<div class="att-empty">${esc(e.message)}</div>`; }
}

function renderAdmin(syncing){
  const body = $("#attAdminBody"), d = ADM, rules = attMergeRules(d.rules);
  const months = d.months.indexOf(d.month) === -1 ? [d.month].concat(d.months) : d.months;
  const pend = pendingItems(d.records);
  const devReq = d.deviceRequests || [];
  // أذونات الخروج المعلّقة (بانتظار) والمفتوحة — من كل الأشهر، الأقدم أولًا
  const exPend = (d.exitsPending || []).slice().sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : attToMin(a.out) - attToMin(b.out));
  const clPend = d.closuresPending || [];
  const pendCount = pend.length + devReq.length + exPend.length + clPend.length;
  // الإغلاق المبكر بأمر الإدارة: القرار لدور «الإدارة» فقط (والخادم يتحقق أيضًا)
  const clHtml = clPend.map(c => {
    const covered = c.date.slice(0, 7) === d.month ? d.records.filter(r => r.date === c.date && r.closure && r.closure.covered && r.inTime) : [];
    const sub = [shortDate(c.date) + (c.date.slice(0, 7) !== d.month ? " (" + attMonthTitle(c.date.slice(0, 7)) + ")" : ""),
      "أغلق الساعة " + attFmt12(c.time), c.source === "يدوي" ? "أُدخل ليوم سابق" : "تسجيل حي", c.note ? "الملاحظة: " + c.note : ""].filter(Boolean).join(" · ");
    return `<div class="att-row" style="display:block"><div class="l"><b>${esc(c.emp)} — إغلاق مبكر بأمر الإدارة</b> ${c.late ? '<span class="att-pill warn">متأخر</span>' : ""}<small>${esc(sub)}</small>
      ${covered.length ? `<small>يشمل من بقي حتى الإغلاق: ${esc(covered.map(r => firstName(r.emp) + (r.shortMin ? " (نقص " + attFmtDur(r.shortMin) + ")" : " (لا نقص)")).join("، "))}</small>` : ""}
      <small>عند الموافقة: المطلوب في ذلك اليوم حتى وقت الإغلاق لكل من بقي حتى الإغلاق، ويُحسب نقصه بعذر. وعند الرفض يُحسب بلا عذر.</small></div>
      ${`<div class="att-btns"><button class="att-btn ok" data-cldec="approve" data-clid="${esc(c.id)}">موافقة</button><button class="att-btn bad" data-cldec="reject" data-clid="${esc(c.id)}">رفض</button></div>`}</div>`;
  }).join("");
  const clBox = clHtml ? `<div class="att-box"><h3>إغلاق مبكر بانتظار الإدارة <span class="sub">${clPend.length}</span></h3>${clHtml}</div>` : "";
  const monthClose = (d.closures || []).slice().sort((a, b) => a.date < b.date ? 1 : a.date > b.date ? -1 : 0);
  const exHtml = exPend.map(x => {
    const open = x.status === ATT_EXIT.OPEN;
    const sub = [shortDate(x.date) + (x.date.slice(0, 7) !== d.month ? " (" + attMonthTitle(x.date.slice(0, 7)) + ")" : ""),
      open ? "خرج " + attFmt12(x.out) + " ولم يسجّل رجوعه" : "من " + attFmt12(x.out) + " إلى " + attFmt12(x.back),
      x.source === "يدوي" ? "إدخال يدوي" : "تسجيل حي", exitReal(x), x.note ? "ملاحظة: " + x.note : ""].filter(Boolean).join(" · ");
    return `<div class="att-row" style="display:block"><div class="l"><b>${esc(x.emp)} — ${open ? "خروج مفتوح" : "خروج مؤقت " + x.dur + " دقيقة"}</b><small>${esc(sub)}</small></div>
      ${open ? '<div class="att-hint" style="margin-top:6px">مفتوح — لا يُحسب شيء حتى يسجّل الموظف رجوعه، وبعدها يظهر هنا للموافقة.</div>'
        : `<div class="att-btns"><button class="att-btn ok" data-exdec="approve" data-exid="${esc(x.id)}">موافقة</button><button class="att-btn bad" data-exdec="reject" data-exid="${esc(x.id)}">رفض</button></div>`}</div>`;
  }).join("");
  const exBox = exHtml ? `<div class="att-box"><h3>أذونات الخروج المعلّقة <span class="sub">${exPend.length}</span></h3>${exHtml}</div>` : "";
  const monthExits = (d.exits || []).slice().sort((a, b) => a.date < b.date ? 1 : a.date > b.date ? -1 : attToMin(b.out) - attToMin(a.out));
  const b = $("#attPendingBadge"); if (b && d.month === d.now.date.slice(0, 7)) { b.textContent = pendCount; b.style.display = pendCount ? "" : "none"; }
  const devHtml = devReq.map(x => `<div class="att-row" style="display:block"><div class="l"><b>${esc(x.current ? "تغيير اسم هاتف: " + x.current + " ← " + x.name : "هاتف جديد باسم " + x.name)}</b>
    <small>${esc((x.reason || "") + (x.at ? " · " + x.at : ""))}</small>${x.code ? `<div class="att-code row"><span>الرمز على هاتفه</span><b dir="ltr">${esc(x.code)}</b></div>` : ""}</div>
    <div class="att-btns"><button class="att-btn ok" data-dev="approve" data-devid="${esc(x.deviceId)}" data-emp="${esc(x.empId)}">موافقة</button><button class="att-btn bad" data-dev="reject" data-devid="${esc(x.deviceId)}" data-emp="${esc(x.empId)}">رفض</button></div></div>`).join("");
  const pendHtml = pend.map(({ r, kind, days }) => {
    let title, sub, btns;
    if (kind === "trip") { const m = String(r.pending).match(/\((\d{4}-\d{2}-\d{2}) → (\d{4}-\d{2}-\d{2})\) — (.*)$/);
      const all = m ? workdaysBetween(m[1], m[2], rules) : days;
      title = `${r.emp} — سفر عمل`; sub = (m ? rangeText([m[1], m[2]]) : rangeText(days)) + " · " + all.length + " أيام عمل" + (m ? " · " + m[3] : "");
      btns = `<button class="att-btn ok" data-dec="approve" data-id="${r.id}">موافقة على السفر</button><button class="att-btn bad" data-dec="reject" data-id="${r.id}">رفض</button>`; }
    else if (kind === "absent") { title = `${r.emp} — غائب`; sub = shortDate(r.date) + " · لم يسجّل حضوره"; btns = `<button class="att-btn" data-dec="absent_excused" data-id="${r.id}">بعذر</button><button class="att-btn bad" data-dec="absent" data-id="${r.id}">بدون عذر</button>`; }
    else if (kind === "stay") { title = `${r.emp} — بقاء بعد الإغلاق`; sub = shortDate(r.date) + " · انصراف " + attFmt12(r.outTime) + " · " + String(r.stay).replace(/^طلب نقاط: /, "") + (r.note ? " · " + r.note : ""); btns = `<button class="att-btn ok" data-dec="stay_points" data-id="${r.id}">منح ${rules.points_per_stay} نقطة</button><button class="att-btn" data-dec="stay_no" data-id="${r.id}">رفض</button>`; }
    else if (attIsLeaveRequest(r)) { title = `${r.emp} — طلب عطلة`; sub = shortDate(r.date) + " · " + String(r.pending).replace(/^طلب عطلة — /, "");
      btns = `<button class="att-btn ok" data-dec="approve" data-id="${r.id}">موافقة على العطلة</button><button class="att-btn bad" data-dec="reject" data-id="${r.id}">رفض</button>`; }
    else if (/^إضافة يوم سابق/.test(r.pending || "")) { title = `${r.emp} — إضافة يوم سابق`;
      sub = shortDate(r.date) + " · حضور " + attFmt12(r.inTime) + (r.outTime ? " · انصراف " + attFmt12(r.outTime) : "") + (r.opener ? " · فتح المحل" : "") + (r.closer ? " · أغلق المحل" : "") + " · " + r.pending.replace(/^إضافة يوم سابق /, "");
      btns = `<button class="att-btn ok" data-dec="approve" data-id="${r.id}">موافقة</button><button class="att-btn bad" data-dec="reject" data-id="${r.id}">رفض (يُحسب غياب)</button>`; }
    else if (/إضافة انصراف ليوم سابق/.test(r.pending || "") && r.inStatus !== ATT_STATUS.PENDING) { title = `${r.emp} — إضافة انصراف ليوم سابق`;
      sub = shortDate(r.date) + " · حضور " + attFmt12(r.inTime) + " · انصراف " + attFmt12(r.outTime) + (r.closer ? " · أغلق المحل" : "") + " · " + r.pending.replace(/^.*إضافة انصراف ليوم سابق /, "");
      btns = `<button class="att-btn ok" data-dec="approve" data-id="${r.id}">موافقة</button><button class="att-btn bad" data-dec="reject" data-id="${r.id}">رفض (يبقى بلا انصراف)</button>`; }
    else { title = `${r.emp} — ${r.inStatus === ATT_STATUS.PENDING ? "حضور " + attFmt12(r.inTime) : r.outStatus === ATT_STATUS.PENDING && !/تعديل/.test(r.pending) ? "انصراف " + attFmt12(r.outTime) : "طلب تعديل"}`;
      sub = shortDate(r.date) + (r.opener ? " · فتح المحل" : "") + " · " + timePair("حضور", r.inTime, r.inReal)
        + (r.outTime ? " · " + timePair("انصراف", r.outTime, r.outReal) : "") + (editArrows(r) ? " · " + editArrows(r) : "") + " · " + prettyReq(r.pending || "") + (r.note ? " · " + r.note : "");
      btns = `<button class="att-btn ok" data-dec="approve" data-id="${r.id}">موافقة</button><button class="att-btn bad" data-dec="reject" data-id="${r.id}">رفض</button><button class="att-btn" data-dec="excuse" data-id="${r.id}">عذر طارئ</button>`; }
    return `<div class="att-row" style="display:block"><div class="l"><b>${esc(title)}</b><small>${esc(sub)}</small></div><div class="att-btns">${btns}</div></div>`;
  }).join("");

  const sums = Object.values(d.summary).sort((a, b) => b.points - a.points || a.deduct - b.deduct);
  const alerts = sums.filter(s => s.diffAlert);
  const dayFl = (d.dayFlags || []).filter(x => x.date < d.now.date || x.flags.some(f => /أكثر من موظف|فتح/.test(f)));
  const closures = rangeGroups(d.records.filter(r => r.inStatus === ATT_STATUS.CLOSED));
  const trips = rangeGroups(d.records.filter(r => r.inStatus === ATT_STATUS.TRIP), true);
  const byKey = {}; d.records.forEach(r => { byKey[r.emp + "|" + r.date] = r; });

  // محتوى كل قسم — يُعرض في شاشة مستقلة عند الضغط على أمره في القائمة
  ADM_PARTS = { devReq, rules,
    pending: (devHtml + pendHtml || (!exBox && !clBox) ? `<div class="att-box">${devHtml + pendHtml || '<div class="att-empty" style="padding:6px">لا توجد طلبات معلّقة</div>'}</div>` : "") + exBox + clBox,
    closes: clBox + `<div class="att-box"><h3>الإغلاق المبكر هذا الشهر <span class="sub">${monthClose.length}</span></h3>
      ${monthClose.map(c => `<div class="att-row" data-person="${esc(c.emp)}" style="cursor:pointer"><div class="l"><b>${esc(c.emp)} — ${esc(shortDate(c.date))}</b>
        <small>أغلق الساعة ${esc(attFmt12(c.time))} · ${esc(c.source === "يدوي" ? "أُدخل ليوم سابق" : "تسجيل حي")}${c.note ? " · " + esc(c.note) : ""}</small>
        ${c.status === ATT_CLOSE.REJECTED && c.reason ? `<small>سبب الرفض: ${esc(c.reason)}</small>` : ""}${proxyText(c) ? `<small>${esc(proxyText(c))}</small>` : ""}${c.by ? `<small>القرار: ${esc(c.by)} · ${esc(c.at)}</small>` : ""}</div>
        <div class="r">${closurePill(c, c.late)}</div></div>`).join("") || '<div class="att-empty" style="padding:6px">لا يوجد إغلاق مبكر هذا الشهر</div>'}</div>`,
    exits: exBox + `<div class="att-box"><h3>أذونات الخروج هذا الشهر <span class="sub">${monthExits.length}</span></h3>
      ${monthExits.map(x => `<div class="att-row" data-person="${esc(x.emp)}" style="cursor:pointer"><div class="l"><b>${esc(x.emp)} — ${esc(shortDate(x.date))}</b>
        <small>${esc(exitSpan(x))} · ${esc(x.source === "يدوي" ? "إدخال يدوي" : "تسجيل حي")}${x.note ? " · " + esc(x.note) : ""}</small>
        ${exitReal(x) ? `<small>${esc(exitReal(x))}</small>` : ""}${x.by ? `<small>القرار: ${esc(x.by)} · ${esc(x.at)}</small>` : ""}</div>
        <div class="r">${exitPill(x)}</div></div>`).join("") || '<div class="att-empty" style="padding:6px">لا توجد أذونات خروج هذا الشهر</div>'}</div>`,
    notes: `<div class="att-box">${alerts.map(s => `<div class="att-row" style="display:block" data-person="${esc(s.emp)}"><div class="l"><b>${esc(s.emp)}</b><small>${esc(s.diffAlert)}</small>
      ${s.diffs.map(x => `<small>• ${esc(shortDate(x.date))}: ${esc(x.inDiff >= x.outDiff ? timePair("حضور", x.inTime, x.inReal) : timePair("انصراف", x.outTime, x.outReal))}</small>`).join("")}</div></div>`).join("") || '<div class="att-empty" style="padding:6px">لا توجد ملاحظات</div>'}</div>`,
    shop: `<div class="att-box">${dayFl.slice().reverse().map(x => `<div class="att-row"><div class="l"><b>${esc(shortDate(x.date))}</b>${x.flags.map(f => `<small>• ${esc(f)}</small>`).join("")}</div></div>`).join("") || '<div class="att-empty" style="padding:6px">لا توجد ملاحظات على فتح وإغلاق المحل</div>'}</div>`,
    grid: `<div class="att-box"><h3>جدول الأيام <span class="sub">اضغط على أي يوم للتفاصيل</span></h3>${heatGrid(d, rules)}</div>`,
    eval: `${STRIP_LEGEND}${sums.map(s => scoreCard(s, d, rules, byKey)).join("") || '<div class="att-empty">لا توجد سجلات لهذا الشهر</div>'}`,
    spans: `<div class="att-btns" style="margin:0 0 14px"><button class="att-btn" id="attCloseCo">🏢 إغلاق الشركة</button><button class="att-btn" id="attAdmTrip">✈️ سفر عمل لموظف</button></div>
      <div class="att-box"><h3>المسجَّل هذا الشهر</h3>
      ${closures.map(g => `<div class="att-row"><div class="l"><b>🏢 الشركة مغلقة ${esc(rangeText(g.dates))}</b><small>${esc(g.note.replace(/^إغلاق الشركة — /, ""))} · ${g.dates.length} أيام عمل</small></div>
        <div class="r"><button class="att-link" data-cancel="closure" data-from="${g.dates[0]}" data-to="${g.dates[g.dates.length - 1]}">إلغاء</button></div></div>`).join("")}
      ${trips.map(g => `<div class="att-row"><div class="l"><b>✈️ ${esc(g.emp)} — سفر عمل ${esc(rangeText(g.dates))}</b><small>${esc(g.note.replace(/^سفر عمل /, "").replace(/^\(.*?\) — /, "").replace(/ — أضافته الإدارة$/, ""))} · ${g.dates.length} أيام عمل</small></div>
        <div class="r"><button class="att-link" data-cancel="trip" data-emp="${esc(g.emp)}" data-from="${g.dates[0]}" data-to="${g.dates[g.dates.length - 1]}">إلغاء</button></div></div>`).join("")}
      ${closures.length || trips.length ? "" : '<div class="att-empty" style="padding:6px">لا يوجد إغلاق أو سفر عمل هذا الشهر</div>'}</div>`
  };

  // القائمة الرئيسية: سطر واحد لكل موظف (هل عليه خصم؟) ثم أوامر تفتح التفاصيل
  const quick = sums.map(s => { const v = deductVerdict(s.deduct);
    return `<div class="att-quick" data-person="${esc(s.emp)}" role="button" tabindex="0"><i class="dot ${v.cls}"></i><b>${esc(s.emp)}</b><span class="att-pill ${v.cls}">${esc(v.short)}</span></div>`; }).join("");
  const cmd = (key, icon, title, sub, n, cls) => `<button class="list-btn" data-sec="${key}"><div class="list-icon">${icon}</div>
    <div class="list-text"><strong>${title}${n ? ` <span class="list-badge${cls ? " " + cls : ""}">${n}</span>` : ""}</strong><span>${sub}</span></div>${ICON.chev}</button>`;
  const spanCount = closures.length + trips.length;
  body.innerHTML = `
    ${syncing ? '<div class="att-hint" style="margin:0 0 8px"><span class="spinner"></span> جارِ التحديث…</div>' : ""}
    <select class="att-month" id="attMonthSel" aria-label="الشهر">${months.map(m => `<option value="${m}" ${m === d.month ? "selected" : ""}>${esc(attMonthTitle(m))}</option>`).join("")}</select>
    ${d.monthComplete === false ? `<div class="att-alert info" style="padding:10px;font-size:12.5px"><b>الشهر غير مكتمل في الحساب</b>${d.pendingClosures} إغلاق مبكر بانتظار قرار الإدارة. لا يُعدّ الشهر مكتملًا حتى تُحسم كل الطلبات المعلقة فيه، والخصومات المرتبطة بها معلّقة.</div>` : ""}
    ${quick ? `<div class="att-box att-quick-box"><h3>خصومات الشهر <span class="sub">اضغط على الموظف لسجله</span></h3>${quick}</div>` : ""}
    <div class="list">
      ${cmd("pending", ICON.clock, "بانتظار الموافقة", pendCount ? "طلبات تحتاج قرارك" : "لا توجد طلبات معلّقة", pendCount)}
      ${cmd("exits", ICON.log, "أذونات الخروج", exPend.length ? "خروج مؤقت ينتظر قرارك أو لم يُغلق" : "الخروج المؤقت أثناء الدوام هذا الشهر: " + monthExits.length, exPend.length)}
      ${cmd("closes", ICON.log, "الإغلاق المبكر بأمر الإدارة", clPend.length ? "إغلاق ينتظر قرار الإدارة" + (clPend.some(c => c.late) ? " — بعضها متأخر" : "") : "المسجَّل هذا الشهر: " + monthClose.length, clPend.length, clPend.some(c => c.late) ? "warn" : "")}
      ${cmd("eval", ICON.users, "تقييم الموظفين", "الخصم، التأخير، الغياب والنقاط لكل موظف")}
      ${cmd("grid", ICON.sheet, "الحضور اليومي", "جدول أيام الشهر لكل الموظفين")}
      ${alerts.length ? cmd("notes", ICON.pin, "ملاحظات للتفحص", "فرق بين الوقت المختار ووقت التسجيل الفعلي", alerts.length, "warn") : ""}
      ${dayFl.length ? cmd("shop", ICON.pin, "فتح وإغلاق المحل", "أيام فيها ملاحظة على الفتح أو الإغلاق", dayFl.length, "warn") : ""}
      ${cmd("spans", ICON.log, "إغلاق الشركة وسفر العمل", spanCount ? "المسجَّل هذا الشهر: " + spanCount : "تسجيل إغلاق للشركة أو سفر عمل لموظف")}
    </div>
    <div class="section-label" style="margin-top:18px">الإعدادات</div>
    <div class="list">
      <button class="list-btn" id="attGoRules"><div class="list-icon">${ICON.rules}</div><div class="list-text"><strong>قواعد الدوام والخصم</strong><span>أوقات الدوام، ساعات العمل، النطاق، الخصومات</span></div>${ICON.chev}</button>
      <button class="list-btn" id="attGoStaff"><div class="list-icon">${ICON.users}</div><div class="list-text"><strong>الموظفون</strong><span>إضافة موظف أو إيقافه</span></div>${ICON.chev}</button>
      <button class="list-btn" id="attGoLog"><div class="list-icon">${ICON.log}</div><div class="list-text"><strong>سجل التعديلات <span class="list-badge" id="attLogBadge" style="display:none">0</span></strong><span>من عدّل ماذا ومتى من حسابات الإدارة</span></div>${ICON.chev}</button>
      ${ATT_SHEET_URL ? `<a class="list-btn" href="${esc(ATT_SHEET_URL)}" target="_blank" rel="noopener" style="text-decoration:none"><div class="list-icon">${ICON.sheet}</div><div class="list-text"><strong>فتح ملف جوجل شيت</strong><span>كل الأشهر في ملف واحد</span></div>${ICON.chev}</a>` : ""}
    </div>`;
  $("#attMonthSel").onchange = e => loadAdmin(e.target.value);
  body.querySelectorAll("[data-sec]").forEach(b => b.onclick = () => openSection(b.dataset.sec));
  bindAdmin(body);
  $("#attGoRules").onclick = () => { showView("att-rules"); renderRules(); };
  $("#attGoStaff").onclick = () => { showView("att-staff"); renderStaff(); };
  $("#attGoLog").onclick = () => { showView("att-log"); renderLog(); };
  refreshLogBadge(d.log);
  if (SEC) renderSection();
}

// ---------------------------------------------------------------------
// أقسام الإدارة: كل أمر في القائمة يفتح شاشة تفاصيله (وزر الرجوع يعيدك للقائمة)
// ---------------------------------------------------------------------
let ADM_PARTS = null, SEC = null;
const SEC_TITLES = { pending: "بانتظار الموافقة", exits: "أذونات الخروج", closes: "الإغلاق المبكر بأمر الإدارة", eval: "تقييم الموظفين", grid: "الحضور اليومي", notes: "ملاحظات للتفحص", shop: "فتح وإغلاق المحل", spans: "إغلاق الشركة وسفر العمل" };
function openSection(key){ SEC = key; showView("att-sec"); renderSection(); }
function renderSection(){
  const body = $("#attSecBody");
  if (!ADM_PARTS || !SEC) { body.innerHTML = '<div class="att-empty">افتح الحضور والانصراف أولًا</div>'; return; }
  $("#view-att-sec h2").textContent = SEC_TITLES[SEC];
  body.innerHTML = `<div class="att-hint" style="margin:0 0 10px">${esc(attMonthTitle(ADM.month))}</div>${ADM_PARTS[SEC]}`;
  bindAdmin(body);
}
function bindAdmin(body){
  const rules = ADM_PARTS.rules, devReq = ADM_PARTS.devReq;
  const closeCo = $("#attCloseCo", body), admTrip = $("#attAdmTrip", body);
  if (closeCo) closeCo.onclick = () => openRangeSheet("closure");
  if (admTrip) admTrip.onclick = () => openRangeSheet("admin_trip");
  body.querySelectorAll("[data-cancel]").forEach(b => b.onclick = async () => {
    const isTrip = b.dataset.cancel === "trip", txt = rangeText(workdaysBetween(b.dataset.from, b.dataset.to, rules));
    if (typeof showConfirm === "function" && !(await showConfirm(isTrip ? `إلغاء سفر العمل لـ ${b.dataset.emp} ${txt}؟\nتعود الأيام فارغة.` : `إلغاء إغلاق الشركة ${txt}؟\nتعود الأيام أيام عمل عادية.`, { title: "تأكيد", okText: "نعم، إلغاء" }))) return;
    try { await guardedWrite("جارٍ الإلغاء…", rid => call("admin_closure_cancel", { kind: b.dataset.cancel, emp: b.dataset.emp || "", from: b.dataset.from, to: b.dataset.to }, { rid }), { btn: b, okText: "تم الإلغاء" }); loadAdmin(); }
    catch (e) { showErr(e); }
  });
  body.querySelectorAll("[data-person]").forEach(el => {
    const go = () => openPerson(el.dataset.person);
    el.onclick = go; el.onkeydown = e => { if (e.key === "Enter") go(); };
  });
  body.querySelectorAll("[data-dec]").forEach(btn => btn.onclick = () => decide(btn.dataset.id, btn.dataset.dec));
  body.querySelectorAll("[data-exdec]").forEach(btn => btn.onclick = () => decideExit(btn.dataset.exid, btn.dataset.exdec));
  body.querySelectorAll("[data-cldec]").forEach(btn => btn.onclick = () => decideClose(btn.dataset.clid, btn.dataset.cldec));
  body.querySelectorAll("[data-dev]").forEach(btn => btn.onclick = async () => {
    const x = devReq.find(v => v.deviceId === btn.dataset.devid && String(v.empId) === btn.dataset.emp);
    const ok = btn.dataset.dev === "approve";
    if (typeof showConfirm === "function" && !(await showConfirm(`${ok ? "الموافقة على" : "رفض"} تسجيل الهاتف باسم ${x.name}؟${x.current ? "\nالاسم الحالي: " + x.current : ""}`, { title: "تأكيد", okText: "نعم" }))) return;
    try { await guardedWrite("جارٍ حفظ القرار…", rid => call("admin_device_decide", { deviceId: x.deviceId, empId: x.empId, decision: btn.dataset.dev }, { rid }), { btn, okText: ok ? "تمت الموافقة" : "تم الرفض" }); loadAdmin(); }
    catch (e) { showErr(e); }
  });
  body.querySelectorAll("td.c[data-id]").forEach(td => td.onclick = () => openRecordAdmin(td.dataset.id));
  body.querySelectorAll("td.c[data-new]").forEach(td => td.onclick = () => openRecordAdmin(null, td.dataset.emp, td.dataset.new));
}

// سطر الخصم: أخضر = لا خصم، أحمر = عليه خصم (المقدار كما تحسبه قواعد الخصم، بدون أي تصنيف إضافي)
function deductVerdict(deduct){
  deduct = deduct || 0;
  if (deduct <= 0) return { cls: "ok", short: "لا خصم", long: "لا يوجد خصم" };
  const t = "خصم " + fmtDays(deduct) + " يوم";
  return { cls: "bad", short: t, long: t };
}
// لون ورمز خانة اليوم (مشترك بين جدول الأيام، شريط الشهر، وتقويم الموظف)
function cellInfo(r, rules){
  let cls, txt;
  const lost = r.lostMin;
  if (r.inStatus === ATT_STATUS.LEAVE) { cls = "lv"; txt = "ع"; }
  else if (attIsLeaveRequest(r)) { cls = "pend"; txt = "ع؟"; }
  else if (r.inStatus === ATT_STATUS.TRIP) { cls = "tr"; txt = "س"; }
  else if (attIsTripRequest(r)) { cls = "pend"; txt = "س؟"; }
  else if (r.inStatus === ATT_STATUS.CLOSED) { cls = "cl"; txt = "م"; }
  else if (r.inStatus === ATT_STATUS.PENDING || r.outStatus === ATT_STATUS.PENDING || r.pending || r.exitPend || r.exitOpen) { cls = "pend"; txt = lost ? lost : "؟"; }
  else if (r.inStatus === ATT_STATUS.ABSENT || r.inStatus === ATT_STATUS.REJECTED) { cls = "bad"; txt = "غ"; }
  else if (r.inStatus === ATT_STATUS.ABSENT_EXCUSED) { cls = "ex"; txt = "غ"; }
  else if (r.cat === "سماح شهري" || r.cat === "عذر طارئ") { cls = "ex"; txt = lost || "✓"; }
  else if (lost === null) { cls = "ok"; txt = "…"; }
  else if (r.deduct > 0) { cls = "bad"; txt = lost; }
  else if (lost > rules.grace_min) { cls = "t2"; txt = lost; }
  else { cls = "ok"; txt = lost ? lost : "✓"; }
  return { cls, txt };
}
const STRIP_LEGEND = `<div class="att-legend" style="margin:0 0 12px"><span><i style="background:rgba(111,207,142,.5)"></i>منتظم</span><span><i style="background:rgba(255,184,0,.55)"></i>تأخير بدون خصم</span>
  <span><i style="background:rgba(255,107,94,.6)"></i>خصم أو غياب</span><span><i style="background:rgba(120,160,255,.55)"></i>بانتظار الموافقة</span><span><i style="background:var(--steel-200)"></i>عذر، عطلة أو سفر</span></div>`;
// بطاقة تقييم موظف: حكم الخصم بلون واضح + شريط أيام الشهر + أهم الأرقام
function scoreCard(s, d, rules, byKey){
  const [y, m] = d.month.split("-").map(Number), days = new Date(y, m, 0).getDate();
  const v = deductVerdict(s.deduct);
  let strip = "";
  for (let i = 1; i <= days; i++) {
    const ds = d.month + "-" + pad(i), r = byKey[s.emp + "|" + ds];
    strip += !attIsWorkday(ds, rules) ? '<i class="off"></i>' : !r ? "<i></i>" : `<i class="${cellInfo(r, rules).cls}"></i>`;
  }
  const late = (s.t2 || 0) + (s.t3 || 0) + (s.t4 || 0);
  const pct = s.reqMin ? Math.min(100, Math.round((s.workedMin || 0) * 100 / s.reqMin)) : 0;
  return `<div class="att-sum att-score" data-person="${esc(s.emp)}" role="button" tabindex="0">
    <div class="top"><b>${esc(s.emp)}</b><span class="att-pill ${/متميز/.test(s.rating) ? "ok" : /ملاحظات/.test(s.rating) ? "warn" : "mute"}">${esc(s.rating)}</span></div>
    <div class="att-verdict ${v.cls}">${esc(v.long)}</div>
    <div class="att-strip" aria-hidden="true">${strip}</div>
    <div class="nums"><span><b class="${late ? "c-warn" : ""}">${late}</b>أيام تأخير/نقص</span><span><b class="${s.absent ? "c-bad" : ""}">${s.absent}</b>غياب بدون عذر</span><span><b>${s.points}</b>نقاط</span></div>
    <div class="att-bar"><i style="width:${pct}%"></i></div>
    <div class="att-bar-cap"><span>ساعات العمل</span><span>${attFmtDur(s.workedMin || 0)} من ${attFmtDur(s.reqMin || 0)}</span></div>
    ${s.diffAlert ? `<div class="att-alert warn" style="margin:10px 0 0;padding:10px;font-size:12.5px">${esc(s.diffAlert)}</div>` : ""}
    <div class="att-more">عرض السجل الكامل ‹</div></div>`;
}
// تقويم شهر موظف واحد: أسبوع في كل صف (السبت أولًا)، كل خانة ملوّنة حسب حالة اليوم
function monthCalendar(d, rules, name){
  const [y, m] = d.month.split("-").map(Number), days = new Date(y, m, 0).getDate();
  const byDate = {}; d.records.forEach(r => { if (r.emp === name) byDate[r.date] = r; });
  let cells = ["س", "ح", "ن", "ث", "ر", "خ", "ج"].map(x => `<span class="h">${x}</span>`).join("");
  const lead = (new Date(y, m - 1, 1).getDay() + 1) % 7;
  for (let i = 0; i < lead; i++) cells += "<span></span>";
  for (let i = 1; i <= days; i++) {
    const ds = d.month + "-" + pad(i), r = byDate[ds];
    if (!attIsWorkday(ds, rules)) { cells += `<span class="c off"><small>${i}</small>—</span>`; continue; }
    if (!r) { cells += `<span class="c none"><small>${i}</small>&nbsp;</span>`; continue; }
    const c = cellInfo(r, rules);
    cells += `<span class="c ${c.cls}" data-id="${esc(r.id)}" role="button"><small>${i}</small>${c.txt}</span>`;
  }
  return `<div class="att-cal">${cells}</div>${STRIP_LEGEND.replace('margin:0 0 12px', 'margin:12px 0 0')}
    <div class="att-hint">الرقم داخل الخانة = دقائق التأخير أو نقص الساعات · ✓ منتظم · غ غياب · ع عطلة · س سفر عمل · م الشركة مغلقة. اضغط على اليوم للتفاصيل.</div>`;
}

async function reloadAfterChange(){
  if ($("#view-att-person").classList.contains("active")) { ADM = await call("admin_month", { month: ADM.month }); renderPerson(); }
  else loadAdmin();
}
async function decide(id, decision, note){
  const r = ADM.records.find(x => x.id === id);
  const labels = { approve: "الموافقة على", reject: "رفض", excuse: "اعتماد عذر طارئ لـ", absent_excused: "تسجيل غياب بعذر لـ",
                   absent: "تسجيل غياب بدون عذر لـ", stay_points: "منح نقاط البقاء لـ", stay_no: "رفض نقاط البقاء لـ" };
  const what = attIsTripRequest(r) && (decision === "approve" || decision === "reject") ? `${decision === "approve" ? "الموافقة على" : "رفض"} سفر العمل لـ ${r.emp} (كل أيام الطلب)؟` : `${labels[decision]} ${r.emp} — ${shortDate(r.date)}؟`;
  if (typeof showConfirm === "function" && !(await showConfirm(`${what}\nسيُسجَّل القرار باسمك في سجل التعديلات.`, { title: "تأكيد", okText: "نعم" }))) return;
  try { await guardedWrite("جارٍ حفظ القرار…", rid => call("admin_decide", { month: ADM.month, id, decision, note }, { rid }), { okText: "تم حفظ القرار" }); closeSheet(); await reloadAfterChange(); }
  catch (e) { showErr(e); }
}

// قرار الإدارة على إذن خروج (طلبات الأدمن نفسه تمر بنفس الموافقة)
async function decideExit(id, decision){
  const x = (ADM.exitsPending || []).find(e => e.id === id); if (!x) return;
  const ok = decision === "approve";
  const what = `${ok ? "الموافقة على" : "رفض"} خروج ${x.emp} — ${shortDate(x.date)} (${attFmt12(x.out)} – ${attFmt12(x.back)}، ${x.dur} دقيقة)؟\n`
    + (ok ? "تُحسب المدة بعذر وتُنقص الساعات المطلوبة لذلك اليوم." : "تُحسب المدة نقص ساعات عاديًا.");
  if (typeof showConfirm === "function" && !(await showConfirm(`${what}\nسيُسجَّل القرار باسمك في سجل التعديلات.`, { title: "تأكيد", okText: "نعم" }))) return;
  try { await guardedWrite("جارٍ حفظ القرار…", rid => call("admin_exit_decide", { id, decision }, { rid }), { okText: ok ? "تمت الموافقة" : "تم الرفض" }); closeSheet(); await reloadAfterChange(); }
  catch (e) { showErr(e); }
}

// قرار الإدارة على إغلاق مبكر: الموافقة بتأكيد، والرفض بسبب قصير إلزامي يظهر للموظف
async function decideClose(id, decision){
  const c = (ADM.closuresPending || []).find(x => x.id === id); if (!c) return;
  const what = `${c.emp} — ${shortDate(c.date)}، أغلق الساعة ${attFmt12(c.time)}`;
  const send = async (reason, proxy, via) => {
    const ok = decision === "approve";
    try { await guardedWrite("جارٍ حفظ القرار…", rid => call("admin_close_decide", { id, decision, reason, proxy, via }, { rid }), { okText: ok ? "تمت الموافقة" : "تم الرفض" }); closeSheet(); await reloadAfterChange(); }
    catch (e) { showErr(e); }
  };
  if (decision === "approve" && ADM.proxyApprover) {
    // اعتماد إسلام نيابةً عن الإدارة: يلزم تحديد من وافق ووسيلة الموافقة (ويرفضه الخادم بدونهما)
    openSheet(`<h2>اعتماد نيابةً عن الإدارة</h2><p>${esc(what)}</p>
      <div class="att-hint" style="margin-bottom:10px">أنت تعتمد هذا الإغلاق بنفسك، لذلك سجّل من وافق من الإدارة وكيف وافق. يظهر ذلك في السجل وعرض الإدارة.</div>
      <div class="att-field"><label for="attClProxy">وافق من الإدارة (إلزامي)</label><select id="attClProxy"><option value="">— اختر —</option>${CL_PROXY_NAMES.map(n => `<option>${esc(n)}</option>`).join("")}</select></div>
      <div class="att-field"><label for="attClVia">الوسيلة (إلزامي)</label><select id="attClVia"><option value="">— اختر —</option>${CL_VIA.map(n => `<option>${esc(n)}</option>`).join("")}</select></div>
      <div class="msg" id="attClAprMsg"></div>
      <div class="att-btns"><button class="att-btn ok" id="attClAprOk">اعتماد</button><button class="att-btn" id="attClAprNo">رجوع</button></div>`);
    ["attClProxy", "attClVia"].forEach(i => $("#" + i).addEventListener("change", () => { const m = $("#attClAprMsg"); m.textContent = ""; m.className = "msg"; }));
    $("#attClAprNo").onclick = closeSheet;
    $("#attClAprOk").onclick = () => {
      const proxy = $("#attClProxy").value, via = $("#attClVia").value, m = $("#attClAprMsg");
      if (!proxy) { m.textContent = "اختر من وافق من الإدارة"; m.className = "msg err"; return; }
      if (!via) { m.textContent = "اختر وسيلة الموافقة"; m.className = "msg err"; return; }
      send("", proxy, via);
    };
    return;
  }
  if (decision === "approve") {
    if (typeof showConfirm === "function" && !(await showConfirm(`الموافقة على إغلاق ${what}؟\nيصير المطلوب في ذلك اليوم حتى وقت الإغلاق لكل من بقي حتى الإغلاق، ويُحسب نقصهم بعذر، ويُعاد حساب اليوم والشهر.\nسيُسجَّل القرار باسمك في سجل التعديلات.`, { title: "تأكيد", okText: "نعم" }))) return;
    return send("");
  }
  openSheet(`<h2>رفض الإغلاق المبكر</h2><p>${esc(what)}</p>
    <div class="att-field"><label for="attClReason">سبب الرفض (يظهر للموظف)</label><input type="text" id="attClReason" maxlength="200" placeholder="مثال: لم يصدر أمر بالإغلاق"></div>
    <div class="att-hint">عند الرفض يُحسب نقص الساعات بلا عذر حسب اللائحة.</div>
    <div class="msg" id="attClRejMsg"></div>
    <div class="att-btns"><button class="att-btn bad" id="attClRejOk">تأكيد الرفض</button><button class="att-btn" id="attClRejNo">رجوع</button></div>`);
  $("#attClReason").addEventListener("input", () => { const m = $("#attClRejMsg"); m.textContent = ""; m.className = "msg"; });
  $("#attClRejNo").onclick = closeSheet;
  $("#attClRejOk").onclick = () => {
    const reason = $("#attClReason").value.trim();
    if (!reason) { const m = $("#attClRejMsg"); m.textContent = "اكتب سببًا قصيرًا للرفض"; m.className = "msg err"; return; }
    send(reason);
  };
}

// جدول الأيام الملوّن: صف لكل موظف، عمود لكل يوم
function heatGrid(d, rules){
  const [y, m] = d.month.split("-").map(Number);
  const days = new Date(y, m, 0).getDate();
  const today = d.now.date;
  const emps = d.employees.filter(e => e.counted !== false && (e.active || d.records.some(r => r.emp === e.name))).map(e => e.name);
  const byKey = {}; d.records.forEach(r => { byKey[r.emp + "|" + r.date] = r; });
  let head = '<tr><th class="name">اليوم</th>';
  for (let i = 1; i <= days; i++) head += `<th>${i}</th>`;
  head += "</tr>";
  const rows = emps.map(name => {
    let tr = `<tr><td class="name" data-person="${esc(name)}" style="cursor:pointer;text-decoration:underline dotted">${esc(firstName(name))}</td>`;
    for (let i = 1; i <= days; i++) {
      const ds = d.month + "-" + pad(i), r = byKey[name + "|" + ds];
      if (!attIsWorkday(ds, rules)) { tr += `<td class="c off" title="عطلة أسبوعية">—</td>`; continue; }
      if (!r) { tr += ds <= today ? `<td class="c none" data-new="${ds}" data-emp="${esc(name)}" style="cursor:pointer" title="لا يوجد سجل"></td>` : '<td class="c none"></td>'; continue; }
      let { cls, txt } = cellInfo(r, rules);
      if (r.opener) cls += " op";
      tr += `<td class="c ${cls}${r.bigDiff ? " diff" : ""}" data-id="${esc(r.id)}" title="${esc((r.cat || "") + (r.bigDiff ? " — الوقت المختار يختلف عن وقت التسجيل الفعلي" : ""))}">${txt}</td>`;
    }
    return tr + "</tr>";
  }).join("");
  return `<div class="att-heat-wrap"><table class="att-heat">${head}${rows}</table></div>
    <div class="att-legend"><span><i style="background:rgba(111,207,142,.5)"></i>منتظم (الرقم = دقائق تأخير من فتح المحل، أو نقص ساعات غيره)</span><span><i style="background:transparent;border-top:3px solid #fff"></i>خط أعلى الخانة = فتح المحل</span><span>… = لم يسجّل انصرافه بعد</span><span><i style="background:rgba(255,184,0,.55)"></i>تأخير بدون خصم</span>
      <span><i style="background:rgba(255,107,94,.6)"></i>خصم أو غياب (غ)</span><span><i style="background:rgba(120,160,255,.55)"></i>بانتظار الموافقة</span><span><i style="background:var(--steel-200)"></i>سماح، عذر، أو غياب بعذر</span><span><i style="background:rgba(77,208,225,.45)"></i>ع = عطلة</span><span><i style="background:rgba(186,140,255,.5)"></i>س = سفر عمل</span><span><i style="background:rgba(255,255,255,.12)"></i>م = الشركة مغلقة</span><span>— = عطلة أسبوعية</span><span><i style="background:transparent;box-shadow:inset 0 0 0 2px #FF8A80"></i>وقت مختار يختلف عن وقت التسجيل الفعلي</span></div>`;
}

// =====================================================================
// سجل موظف واحد — كل التفاصيل للإدارة
// =====================================================================
let PERSON = null;
function openPerson(name){
  PERSON = name;
  showView("att-person");
  renderPerson();
}
function renderPerson(){
  const body = $("#attPersonBody"), d = ADM, name = PERSON;
  if (!d || !name) { body.innerHTML = '<div class="att-empty">افتح الحضور والانصراف أولًا</div>'; return; }
  const rules = attMergeRules(d.rules);
  const s = d.summary[name] || { present: 0, onTime: 0, t2: 0, t3: 0, t4: 0, allowance: 0, excuse: 0, absent: 0, absentExcused: 0, pending: 0, deduct: 0, points: 0, lateMin: 0, diffs: [], diffCount: 0, diffAlert: "", rating: "لا توجد سجلات" };
  const recs = d.records.filter(r => r.emp === name).sort((a, b) => a.date < b.date ? 1 : -1);
  const hrs = attHoursFor(name, rules);
  const openLate = recs.filter(r => r.opener && (r.lateMin || 0) > rules.grace_min).length;
  const stays = recs.filter(r => r.stay || (r.outTime && attToMin(r.outTime) - attToMin(rules.work_end) >= 10));
  const earlyClose = recs.filter(r => r.closer && r.outTime && attToMin(r.outTime) < attToMin(rules.work_end)).length;
  const outside = recs.filter(r => (r.inDist !== "" && r.inDist !== undefined && Number(r.inDist) > rules.radius_m) || (r.outDist !== "" && r.outDist !== undefined && Number(r.outDist) > rules.radius_m)).length;
  const deductRows = recs.filter(r => r.deduct > 0);
  const row = r => {
    const isAbs = attIsAbsent(r) && !r.inTime;
    const bits = [];
    if (!isAbs) {
      bits.push(timePair("حضور", r.inTime, r.inReal));
      bits.push(r.outTime ? timePair("انصراف", r.outTime, r.outReal) : "لم يسجّل انصرافه");
      if (r.inDist !== "" && r.inDist !== undefined) bits.push("المسافة " + r.inDist + " م");
      dayBits(r).forEach(x => bits.push(x));
    }
    if (r.deduct) bits.push("خصم " + fmtDays(r.deduct) + " يوم");
    if (r.points) bits.push("+" + r.points + " نقطة");
    return `<div class="att-row${r.bigDiff ? " att-row-diff" : ""}" data-id="${esc(r.id)}" style="cursor:pointer"><div class="l"><b>${esc(shortDate(r.date))}</b>
      <small>${esc(bits.join(" · "))}</small>
      ${exitLines(r.exits)}${closureLine(r, rules)}
      ${r.flags && r.flags.length ? `<small style="color:#FFC94D">${esc(r.flags.join("، "))}</small>` : ""}
      ${r.pending ? `<small style="color:#9DB8FF">${esc(prettyReq(r.pending))}</small>` : ""}
      ${r.stay ? `<small style="color:#A6E8BC">${esc(r.stay)}</small>` : ""}
      ${r.note ? `<small>ملاحظة: ${esc(r.note)}</small>` : ""}</div>
      <div class="r">${catPill(r)}</div></div>`;
  };
  body.innerHTML = `
    <div class="att-row" style="border:none;padding:0 0 12px"><div class="l"><b style="font-size:16px">${esc(name)}</b><small>${esc(attMonthTitle(d.month))}</small></div>
      <div class="r"><span class="att-pill ${/متميز/.test(s.rating) ? "ok" : /ملاحظات/.test(s.rating) ? "warn" : "mute"}">${esc(s.rating)}</span></div></div>
    ${s.diffAlert ? `<div class="att-alert warn"><b>ملاحظة للإدارة</b>${esc(s.diffAlert)}
      ${s.diffs.map(x => `<br>• ${esc(shortDate(x.date))}: ${esc(x.inDiff >= x.outDiff ? timePair("حضور", x.inTime, x.inReal) : timePair("انصراف", x.outTime, x.outReal))}`).join("")}</div>` : ""}
    <div class="att-verdict ${deductVerdict(s.deduct).cls}" style="margin-bottom:14px">${esc(deductVerdict(s.deduct).long)}</div>
    <div class="att-box"><h3>أيام الشهر</h3>${monthCalendar(d, rules, name)}</div>
    <div class="att-stats">
      <div class="att-stat"><span class="k">أيام الحضور</span><span class="v">${s.present}</span></div>
      <div class="att-stat"><span class="k">مجموع الخصم</span><span class="v">${fmtDays(s.deduct)} <small>يوم</small></span></div>
      <div class="att-stat"><span class="k">النقاط</span><span class="v">${s.points}</span></div>
      <div class="att-stat"><span class="k">ساعات العمل</span><span class="v">${attFmtDur(s.workedMin || 0)} <small>من ${attFmtDur(s.reqMin || 0)}</small></span></div>
    </div>
    <div class="att-box"><h3>تفصيل الشهر</h3>
      <div class="att-kv">
        <span>ساعات العمل اليومية المطلوبة</span><b>${hrs}</b>
        <span>أيام فتح المحل</span><b>${s.openDays || 0}${openLate ? ` <small style="color:var(--warn)">(تأخر ${openLate})</small>` : ""}</b>
        <span>أيام إغلاق المحل</span><b>${s.closeDays || 0}${earlyClose ? ` <small style="color:var(--warn)">(قبل الموعد ${earlyClose})</small>` : ""}</b>
        <span>أيام نقص الساعات</span><b>${s.shortDays || 0}</b>
        <span>منتظم (حتى ${rules.grace_min} د)</span><b>${s.onTime}</b>
        <span>تأخير/نقص ${rules.grace_min + 1}–${rules.t2_max} د</span><b>${s.t2} <small>(المسموح ${rules.t2_free})</small></b>
        <span>تأخير/نقص ${rules.t2_max + 1}–${rules.t3_max} د</span><b>${s.t3}</b>
        <span>تأخير/نقص أكثر من ساعة</span><b>${s.t4}</b>
        <span>سماح شهري مستخدم</span><b>${s.allowance} <small>من ${rules.allowance_per_month}</small></b>
        <span>عذر طارئ</span><b>${s.excuse}</b>
        <span>غياب بدون عذر</span><b>${s.absent}</b>
        <span>غياب بعذر</span><b>${s.absentExcused}</b>
        <span>أيام العطل${s.leaveDates && s.leaveDates.length ? ` <small>(${esc(s.leaveDates.map(x => Number(x.slice(8)) + "/" + Number(x.slice(5, 7))).join("، "))})</small>` : ""}</span><b>${s.leave || 0}${s.leavePending ? ` <small>(+${s.leavePending} بانتظار الموافقة)</small>` : ""}</b>
        <span>أيام سفر العمل${s.tripDates && s.tripDates.length ? ` <small>(${esc(s.tripDates.map(dm).join("، "))})</small>` : ""}</span><b>${s.trip || 0}${s.tripPending ? ` <small>(+${s.tripPending} بانتظار الموافقة)</small>` : ""}</b>
        <span>أيام إغلاق الشركة</span><b>${s.closed || 0}</b>
        <span>خروج مؤقت بعذر (موافق)</span><b>${attFmtDur(s.exitOkMin || 0)} <small>ساعة</small></b>
        <span>خروج مؤقت مرفوض (نقص ساعات)</span><b>${attFmtDur(s.exitBadMin || 0)} <small>ساعة</small></b>
        <span>خروج بانتظار الموافقة / مفتوح</span><b>${s.exitPending || 0} / ${s.exitOpen || 0}</b>
        <span>بقاء بعد الإغلاق (10 د أو أكثر)</span><b>${stays.length}</b>
        <span>تسجيل خارج النطاق</span><b>${outside}</b>
        <span>فرق بين الوقت المختار والفعلي</span><b>${s.diffCount}</b>
        <span>مجموع دقائق التأخير (عند فتح المحل)</span><b>${s.lateMin}</b>
        <span>بانتظار الموافقة</span><b>${s.pending}</b>
      </div></div>
    ${deductRows.length ? `<div class="att-box"><h3>سبب الخصومات</h3>${deductRows.map(r => `<div class="att-row"><div class="l"><b>${esc(shortDate(r.date))}</b><small>${esc(r.cat)}${r.flags && r.flags.length ? " · " + esc(r.flags.join("، ")) : ""}</small></div><div class="r"><span class="att-pill bad">${fmtDays(r.deduct)} يوم</span></div></div>`).join("")}</div>` : ""}
    <div class="att-box"><h3>السجل الكامل <span class="sub">اضغط على أي يوم للتعديل</span></h3>${recs.map(row).join("") || '<div class="att-empty">لا توجد سجلات</div>'}</div>`;
  body.querySelectorAll(".att-row[data-id], .att-cal [data-id]").forEach(el => el.onclick = () => openRecordAdmin(el.dataset.id));
}

// تفاصيل سجل واحد للإدارة (من الضغط على خانة اليوم)
function openRecordAdmin(id, empName, dateStr){
  const r = id ? ADM.records.find(x => x.id === id) : null;
  if (!r) {
    openSheet(`<h2>${esc(empName)}</h2><p>${esc(shortDate(dateStr))} — لا يوجد سجل لهذا اليوم. سيُسجَّل الغياب تلقائيًا بعد نهاية الدوام، ويمكنك تحديد إن كان بعذر من قائمة الموافقات.</p>
      <div class="att-btns"><button class="att-btn" id="attRecClose">إغلاق</button></div>`);
    $("#attRecClose").onclick = closeSheet; return;
  }
  const special = [ATT_STATUS.LEAVE, ATT_STATUS.TRIP, ATT_STATUS.CLOSED].indexOf(r.inStatus) !== -1 || !!attRequestKind(r);
  if (special) {
    openSheet(`<h2>${esc(r.emp)}</h2><p>${esc(shortDate(r.date))} — ${catPill(r)}</p>
      <div class="att-box" style="margin-bottom:12px;font-size:13px;line-height:1.9">الحالة: ${esc(r.inStatus)}${r.pending ? `<br><span style="color:#9DB8FF">${esc(prettyReq(r.pending))}</span>` : ""}${r.note ? `<br>${esc(prettyReq(r.note))}` : ""}</div>
      <div class="att-hint">${r.inStatus === ATT_STATUS.CLOSED || r.inStatus === ATT_STATUS.TRIP ? "للإلغاء استخدم زر «إلغاء» في خانة «إغلاق الشركة وسفر العمل» بصفحة الحضور." : attRequestKind(r) ? "الطلب في قائمة «بانتظار الموافقة»." : ""}</div>
      <div class="att-btns"><button class="att-btn" id="attRecClose">إغلاق</button></div>`);
    $("#attRecClose").onclick = closeSheet; return;
  }
  const isAbs = r.inStatus === ATT_STATUS.ABSENT || r.inStatus === ATT_STATUS.ABSENT_EXCUSED;
  openSheet(`<h2>${esc(r.emp)}</h2><p>${esc(shortDate(r.date))} — ${catPill(r)}</p>
    <div class="att-box" style="margin-bottom:12px;font-size:13px;line-height:1.9">
      ${isAbs ? `الحالة: ${esc(r.inStatus)}` : `<b>${esc(timePair("حضور", r.inTime, r.inReal))}</b> · ${esc(r.inStatus)}${r.inDist !== "" && r.inDist !== undefined ? ` · ${esc(r.inDist)} م` : ""}<br>
      ${r.outTime ? `<b>${esc(timePair("انصراف", r.outTime, r.outReal))}</b> · ${esc(r.outStatus)}${r.outDist !== "" && r.outDist !== undefined ? ` · ${esc(r.outDist)} م` : ""}` : "انصراف: —"}<br>
      ${esc(dayBits(r).join(" · ") || "—")} · الخصم: ${fmtDays(r.deduct)} يوم`}
      ${(r.exits || []).map(x => `<br>🚪 ${esc(exitSpan(x))} ${exitPill(x)}${x.note ? " · " + esc(x.note) : ""}`).join("")}
      ${r.flags && r.flags.length ? `<br><span style="color:#FFC94D">${esc(r.flags.join("، "))}</span>` : ""}
      ${r.pending ? `<br><span style="color:#9DB8FF">${esc(prettyReq(r.pending))}</span>` : ""}
      ${r.note ? `<br>ملاحظة: ${esc(r.note)}` : ""}</div>
    ${!isAbs ? `<label class="att-check"><input type="checkbox" id="attRecOpener" ${r.opener ? "checked" : ""}><span>فتح المحل هذا اليوم <small>يُحسب تأخيره من بداية الدوام</small></span></label>
    <label class="att-check"><input type="checkbox" id="attRecCloser" ${r.closer ? "checked" : ""}><span>أغلق المحل هذا اليوم</span></label>
    <label class="att-check"><input type="checkbox" id="attRecExcuse" ${r.excuse ? "checked" : ""}><span>ظرف طارئ معتمد (بدون خصم)</span></label>
    <label class="att-check"><input type="checkbox" id="attRecAllow" ${r.allowance ? "checked" : ""}><span>سماح شهري</span></label>` : ""}
    <div class="att-grid2"><div class="att-field"><label for="attRecPts">النقاط</label><input type="number" id="attRecPts" min="0" step="1" value="${Number(r.points) || 0}"></div>
      ${isAbs ? `<div class="att-field"><label for="attRecAbs">الغياب</label><select id="attRecAbs"><option value="absent" ${r.inStatus === ATT_STATUS.ABSENT ? "selected" : ""}>بدون عذر</option><option value="absent_excused" ${r.inStatus === ATT_STATUS.ABSENT_EXCUSED ? "selected" : ""}>بعذر</option></select></div>` : "<div></div>"}</div>
    <div class="att-field"><label for="attRecNote">ملاحظة الإدارة</label><input type="text" id="attRecNote" maxlength="300" value="${esc(r.note || "")}"></div>
    <div class="msg" id="attRecMsg"></div>
    <div class="att-btns"><button class="att-btn main" id="attRecSave">حفظ</button><button class="att-btn" id="attRecClose">إغلاق</button></div>`);
  $("#attRecClose").onclick = closeSheet;
  $("#attRecSave").onclick = async () => {
    const fields = { points: Number($("#attRecPts").value) || 0, note: $("#attRecNote").value };
    if (!isAbs) { fields.opener = $("#attRecOpener").checked; fields.closer = $("#attRecCloser").checked; fields.excuse = $("#attRecExcuse").checked; fields.allowance = $("#attRecAllow").checked; }
    try {
      const absDec = $("#attRecAbs") ? $("#attRecAbs").value : "";
      await guardedWrite("جارٍ حفظ التعديل…", async rid => {
        await call("admin_update", { month: ADM.month, id: r.id, fields }, { rid: rid + "a" });
        if (isAbs && absDec !== (r.inStatus === ATT_STATUS.ABSENT ? "absent" : "absent_excused"))
          await call("admin_decide", { month: ADM.month, id: r.id, decision: absDec }, { rid: rid + "b" });
      }, { okText: "تم الحفظ" });
      closeSheet(); await reloadAfterChange();
    } catch (e) { $("#attRecMsg").textContent = e.message; $("#attRecMsg").className = "msg err"; }
  };
}

// ---------------- القواعد ----------------
function renderRules(){
  const body = $("#attRulesBody");
  if (!ADM) { body.innerHTML = '<div class="att-empty">افتح الحضور والانصراف أولًا</div>'; return; }
  const r = attMergeRules(ADM.rules), emps = ADM.employees.filter(e => e.active && e.counted !== false).map(e => e.name);
  const num = (k, step) => `<div class="att-field"><label for="r_${k}">${esc(ATT_RULE_LABELS[k])}</label><input type="number" id="r_${k}" step="${step || 1}" value="${esc(r[k])}"></div>`;
  const time = k => `<div class="att-field"><label for="r_${k}">${esc(ATT_RULE_LABELS[k])}</label><input type="time" id="r_${k}" value="${esc(r[k])}"></div>`;
  const wd = String(r.workdays).split(",");
  const dayOrder = [6, 0, 1, 2, 3, 4, 5];
  body.innerHTML = `
    <div class="att-box"><div class="att-sec">الدوام</div>
      <div class="att-grid2">${time("work_start")}${time("work_end")}</div>${time("prompt_from")}
      <div class="att-field"><label>أيام العمل</label><div class="att-days">${dayOrder.map(i => `<label><input type="checkbox" data-wd="${i}" ${wd.indexOf(String(i)) !== -1 ? "checked" : ""}>${ATT_DAY_NAMES[i]}</label>`).join("")}</div></div>
    </div>
    <div class="att-box"><div class="att-sec">التأخير والخصم (بالأيام)</div>
      ${num("grace_min")}
      <div class="att-grid2">${num("t2_max")}${num("t2_free")}</div>${num("t2_deduct", 0.5)}
      <div class="att-grid2">${num("t3_max")}${num("t3_deduct", 0.5)}</div>
      <div class="att-grid2">${num("t4_deduct", 0.5)}${num("opener_extra", 0.5)}</div>
      ${num("absence_deduct", 0.5)}
    </div>
    <div class="att-box"><div class="att-sec">السماح الشهري والنقاط</div>
      <div class="att-grid2">${num("allowance_max")}${num("allowance_per_month")}</div>${num("points_per_stay")}
    </div>
    <div class="att-box"><div class="att-sec">تنبيه فرق الوقت</div>
      <div class="att-grid2">${num("diff_min")}${num("diff_count")}</div>
      <div class="att-hint">إذا اختار الموظف وقتًا يختلف عن وقت التسجيل الفعلي بهذا الفرق أو أكثر، وتكرر ذلك بالعدد المحدد في الشهر، تظهر ملاحظة للإدارة لتفحصها.</div>
    </div>
    <div class="att-box"><div class="att-sec">ساعات العمل</div>
      ${num("shift_hours", 0.5)}
      <div class="att-field"><label for="r_hours_tiers">${esc(ATT_RULE_LABELS.hours_tiers)}</label><select id="r_hours_tiers">
        <option value="1" ${Number(r.hours_tiers) === 1 ? "selected" : ""}>نعم — يُخصم بنفس فئات التأخير</option>
        <option value="0" ${Number(r.hours_tiers) === 0 ? "selected" : ""}>لا — ملاحظة فقط</option></select></div>
      <div class="att-hint">من فتح المحل يُحسب تأخيره من بداية الدوام. غيره لا يُحسب عليه تأخير، بل نقص ساعات عمله عن المطلوب. ساعات كل موظف تتغيّر من صفحة "الموظفون".</div>
    </div>
    <div class="att-box"><div class="att-sec">موقع المحل</div>
      ${num("radius_m", 10)}<div class="att-grid2">${num("shop_lat", "any")}${num("shop_lng", "any")}</div>
      <div class="att-hint">الإحداثيات الحالية: شركة جادو، شارع جامع السيدة عائشة، بنغازي.</div>
    </div>
    <div class="att-field"><label for="r_note">سبب التعديل (يظهر في السجل)</label><input type="text" id="r_note" maxlength="200" placeholder="مثال: حسب اللائحة الجديدة"></div>
    <div class="msg" id="attRulesMsg"></div>
    <button class="primary-btn" id="attRulesSave">حفظ التعديلات</button>
    <div class="att-hint" style="text-align:center">كل تعديل يُسجَّل باسم من قام به، ويصل إشعار بالبريد لباقي حسابات الإدارة.</div>`;
  $("#attRulesSave").onclick = async () => {
    const next = {};
    Object.keys(ATT_DEFAULT_RULES).forEach(k => { const el = $("#r_" + k); if (el) next[k] = el.value.trim(); });
    next.workdays = [...body.querySelectorAll("[data-wd]")].filter(c => c.checked).map(c => c.dataset.wd).join(",");
    const msg = $("#attRulesMsg");
    if (!next.workdays) { msg.textContent = "اختر يوم عمل واحد على الأقل"; msg.className = "msg err"; return; }
    const changed = Object.keys(next).filter(k => String(next[k]) !== String(r[k]));
    if (!changed.length) { msg.textContent = "لا توجد تغييرات"; msg.className = "msg"; return; }
    const list = changed.map(k => "• " + ATT_RULE_LABELS[k] + ": " + r[k] + " ← " + next[k]).join("\n");
    if (typeof showConfirm === "function" && !(await showConfirm("سيتم تطبيق التعديلات التالية:\n" + list, { title: "تأكيد تعديل القواعد", okText: "حفظ" }))) return;
    try {
      const ruleNote = $("#r_note").value;
      const res = await guardedWrite("جارٍ حفظ القواعد…", rid => call("admin_rules_save", { rules: next, note: ruleNote }, { rid }), { okText: "تم الحفظ" });
      CONFIG = null;
      await loadAdmin();
      showView("att-rules"); renderRules();
      $("#attRulesMsg").textContent = `تم حفظ ${res.changed} تعديل وتسجيله في سجل التعديلات`; $("#attRulesMsg").className = "msg ok";
    } catch (e) { msg.textContent = e.message; msg.className = "msg err"; }
  };
}

// ---------------- سجل التعديلات ----------------
async function refreshLogBadge(given){
  try {
    const log = given || await call("admin_log", {});
    const seen = localStorage.getItem(LS_LOG_SEEN) || "";
    const me = ((typeof auth !== "undefined" && auth && auth.currentUser && auth.currentUser.email) || "").toLowerCase();
    const n = log.filter(x => x.at > seen && String(x.by).toLowerCase() !== me).length;
    const b = $("#attLogBadge"); if (b) { b.textContent = n; b.style.display = n ? "" : "none"; }
  } catch (e) {}
}
async function renderLog(){
  const body = $("#attLogBody");
  body.innerHTML = '<div class="att-empty"><span class="spinner"></span> جارِ التحميل…</div>';
  try {
    const log = await call("admin_log", {});
    const seen = localStorage.getItem(LS_LOG_SEEN) || "";
    const me = ((typeof auth !== "undefined" && auth && auth.currentUser && auth.currentUser.email) || "").toLowerCase();
    body.innerHTML = `<div class="att-box">${log.length ? log.map(x => `<div class="att-log-item">
        <div class="h"><b>${esc(x.by)}</b><span>${esc(x.at)}</span></div>
        <div class="t">${esc(x.type)}${x.at > seen && String(x.by).toLowerCase() !== me ? ' <span class="att-pill info">جديد</span>' : ""}</div>
        <div class="d">${esc(x.old)}${x.val ? " ← " + esc(x.val) : ""}${x.note ? "<br>السبب: " + esc(x.note) : ""}</div></div>`).join("") : '<div class="att-empty">لا توجد تعديلات بعد</div>'}</div>`;
    if (log.length) try { localStorage.setItem(LS_LOG_SEEN, log[0].at); } catch (e) {}
  } catch (e) { body.innerHTML = `<div class="att-empty">${esc(e.message)}</div>`; }
}

// ---------------- الموظفون ----------------
function renderStaff(){
  const body = $("#attStaffBody");
  if (!ADM) { body.innerHTML = '<div class="att-empty">افتح الحضور والانصراف أولًا</div>'; return; }
  const def = attMergeRules(ADM.rules).shift_hours;
  const row = e => `<div class="att-emp-row" data-id="${esc(e.id || "")}"><input type="text" class="nm" value="${esc(e.name || "")}" placeholder="اسم الموظف" aria-label="اسم الموظف">
    <input type="number" class="hr" min="1" max="16" step="0.5" value="${esc(e.hours || "")}" placeholder="${def}" aria-label="ساعات العمل اليومية">
    <label><input type="checkbox" class="ac" ${e.active !== false ? "checked" : ""}>نشط</label>
    <select class="rl" aria-label="الدور" ${ADM.canEditRoles ? "" : "disabled"}>${["أدمن", "إدارة", "موظف"].map(r => `<option value="${r}" ${(e.role || "موظف") === r ? "selected" : ""}>${r}</option>`).join("")}</select>
    ${(e.role || "") === "إدارة" ? `<div class="att-hint" style="margin:4px 0 0">لا يدخل في الحضور والغياب والخصومات ولا في أي تقرير</div>` : ""}
    ${e.id ? `<div class="att-emp-dev">${e.device ? `📱 هاتف مسجّل <button type="button" class="att-link" data-reset="${esc(e.id)}" data-name="${esc(e.name)}">إلغاء ربط الهاتف</button>` : "لم يسجّل هاتفه بعد"}</div>` : ""}</div>`;
  body.innerHTML = `<div class="att-box"><div class="att-hint" style="margin:0 0 12px">الأسماء تظهر للموظفين في قائمة "من أنت؟". الخانة الثانية = ساعات العمل اليومية (فارغة = ${def} ساعات). الموظف الموقوف لا يظهر ولا يقدر يسجّل.</div>
      <div id="attEmpRows">${ADM.employees.map(row).join("")}</div>
      <button class="att-btn" id="attEmpAdd" style="width:100%">+ إضافة موظف</button></div>
    <div class="msg" id="attStaffMsg"></div><button class="primary-btn" id="attStaffSave">حفظ</button>`;
  $("#attEmpAdd").onclick = () => $("#attEmpRows").insertAdjacentHTML("beforeend", row({}));
  body.querySelectorAll("[data-reset]").forEach(b => b.onclick = async () => {
    if (typeof showConfirm === "function" && !(await showConfirm(`إلغاء ربط هاتف ${b.dataset.name}؟\nبعدها يستطيع التسجيل من هاتف جديد باختيار اسمه.`, { title: "تأكيد", okText: "نعم، إلغاء الربط" }))) return;
    try { await guardedWrite("جارٍ إلغاء الربط…", rid => call("admin_device_reset", { empId: b.dataset.reset }, { rid }), { btn: b, okText: "تم إلغاء الربط" }); await loadAdmin(); showView("att-staff"); renderStaff();
      $("#attStaffMsg").textContent = "تم إلغاء ربط الهاتف"; $("#attStaffMsg").className = "msg ok"; }
    catch (e) { showErr(e); }
  });
  $("#attStaffSave").onclick = async () => {
    const list = [...body.querySelectorAll(".att-emp-row")].map(el => ({ id: el.dataset.id, name: el.querySelector(".nm").value.trim(),
      hours: el.querySelector(".hr").value.trim(), active: el.querySelector(".ac").checked, role: el.querySelector(".rl").value })).filter(x => x.name);
    const msg = $("#attStaffMsg");
    try { await guardedWrite("جارٍ حفظ الموظفين…", rid => call("admin_employees_save", { employees: list }, { rid }), { okText: "تم الحفظ" }); CONFIG = null; await loadAdmin(); showView("att-staff"); renderStaff();
      $("#attStaffMsg").textContent = "تم الحفظ"; $("#attStaffMsg").className = "msg ok"; }
    catch (e) { msg.textContent = e.message; msg.className = "msg err"; }
  };
}

// =====================================================================
// الخادم التجريبي — يحاكي كود جوجل شيت داخل المتصفح (للمعاينة فقط)
// =====================================================================
const Mock = (function(){
  const mockCode = id => String([...String(id)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 10000, 7)).padStart(4, "0");
  if (!DEMO) return {};
  const S = ATT_STATUS;
  const db = {
    employees: [{ id: 1, name: "إسلام الجهاني", hours: "", active: true }, { id: 2, name: "حكيم سحيم", hours: "", active: true }, { id: 3, name: "أنس الترهوني", hours: "", active: true }],
    rules: attMergeRules({}),
    records: [], log: [], exits: [],
    // هواتف وهمية: إسلام وأنس مسجّلان، وهاتف أنس الآخر يطلب التسجيل باسم حكيم
    devices: [{ deviceId: "demo-islam", empId: 1, name: "إسلام الجهاني", status: "معتمد", reason: "تسجيل أول مرة", at: "" },
              { deviceId: "demo-anas", empId: 3, name: "أنس الترهوني", status: "معتمد", reason: "تسجيل أول مرة", at: "" },
              { deviceId: "demo-anas", empId: 2, name: "حكيم سحيم", status: "بانتظار الموافقة", reason: "تغيير من أنس الترهوني", at: todayStr() + " 10:41", ts: Date.now() },
              { deviceId: "demo-new", empId: 2, name: "حكيم سحيم", status: "بانتظار الموافقة", reason: "تسجيل أول مرة", at: todayStr() + " 11:05", ts: Date.now() }]
  };
  let seq = 1;
  const nid = () => "d" + (seq++);
  const now = () => ({ date: todayStr(), time: nowHM(), day: attDayName(todayStr()) });
  // بيانات وهمية للأيام الماضية من الشهر الحالي
  (function seed(){
    const t = todayStr(), mk = t.slice(0, 7);
    // كل يوم: واحد يفتح المحل (10:00)، وواحد في الوسط (11:00)، وواحد يغلق (12:00 – 8:00 م)، بالتناوب
    const emps = ["إسلام الجهاني", "حكيم سحيم", "أنس الترهوني"];
    const openLate = [0, 20, 5, 40, 0, 10, 0, 25, 3, 0];   // دقائق تأخر من فتح المحل
    const midShort = [0, 10, 35, 0, 20, 0, 70, 0, 5, 18];  // دقائق نقص من كان في الوسط
    let idx = 0;
    for (let day = 1; day < Number(t.slice(8)); day++) {
      const ds = mk + "-" + pad(day);
      if (!attIsWorkday(ds, db.rules)) continue;
      const opener = emps[idx % 3], closer = emps[(idx + 1) % 3], mid = emps[(idx + 2) % 3];
      emps.forEach(emp => {
        const rec = { id: nid(), date: ds, day: attDayName(ds), emp, points: 0, note: "", inStatus: S.OK, outStatus: S.OK };
        let inM, outM;
        if (emp === opener) { inM = 600 + openLate[idx % 10]; outM = inM + 480; rec.opener = idx % 7 !== 2; }
        else if (emp === mid) { inM = 660; outM = 660 + 480 - midShort[idx % 10]; }
        else { inM = 720; outM = 1200 + (idx % 4 === 1 ? 15 : idx % 5 === 3 ? -20 : 0); rec.closer = true; if (outM > 1200) { rec.points = 1; rec.note = "خدمة زبون بعد الإغلاق"; } }
        rec.inTime = attFromMin(inM); rec.inReal = rec.inTime; rec.inDist = 8 + (day * 7) % 30;
        rec.outTime = attFromMin(outM); rec.outReal = rec.outTime; rec.outDist = 10 + day % 20;
        if (emp === "حكيم سحيم" && idx === 4) { Object.assign(rec, { inTime: "", inReal: "", outTime: "", outReal: "", inStatus: S.ABSENT, opener: false, closer: false }); }
        if (emp === "أنس الترهوني" && idx === 6) { Object.assign(rec, { inTime: "", inReal: "", outTime: "", outReal: "", inStatus: S.ABSENT_EXCUSED, opener: false, closer: false, note: "مرض — أبلغ الإدارة" }); }
        if (emp === mid && idx === 6 && emp !== "أنس الترهوني") { rec.allowance = false; }
        db.records.push(rec);
      });
      idx++;
    }
    // حكيم: مرتان اختار فيهما وقتًا أبكر من وقت تسجيله الفعلي (وافقت عليهما الإدارة سابقًا)
    db.records.filter(r => r.emp === "حكيم سحيم" && r.inTime).slice(1, 3).forEach((r, i) => {
      r.inReal = r.inTime; r.inTime = attFromMin(attToMin(r.inTime) - (i ? 20 : 15)); r.note = "عدّل الوقت — وافقت الإدارة";
    });
    // آخر يوم عمل قبل اليوم: طلب نقاط بقاء معلّق من إسلام + طلب تعديل من حكيم
    const prev = db.records.filter(r => r.date < t && r.inTime).map(r => r.date).sort().pop();
    if (prev) {
      const a = db.records.find(r => r.date === prev && r.emp === "إسلام الجهاني");
      if (a && a.inTime) { a.outTime = "20:25"; a.outReal = "20:25"; a.closer = true; a.stay = "طلب نقاط: بقي 25 دقيقة لخدمة زبون"; a.note = "زبون مطعم يستلم طلبية"; }
      const h = db.records.find(r => r.date === prev && r.emp === "حكيم سحيم" && r.inTime);
      if (h) { h.pending = "تعديل الحضور إلى " + attFromMin(attToMin(h.inTime) - 10) + " — السبب: وصلت مبكرًا ونسيت التسجيل"; h.inStatus = S.PENDING; }
    }
    // عطلة معتمدة لأنس في أحد الأيام، وطلب عطلة من حكيم لليوم التالي
    const anasDay = db.records.filter(r => r.emp === "أنس الترهوني" && r.inTime && r.date < t).map(r => r.date)[2];
    if (anasDay) { const r = db.records.find(x => x.emp === "أنس الترهوني" && x.date === anasDay);
      Object.assign(r, { inTime: "", inReal: "", outTime: "", outReal: "", inStatus: S.LEAVE, opener: false, closer: false, note: "عطلة — السبب: ظرف عائلي" }); }
    let nd = t; do { const d = attParseDate(nd); d.setDate(d.getDate() + 1); nd = d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); } while (!attIsWorkday(nd, db.rules));
    if (nd.slice(0, 7) === mk) db.records.push({ id: nid(), date: nd, day: attDayName(nd), emp: "حكيم سحيم", inStatus: S.PENDING, pending: "طلب عطلة — السبب: موعد في المستشفى", points: 0 });
    // إغلاق الشركة يومين قادمين (مناسبة)
    { let c = nd, list = []; while (list.length < 6) { const d = attParseDate(c); d.setDate(d.getDate() + 1); c = d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); if (attIsWorkday(c, db.rules)) list.push(c); }
      list.slice(4).filter(x => x.slice(0, 7) === mk).forEach(x => db.employees.forEach(e => db.records.push({ id: nid(), date: x, day: attDayName(x), emp: e.name, inStatus: S.CLOSED, note: "إغلاق الشركة — مناسبة عائلية للإدارة", points: 0 }))); }
    // حكيم: يوم سابق سجّل فيه حضوره ونسي الانصراف (لتجربة «الانصراف فقط»)
    { const h = db.records.filter(r => r.emp === "حكيم سحيم" && r.inTime && r.outTime && r.date < t && !r.pending); const x = h[h.length - 2];
      if (x) Object.assign(x, { outTime: "", outReal: "", outDist: "", outStatus: "", closer: false, points: 0, note: "" }); }
    // اليوم: إسلام سجّل حضوره من خارج النطاق
    if (attIsWorkday(t, db.rules)) db.records.push({ id: nid(), date: t, day: attDayName(t), emp: "إسلام الجهاني", inTime: "10:02", inReal: "10:20", inDist: 340,
      inStatus: S.PENDING, opener: true, pending: "حضور: خارج النطاق (340 م)", points: 0 });
    // أذونات خروج وهمية: خروج موافق عليه لأنس، وإذن يدوي لحكيم بانتظار الموافقة
    { const worked = emp => db.records.filter(r => r.emp === emp && r.inTime && r.outTime && r.date < t && !r.pending);
      const a = worked("أنس الترهوني")[1], h = worked("حكيم سحيم").slice(-1)[0];
      if (a) db.exits.push({ id: nid(), emp: a.emp, date: a.date, out: attFromMin(attToMin(a.inTime) + 120), back: attFromMin(attToMin(a.inTime) + 165), dur: 45,
        note: "مراجعة طبية", status: ATT_EXIT.OK, real: "خروج " + a.date + " " + attFromMin(attToMin(a.inTime) + 120) + " | رجوع " + a.date + " " + attFromMin(attToMin(a.inTime) + 166),
        by: "admin2@example.com", at: a.date + " 19:10", source: "حي" });
      if (h) db.exits.push({ id: nid(), emp: h.emp, date: h.date, out: attFromMin(attToMin(h.inTime) + 180), back: attFromMin(attToMin(h.inTime) + 240), dur: 60,
        note: "استلام أوراق من البنك", status: ATT_EXIT.PENDING, real: "طلب " + t + " 09:12", by: "", at: "", source: "يدوي" }); }
    const ago = h => { const d = new Date(Date.now() - h * 3600000); return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()) + " " + pad(d.getHours()) + ":" + pad(d.getMinutes()); };
    db.log.push({ at: ago(120), by: "admin2@example.com", type: "تعديل قاعدة", old: "خصم الفئة الثالثة (يوم): 1", val: "0.5", note: "حسب اللائحة الجديدة" });
    db.log.push({ at: ago(70), by: "admin3@example.com", type: "غياب بعذر", old: "أنس الترهوني — حضور — (غائب بدون عذر)", val: "غائب بعذر", note: "" });
    db.log.push({ at: ago(26), by: "admin2@example.com", type: "منح نقاط بقاء", old: "إسلام الجهاني", val: "النقاط: 1 ← 2", note: "" });
    db.log.push({ at: ago(3), by: "admin3@example.com", type: "تعديل قاعدة", old: "النطاق المسموح (متر): 80", val: "100", note: "دقة GPS داخل المحل" });
  })();

  const emp = req => {
    const d = db.devices.find(x => x.deviceId === req.deviceId && x.status === "معتمد");
    if (!d) throw new Error("هذا الهاتف غير مسجّل — اختر اسمك");
    const e = db.employees.find(x => String(x.id) === String(d.empId) && x.active);
    if (!e) throw new Error("الموظف موقوف — تواصل مع الإدارة");
    return e;
  };
  const month = mk => db.records.filter(r => r.date.slice(0, 7) === mk);
  const monthExits = mk => db.exits.filter(x => x.date.slice(0, 7) === mk);
  const dayExits = (name, date) => db.exits.filter(x => x.emp === name && x.date === date);
  const exitsBeforeOut = (list, o) => list.forEach(x => {
    if (x.status === ATT_EXIT.REJECTED) return;
    if (attToMin(x.back || x.out) > attToMin(o)) throw new Error("وقت الانصراف قبل " + (x.back ? "رجوعك من الخروج المؤقت (" + attFmt12(x.back) + ")" : "خروجك المؤقت المفتوح (" + attFmt12(x.out) + ")"));
  });
  const xcopy = x => Object.assign({}, x);
  const log = (by, type, old, val, note) => db.log.push({ at: todayStr() + " " + nowHM(), by, type, old, val, note: note || "" });
  const dist = req => typeof req.lat === "number" ? attDistance(req.lat, req.lng, db.rules.shop_lat, db.rules.shop_lng) : null;
  const pub = () => ({ work_start: db.rules.work_start, work_end: db.rules.work_end, prompt_from: db.rules.prompt_from, workdays: db.rules.workdays,
    radius_m: db.rules.radius_m, shop_lat: db.rules.shop_lat, shop_lng: db.rules.shop_lng, allowance_max: db.rules.allowance_max, grace_min: db.rules.grace_min,
    shift_hours: db.rules.shift_hours, emp_hours: rulesH().emp_hours });
  // القواعد مع ساعات كل موظف
  const rulesH = () => { const h = {}; db.employees.forEach(e => { if (Number(e.hours) > 0) h[e.name] = Number(e.hours); }); return Object.assign({}, db.rules, { emp_hours: h }); };
  const range = (days, emps, fn) => { let done = 0; const skipped = [];
    days.forEach(ds => emps.forEach(e => {
      let rec = db.records.find(r => r.emp === e.name && r.date === ds); const isNew = !rec;
      rec = rec || { id: nid(), date: ds, day: attDayName(ds), emp: e.name, points: 0 };
      if (fn(rec) === false) { skipped.push((emps.length > 1 ? firstName(e.name) + " " : "") + Number(ds.slice(8)) + "/" + Number(ds.slice(5, 7))); return; }
      if (isNew) db.records.push(rec); done++; })); return { done, skipped }; };
  const months = () => [...new Set(db.records.map(r => r.date.slice(0, 7)))].sort().reverse();
  const tt = (v, real) => (v || "—") + (real && real !== v ? " [سُجّل فعليًا " + real + "]" : "");
  const desc = r => "حضور " + tt(r.inTime, r.inReal) + " (" + (r.inStatus || "—") + ")" + (r.outTime ? "، انصراف " + tt(r.outTime, r.outReal) + " (" + r.outStatus + ")" : "");

  return {
    config: () => ({ employees: db.employees.filter(e => e.active).map(e => ({ id: e.id, name: e.name,
      taken: db.devices.some(d => String(d.empId) === String(e.id) && d.status === "معتمد") })), rules: pub(), now: now() }),
    admin_device_reset: req => {
      const e = db.employees.find(x => String(x.id) === String(req.empId));
      db.devices.filter(d => String(d.empId) === String(req.empId) && (d.status === "معتمد" || d.status === "بانتظار الموافقة")).forEach(d => d.status = "ملغى");
      log(req.adminEmail, "إلغاء ربط هاتف", e.name, "يمكنه التسجيل من هاتف جديد");
      return { ok: true };
    },
    emp_status: req => {
      const e = emp(req), n = now(), mk = req.month || n.date.slice(0, 7);
      const mine = monthExits(mk).filter(x => x.emp === e.name);
      const res = attComputeMonth(month(mk).filter(r => r.emp === e.name), rulesH(), mine);
      const todays = db.records.filter(r => r.date === n.date);
      return { emp: { id: e.id, name: e.name, hours: attHoursFor(e.name, rulesH()) }, now: n, rules: pub(), today: res.records.find(r => r.date === n.date) || null,
               openedBy: todays.filter(r => r.opener).map(r => r.emp), closedBy: todays.filter(r => r.closer).map(r => r.emp),
               records: res.records, summary: res.summary[e.name] || null, month: mk,
               exits: mine.map(xcopy), openExits: db.exits.filter(x => x.emp === e.name && x.status === ATT_EXIT.OPEN).map(xcopy) };
    },
    emp_exit_out: req => {
      const e = emp(req), n = now();
      const rec = db.records.find(r => r.emp === e.name && r.date === n.date);
      if (!rec || !rec.inTime) throw new Error("سجّل حضورك أولًا — الخروج المؤقت يكون بين الحضور والانصراف");
      if (rec.outTime) throw new Error("تم تسجيل انصرافك اليوم — لإذن خروج سابق استخدم «إذن خروج (إدخال يدوي)»");
      const t = req.time || n.time, err = attExitCheck(rec, dayExits(e.name, n.date), { id: "", out: t, back: "" });
      if (err) throw new Error(err);
      const x = { id: nid(), emp: e.name, date: n.date, out: t, back: "", dur: 0, note: req.note || "", status: ATT_EXIT.OPEN, real: "خروج " + n.date + " " + n.time, by: "", at: "", source: "حي" };
      db.exits.push(x); return { exit: xcopy(x) };
    },
    emp_exit_back: req => {
      const e = emp(req), n = now(), x = db.exits.find(v => v.id === req.id && v.emp === e.name);
      if (!x) throw new Error("الخروج غير موجود");
      if (x.status !== ATT_EXIT.OPEN) throw new Error("تم تسجيل الرجوع لهذا الخروج من قبل");
      const t = req.time || (x.date === n.date ? n.time : ""); if (!t) throw new Error("اختر وقت الرجوع");
      const err = attExitCheck(db.records.find(r => r.emp === e.name && r.date === x.date), dayExits(e.name, x.date), { id: x.id, out: x.out, back: t });
      if (err) throw new Error(err);
      Object.assign(x, { back: t, dur: attToMin(t) - attToMin(x.out), status: ATT_EXIT.PENDING, real: x.real + " | رجوع " + n.date + " " + n.time });
      if (req.note) x.note = x.note ? x.note + " | " + req.note : req.note;
      return { exit: xcopy(x) };
    },
    emp_exit_add: req => {
      const e = emp(req), n = now(), date = req.date;
      if (date > n.date) throw new Error("لا يمكن تسجيل خروج ليوم لم يأتِ بعد");
      let b = req.back || (Number(req.hours) > 0 ? attFromMin(attToMin(req.out) + Math.round(Number(req.hours) * 60)) : "");
      if (!b) throw new Error("اختر وقت الرجوع أو عدد الساعات");
      const err = attExitCheck(db.records.find(r => r.emp === e.name && r.date === date), dayExits(e.name, date), { id: "", out: req.out, back: b });
      if (err) throw new Error(err);
      const x = { id: nid(), emp: e.name, date, out: req.out, back: b, dur: attToMin(b) - attToMin(req.out), note: req.note || "", status: ATT_EXIT.PENDING, real: "طلب " + n.date + " " + n.time, by: "", at: "", source: "يدوي" };
      db.exits.push(x); return { exit: xcopy(x) };
    },
    admin_exit_decide: req => {
      const x = db.exits.find(v => v.id === req.id); if (!x) throw new Error("الطلب غير موجود");
      if (x.status === ATT_EXIT.OPEN) throw new Error("الخروج مفتوح — لم يسجّل الموظف رجوعه بعد، ولا يُحسب شيء حتى يُغلق");
      if (x.status !== ATT_EXIT.PENDING) throw new Error("تمت معالجة هذا الطلب من قبل (" + x.status + ")");
      const ok = req.decision === "approve";
      Object.assign(x, { status: ok ? ATT_EXIT.OK : ATT_EXIT.REJECTED, by: req.adminEmail, at: todayStr() + " " + nowHM() });
      log(req.adminEmail, ok ? "موافقة على خروج مؤقت" : "رفض خروج مؤقت", x.emp + " — " + x.date + ": " + x.out + " → " + x.back + " (" + x.dur + " د، " + x.source + ")", ok ? "بعذر — يُنقص الساعات المطلوبة" : "يُحسب نقص ساعات", x.note);
      return { ok: true };
    },
    emp_checkin: req => {
      const e = emp(req), n = now();
      let rec = db.records.find(r => r.emp === e.name && r.date === n.date);
      if (rec && rec.inTime) throw new Error("تم تسجيل حضورك اليوم من قبل");
      const t = req.time || n.time, d = dist(req), dec = attDecideStatus({ distance: d, requested: t, real: n.time }, db.rules);
      if (!rec) { rec = { id: nid(), date: n.date, day: n.day, emp: e.name, points: 0 }; db.records.push(rec); }
      Object.assign(rec, { inTime: t, inReal: n.time, inDist: d === null ? "" : d, inStatus: dec.status, opener: !!req.opener,
        allowance: !!req.allowance, pending: dec.reasons.length ? "حضور: " + dec.reasons.join("، ") : "", note: req.note || "" });
      return { status: dec.status, reasons: dec.reasons, distance: d, time: t };
    },
    emp_checkout: req => {
      const e = emp(req), n = now();
      const rec = db.records.find(r => r.emp === e.name && r.date === n.date);
      if (!rec || !rec.inTime) throw new Error("لم يُسجَّل حضورك اليوم بعد");
      if (rec.outTime) throw new Error("تم تسجيل انصرافك اليوم من قبل");
      const t = req.time || n.time, d = dist(req), dec = attDecideStatus({ distance: d, requested: t, real: n.time }, db.rules);
      exitsBeforeOut(dayExits(e.name, n.date), t);
      const openExit = dayExits(e.name, n.date).find(x => x.status === ATT_EXIT.OPEN) || null;
      const after = attToMin(t) - attToMin(db.rules.work_end);
      Object.assign(rec, { outTime: t, outReal: n.time, outDist: d === null ? "" : d, outStatus: dec.status, closer: !!req.closer,
        stay: req.stay && after > 0 ? "طلب نقاط: بقي " + after + " دقيقة لخدمة زبون" : "" });
      if (dec.reasons.length) rec.pending = (rec.pending ? rec.pending + " | " : "") + "انصراف: " + dec.reasons.join("، ");
      if (req.note) rec.note = rec.note ? rec.note + " | " + req.note : req.note;
      return { status: dec.status, reasons: dec.reasons, distance: d, time: t, openExit: openExit ? xcopy(openExit) : null };
    },
    emp_add_day: req => {
      const e = emp(req), n = now(), date = req.date;
      if (req.kind !== "leave" && date > n.date) throw new Error("لا يمكن تسجيل حضور ليوم لم يأتِ بعد");
      if (!attIsWorkday(date, db.rules)) throw new Error("هذا اليوم عطلة أسبوعية");
      let rec = db.records.find(r => r.emp === e.name && r.date === date);
      if (req.kind !== "leave" && req.part === "out") {
        if (date >= n.date) throw new Error("انصراف اليوم يُسجَّل من زر «تسجيل الانصراف»");
        if (!rec || !rec.inTime) throw new Error("لا يوجد حضور مسجّل لهذا اليوم — اختر «الحضور والانصراف»");
        if (rec.outTime) throw new Error("انصرافك مسجّل لهذا اليوم — استخدم «طلب تعديل الوقت» من السجل");
        if (!req.outTime || attToMin(req.outTime) <= attToMin(rec.inTime)) throw new Error("وقت الانصراف لازم يكون بعد وقت الحضور");
        const tag = "إضافة انصراف ليوم سابق (سُجّل يوم " + n.date + " " + n.time + ") — السبب: " + req.reason;
        Object.assign(rec, { outTime: req.outTime, outReal: "", outDist: "", outStatus: S.PENDING, closer: !!req.closer, pending: rec.pending ? rec.pending + " | " + tag : tag });
        return { status: S.PENDING };
      }
      if (rec && rec.inTime) throw new Error("يوجد تسجيل لهذا اليوم — استخدم \"طلب تعديل الوقت\" من السجل");
      if (!rec) { rec = { id: nid(), date, day: attDayName(date), emp: e.name, points: 0 }; db.records.push(rec); }
      if (req.kind === "leave") Object.assign(rec, { inStatus: S.PENDING, pending: "طلب عطلة — السبب: " + req.reason });
      else Object.assign(rec, { inTime: req.inTime, inReal: "", outTime: req.outTime || "", outReal: "", inStatus: S.PENDING, outStatus: req.outTime ? S.PENDING : "",
        opener: !!req.opener, closer: !!req.closer, note: "", pending: "إضافة يوم سابق (سُجّل يوم " + n.date + " " + n.time + ") — السبب: " + req.reason });
      return { status: S.PENDING };
    },
    emp_trip: req => {
      const e = emp(req), days = workdaysBetween(req.from, req.to, db.rules);
      if (!days.length) throw new Error("لا توجد أيام عمل في هذه الفترة");
      const tag = "طلب سفر عمل #" + nid() + " (" + req.from + " → " + req.to + ") — " + req.reason;
      return range(days, [e], rec => { if (rec.inTime || [S.LEAVE, S.TRIP, S.CLOSED].includes(rec.inStatus)) return false; rec.inStatus = S.PENDING; rec.pending = tag; });
    },
    admin_trip_add: req => {
      const e = db.employees.find(x => String(x.id) === String(req.empId)), days = workdaysBetween(req.from, req.to, db.rules);
      const res = range(days, [e], rec => { if (rec.inTime || rec.inStatus === S.CLOSED) return false; rec.inStatus = S.TRIP; rec.pending = ""; rec.note = "سفر عمل (" + req.from + " → " + req.to + ") — " + req.reason + " — أضافته الإدارة"; });
      log(req.adminEmail, "إضافة سفر عمل", e.name + " — " + req.from + " → " + req.to, res.done + " أيام", req.reason);
      return res;
    },
    admin_closure: req => {
      const days = workdaysBetween(req.from, req.to, db.rules);
      const res = range(days, db.employees.filter(e => e.active), rec => { if (rec.inTime) return false; rec.inStatus = S.CLOSED; rec.pending = ""; rec.note = "إغلاق الشركة — " + req.reason; });
      log(req.adminEmail, "إغلاق الشركة", req.from + " → " + req.to + " (" + days.length + " أيام عمل)", req.reason);
      return res;
    },
    admin_closure_cancel: req => {
      const st = req.kind === "trip" ? S.TRIP : S.CLOSED; let n = 0;
      db.records.forEach(x => { if (x.date >= req.from && x.date <= (req.to || req.from) && x.inStatus === st && (!req.emp || x.emp === req.emp)) { x.inStatus = ""; x.note = "أُلغي " + st; n++; } });
      log(req.adminEmail, "إلغاء " + st, (req.emp ? req.emp + " — " : "") + req.from + " → " + req.to, n + " سجلات");
      return { changed: n };
    },
    emp_edit: req => {
      const e = emp(req), rec = db.records.find(r => r.id === req.id && r.emp === e.name);
      if (!rec) throw new Error("السجل غير موجود");
      const lbl = req.field === "out" ? "الانصراف" : "الحضور";
      const tag = "تعديل " + lbl + " إلى " + req.time + " — السبب: " + req.reason;
      if (String(rec.pending || "").indexOf("تعديل " + lbl + " إلى " + req.time) !== -1) return { status: S.PENDING, duplicate: true };
      rec.pending = rec.pending ? rec.pending + " | " + tag : tag;
      rec[(req.field === "out" ? "out" : "in") + "Status"] = S.PENDING;
      return { status: S.PENDING };
    },
    emp_register: req => {
      const e = db.employees.find(x => String(x.id) === String(req.empId) && x.active);
      if (!e) throw new Error("الموظف غير موجود أو موقوف");
      const mine = db.devices.find(d => d.deviceId === req.deviceId && d.status === "معتمد");
      if (mine && String(mine.empId) === String(e.id)) return { status: "approved", status_data: Mock.emp_status(req) };
      const taken = db.devices.some(d => String(d.empId) === String(e.id) && d.status === "معتمد");
      if (!mine && taken) throw new Error("هذا الاسم مسجّل على هاتف آخر. لا يمكن تسجيل هاتف جديد — راجع الإدارة.");
      db.devices.filter(d => d.deviceId === req.deviceId && d.status === "بانتظار الموافقة").forEach(d => d.status = "ملغى");
      db.devices.push({ deviceId: req.deviceId, empId: e.id, name: e.name, status: "بانتظار الموافقة", reason: mine ? "تغيير من " + mine.name : "تسجيل أول مرة", at: todayStr() + " " + nowHM(), ts: Date.now() });
      return { status: "pending", current: mine ? mine.name : "", requested: e.name, code: mockCode(req.deviceId) };
    },
    emp_request_status: req => {
      const d = db.devices.filter(x => x.deviceId === req.deviceId).pop();
      if (!d) return { state: "none" };
      if (d.status === "بانتظار الموافقة") return { state: "pending", requested: d.name, code: mockCode(d.deviceId) };
      return { state: d.status === "معتمد" ? "approved" : d.status === "مرفوض" ? "rejected" : "none" };
    },
    admin_device_decide: req => {
      const d = db.devices.find(x => x.deviceId === req.deviceId && String(x.empId) === String(req.empId) && x.status === "بانتظار الموافقة");
      if (!d) throw new Error("الطلب غير موجود أو تمت معالجته");
      const cur = db.devices.find(x => x.deviceId === d.deviceId && x.status === "معتمد");
      if (req.decision === "approve") {
        if (db.devices.some(x => String(x.empId) === String(d.empId) && x.status === "معتمد" && x.deviceId !== d.deviceId))
          throw new Error("هذا الاسم مربوط بهاتف آخر — ألغِ ربطه من «الموظفون» ثم يعيد الموظف طلبه");
        db.devices.filter(x => x.deviceId === d.deviceId && x.status === "معتمد").forEach(x => x.status = "ملغى");
        d.status = "معتمد"; log(req.adminEmail, "موافقة على تغيير اسم الهاتف", cur ? cur.name : "هاتف جديد", d.name, d.reason);
      } else { d.status = "مرفوض"; log(req.adminEmail, "رفض تغيير اسم الهاتف", cur ? cur.name : "هاتف جديد", d.name + " (مرفوض)", d.reason); }
      return { ok: true };
    },
    admin_month: req => {
      const n = now(), mk = req.month || n.date.slice(0, 7), res = attComputeMonth(month(mk), rulesH(), monthExits(mk));
      return { month: mk, records: res.records, summary: res.summary, dayFlags: res.dayFlags, rules: rulesH(), now: n, months: months(), log: db.log.slice().reverse().slice(0, 60),
               exits: monthExits(mk).map(xcopy), exitsPending: db.exits.filter(x => x.status === ATT_EXIT.PENDING || x.status === ATT_EXIT.OPEN).map(xcopy),
               deviceRequests: db.devices.filter(d => d.status === "بانتظار الموافقة").map(d => {
                 const cur = db.devices.find(x => x.deviceId === d.deviceId && x.status === "معتمد");
                 return { deviceId: d.deviceId, empId: d.empId, name: d.name, current: cur ? cur.name : "", reason: d.reason, at: d.at, code: mockCode(d.deviceId) }; }),
               employees: db.employees.map(e => ({ id: e.id, name: e.name, hours: e.hours, active: e.active,
                 device: db.devices.some(d => String(d.empId) === String(e.id) && d.status === "معتمد") })) };
    },
    admin_decide: req => {
      const rec = db.records.find(r => r.id === req.id); if (!rec) throw new Error("السجل غير موجود");
      const before = desc(rec), d = req.decision;
      if (attIsTripRequest(rec) && (d === "approve" || d === "reject")) {
        const g = attTripGroup(rec), why = rec.pending.replace(/^طلب سفر عمل #\w+ /, ""); let n = 0;
        db.records.filter(x => x.emp === rec.emp && attIsTripRequest(x) && attTripGroup(x) === g).forEach(x => {
          x.inStatus = d === "approve" ? S.TRIP : (x.date < todayStr() ? S.ABSENT : ""); x.note = d === "approve" ? "سفر عمل " + why : "رُفض طلب سفر العمل"; x.pending = ""; n++; });
        log(req.adminEmail, d === "approve" ? "موافقة على سفر عمل" : "رفض سفر عمل", rec.emp + " — " + n + " أيام", why);
        return { ok: true, days: n };
      }
      if (attIsLeaveRequest(rec) && (d === "approve" || d === "reject")) {
        const why = rec.pending.replace(/^طلب عطلة — /, "");
        rec.inStatus = d === "approve" ? S.LEAVE : (rec.date < todayStr() ? S.ABSENT : ""); rec.pending = "";
        rec.note = (d === "approve" ? "عطلة — " : "رُفض طلب العطلة — ") + why;
        log(req.adminEmail, d === "approve" ? "موافقة على عطلة" : "رفض عطلة", rec.emp + " — " + rec.date, why);
        return { ok: true };
      }
      if (d === "approve" || d === "excuse") {
        String(rec.pending || "").split(" | ").forEach(p => { const m = p.match(/تعديل (الحضور|الانصراف) إلى (\d{2}:\d{2})/); if (m) rec[m[1] === "الحضور" ? "inTime" : "outTime"] = m[2]; });
        if (rec.inTime) rec.inStatus = S.OK; if (rec.outTime) rec.outStatus = S.OK;
        if (d === "excuse") rec.excuse = true; rec.pending = "";
      } else if (d === "reject") {
        if (/إضافة انصراف ليوم سابق/.test(rec.pending || "")) Object.assign(rec, { outTime: "", outReal: "", outDist: "", outStatus: "", closer: false, note: (rec.note ? rec.note + " | " : "") + "رُفض طلب إضافة الانصراف" });
        const editOnly = /^(تعديل [^|]+)( \| تعديل [^|]+)*$/.test(rec.pending || "");
        if (editOnly) { rec.inStatus = S.OK; if (rec.outTime) rec.outStatus = S.OK; }
        else { if (rec.inStatus === S.PENDING) rec.inStatus = S.REJECTED; if (rec.outStatus === S.PENDING) rec.outStatus = S.REJECTED; }
        rec.pending = "";
      } else if (d === "absent_excused" || d === "absent") { rec.inStatus = d === "absent" ? S.ABSENT : S.ABSENT_EXCUSED; rec.note = String(rec.note || "").replace("سُجّل تلقائيًا", "راجعته الإدارة"); }
      else if (d === "stay_points") { rec.points = (Number(rec.points) || 0) + db.rules.points_per_stay; rec.stay = "تمت الموافقة على النقاط"; }
      else if (d === "stay_no") rec.stay = "رُفض طلب النقاط";
      const labels = { approve: "موافقة", reject: "رفض", excuse: "موافقة كعذر طارئ", absent_excused: "غياب بعذر", absent: "غياب بدون عذر", stay_points: "منح نقاط بقاء", stay_no: "رفض نقاط بقاء" };
      log(req.adminEmail, labels[d], rec.emp + " — " + rec.date + ": " + before, desc(rec), req.note);
      return { ok: true };
    },
    admin_update: req => {
      const rec = db.records.find(r => r.id === req.id); if (!rec) throw new Error("السجل غير موجود");
      const f = req.fields || {}, ch = [];
      const L = { opener: "فتح المحل", closer: "أغلق المحل", excuse: "عذر طارئ", allowance: "سماح شهري" };
      ["opener", "closer", "excuse", "allowance"].forEach(k => { if (k in f && !!f[k] !== !!rec[k]) { ch.push(L[k] + ": " + (rec[k] ? "نعم" : "لا") + " ← " + (f[k] ? "نعم" : "لا")); rec[k] = !!f[k]; } });
      if ("points" in f && Number(f.points) !== (Number(rec.points) || 0)) { ch.push("النقاط: " + (Number(rec.points) || 0) + " ← " + f.points); rec.points = Number(f.points); }
      if ("note" in f && f.note !== (rec.note || "")) { ch.push("ملاحظة: " + f.note); rec.note = f.note; }
      if (ch.length) log(req.adminEmail, "تعديل سجل", rec.emp + " — " + rec.date, ch.join("، "));
      return { ok: true };
    },
    admin_rules_save: req => {
      const ch = [];
      Object.keys(req.rules || {}).forEach(k => { if (k in ATT_DEFAULT_RULES && String(db.rules[k]) !== String(req.rules[k])) { ch.push(k); log(req.adminEmail, "تعديل قاعدة", ATT_RULE_LABELS[k] + ": " + db.rules[k], req.rules[k], req.note); } });
      db.rules = attMergeRules(Object.assign({}, db.rules, req.rules));
      return { changed: ch.length };
    },
    admin_log: () => db.log.slice().reverse(),
    admin_employees_save: req => {
      (req.employees || []).forEach(e => {
        const ex = db.employees.find(x => String(x.id) === String(e.id));
        if (ex) {
          if (ex.name !== e.name) { log(req.adminEmail, "تعديل موظف", ex.name, e.name); ex.name = e.name; }
          const nh = Number(e.hours) > 0 ? Number(e.hours) : "";
          if (String(nh) !== String(ex.hours || "")) { log(req.adminEmail, "تعديل ساعات العمل", e.name + ": " + (ex.hours || "الافتراضي"), nh || "الافتراضي"); ex.hours = nh; }
          if (ex.active !== e.active) { ex.active = e.active; log(req.adminEmail, e.active ? "تفعيل موظف" : "إيقاف موظف", e.name, ""); }
        } else {
          db.employees.push({ id: db.employees.length + 1, name: e.name, hours: Number(e.hours) > 0 ? Number(e.hours) : "", active: true });
          log(req.adminEmail, "إضافة موظف", "", e.name);
        }
      });
      return { ok: true };
    }
  };
})();

// للمعاينة والاختبار
window.JaduAttendance = { openPerson, openEmployeeView, openCheckIn, openCheckOut, loadAdmin, renderRules, renderLog, renderStaff, onEmployeeEnter, setMe, DEMO };
})();
