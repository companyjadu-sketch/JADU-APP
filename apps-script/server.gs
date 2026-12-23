// =====================================================================
// خادم الحضور والانصراف — Google Apps Script مربوط بملف جوجل شيت
// ---------------------------------------------------------------------
// ملف الشيت فيه:
//   • ورقة لكل شهر (مثل "أكتوبر 2026") تُنشأ تلقائيًا مع أول تسجيل فيه
//   • "الموظفون" — الأسماء ورموز الحضور
//   • "القواعد" — كل قواعد الدوام والخصم (تتعدّل من الموقع أو من هنا)
//   • "سجل التعديلات" — من عدّل ماذا ومتى (يكتبه النظام فقط)
// =====================================================================

var TZ = "Africa/Tripoli";
var FIREBASE_API_KEY = "AIzaSyBQ1xn1HKghA63Q4Qb0Yo40weBBi84l8Gk";
// بصمات SHA-256 لبريد الإدارة (بأحرف صغيرة) — الملف منشور للعموم فلا نكتب العناوين. نفس القائمة في app.js
var ADMIN_HASHES = [
  "fc1d5df03ded6831702570ab61e722136c0252379512675ce5fefc7cb7dc45d7",
  "9769c15be5c32e2a93203dfe90a25a84793b8c2784ccb4343c663bb9151e01c4",
  "be3cd3cfd223a482ee3a39aabd2fc87d271eb7c3e6f45c922876d1fc8cb52858"
];
var SH_EMP = "الموظفون", SH_RULES = "القواعد", SH_LOG = "سجل التعديلات", SH_DEV = "الأجهزة";
// الأدوار: أدمن (يُحسب حضوره) / إدارة (لا يدخل في الحضور والغياب والخصومات ولا في أي تقرير) / موظف (يُحسب)
var ROLE_ADMIN = "أدمن", ROLE_MGMT = "إدارة", ROLE_STAFF = "موظف";
var ROLE_EDITOR_HASHES = [
  "be3cd3cfd223a482ee3a39aabd2fc87d271eb7c3e6f45c922876d1fc8cb52858"
]; // وحده من يعدّل الأدوار (والتحقق هنا في الخادم وليس في الواجهة)
function normRole_(v){ v = String(v || "").trim(); return (v === ROLE_ADMIN || v === ROLE_MGMT) ? v : ROLE_STAFF; }
var DEV_OK = "معتمد", DEV_PENDING = "بانتظار الموافقة", DEV_REJECTED = "مرفوض", DEV_OLD = "ملغى", DEV_EXPIRED = "منتهي";
var DEV_TTL_MS = 24 * 60 * 60 * 1000; // صلاحية طلب تسجيل الهاتف
var DEV_MAX_PENDING = 6;               // أقصى عدد طلبات معلّقة معًا

// رمز من 4 أرقام يظهر على هاتف الموظف وعند الإدارة، للتأكد أن الطلب من هاتفه هو
function devCode_(deviceId){
  var h = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(deviceId));
  return ("000" + (((h[0] & 255) * 256 + (h[1] & 255)) % 10000)).slice(-4);
}
function devExpired_(d){ return d.status === DEV_PENDING && !(Date.now() - d.ts < DEV_TTL_MS); }
function devPending_(d){ return d.status === DEV_PENDING && !devExpired_(d); }

// أعمدة ورقة الشهر — الترتيب ثابت
var COLS = ["id","التاريخ","اليوم","الموظف","وقت الحضور (اختاره الموظف)","وقت تسجيل الحضور الفعلي","مسافة الحضور (م)","حالة الحضور",
            "وقت الانصراف (اختاره الموظف)","وقت تسجيل الانصراف الفعلي","مسافة الانصراف (م)","حالة الانصراف","فتح المحل","سماح شهري",
            "عذر طارئ","دقائق التأخير (لمن فتح)","الفئة","الخصم (يوم)","نقاط","بقاء بعد الإغلاق","طلب معلّق","ملاحظات",
            "أغلق المحل","ساعات العمل","نقص الساعات (دقيقة)"];
var KEYS = ["id","date","day","emp","inTime","inReal","inDist","inStatus","outTime","outReal","outDist","outStatus",
            "opener","allowance","excuse","lateMin","cat","deduct","points","stay","pending","note",
            "closer","worked","shortMin"];
var BOOL_KEYS = ["opener","allowance","excuse","closer"];

// ورقة «أذونات الخروج» — خروج مؤقت أثناء الدوام (عمود id مخفي للربط فقط)
var SH_EXIT = "أذونات الخروج";
var EXIT_COLS = ["id","الموظف","التاريخ","وقت الخروج","وقت الرجوع","المدة بالدقائق","الملاحظة","الحالة",
                 "وقت الطلب الفعلي","من وافق","وقت الموافقة","المصدر"];
var EXIT_KEYS = ["id","emp","date","out","back","dur","note","status","real","by","at","source"];
var EXIT_TEXT_KEYS = ["date","out","back","real","at"];
var EXIT_SRC_LIVE = "حي", EXIT_SRC_MANUAL = "يدوي";
// ورقة «الإغلاق المبكر» — إغلاق المحل قبل نهاية الدوام بأمر الإدارة (تُنشأ تلقائيًا عند أول استخدام)
var SH_CLOSE = "الإغلاق المبكر";
var CLOSE_COLS = ["id","الموظف (المغلِق)","التاريخ","وقت الإغلاق","الملاحظة","الحالة","سبب الرفض","وقت الطلب الفعلي","من قرر","وقت القرار","المصدر","وافق من الإدارة (اعتماد نيابةً)","الوسيلة"];
var CLOSE_KEYS = ["id","emp","date","time","note","status","reason","real","by","at","source","proxy","via"];
var CLOSE_TEXT_KEYS = ["date","time","real","at"];
// إسلام (يُحسب حضوره) يعتمد ويرفض أيضًا، لكن اعتماده نيابةً عن الإدارة يلزمه فيه تحديد من وافق ووسيلة الموافقة (التحقق في الخادم)
var STAFF_HASHES = [
  "be3cd3cfd223a482ee3a39aabd2fc87d271eb7c3e6f45c922876d1fc8cb52858"
];
function emailHash_(email){
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(email).trim().toLowerCase(), Utilities.Charset.UTF_8)
    .map(function(b){ return ((b & 255) + 256).toString(16).slice(1); }).join("");
}
function inHashes_(list, email){ return list.indexOf(emailHash_(email)) !== -1; }
// عناوين الإشعارات تُحفظ في خصائص السكربت (خاصة) من دخول كل مدير، لا في الكود
var ADMIN_MAIL_PROP = "ADMIN_MAIL";
function adminMails_(){
  try { return JSON.parse(PropertiesService.getScriptProperties().getProperty(ADMIN_MAIL_PROP) || "[]"); } catch (e) { return []; }
}
function rememberAdmin_(email){
  var list = adminMails_();
  if (list.indexOf(email) !== -1) return;
  list.push(email);
  PropertiesService.getScriptProperties().setProperty(ADMIN_MAIL_PROP, JSON.stringify(list));
}
var CLOSE_PROXY_NAMES = ["عبد الوهاب", "عبد المنعم"];
var CLOSE_VIA = ["اتصال", "واتساب", "حضوري"];
var SUMMARY_COL = COLS.length + 2; // ملخص الشهر يُكتب يسار الجدول بعمودين فاضيين

// ---------------------------------------------------------------------
// نقطة الدخول — الموقع يرسل طلبات POST بنص JSON
// ---------------------------------------------------------------------
// ---------------------------------------------------------------------
// حماية الكتابة من التكرار (3 أسطر دفاع في الخادم):
//  1) قفل واحد مشترك (withLock_) يمرّ منه كل طلب من الموقع وكل مشغّل زمني، فلا يكتب اثنان معًا أبدًا
//  2) معرّف الطلب rid: الموقع يرسل معرّفًا فريدًا لكل عملية؛ لو وصل الطلب نفسه ثانيةً (ضغطتان أو إعادة
//     إرسال بعد ضياع الرد) يُرجَع الرد الأول نفسه ولا يُنفَّذ شيء. يُحفظ 6 ساعات.
//  3) فحص «نفس الموظف + نفس اليوم + نفس النوع» داخل كل دالة كتابة (وفي writeRecord_ / writeExit_ كشبكة أمان)
// أي إجراء جديد يبدأ بـ emp_ أو admin_ أو img_ يُعدّ كتابة تلقائيًا ما لم يُذكر في READ_ACTIONS (مثل الخروج المؤقت/الرجوع).
// ---------------------------------------------------------------------
var READ_ACTIONS = { device_check: 1, config: 1, emp_status: 1, admin_month: 1, admin_log: 1,
                     img_whoami: 1, emp_request_status: 1, img_pending_count: 1, img_pending_list: 1, img_pending_get: 1 };
var RID_TTL = 21600; // 6 ساعات (أقصى مدة يسمح بها CacheService)

// ينفّذ fn وهو ماسك القفل المشترك. ms = أقصى مدة انتظار للقفل.
function withLock_(ms, fn){
  var lock = LockService.getScriptLock();
  lock.waitLock(ms);
  try { return fn(); }
  finally { try { lock.releaseLock(); } catch (x) {} }
}
function ridKey_(req){
  var rid = String(req.rid || "");
  if (!/^[\w\-]{8,64}$/.test(rid) || READ_ACTIONS[req.action]) return "";
  return "rid_" + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, req.action + "|" + rid)).slice(0, 40);
}

function doPost(e){
  try {
    return withLock_(20000, function(){
      var req = JSON.parse(e.postData.contents || "{}");
      var fn = API[req.action];
      if (!fn) throw new Error("طلب غير معروف");
      var rk = ridKey_(req), cache = CacheService.getScriptCache();
      if (rk) {
        var hit = cache.get(rk);
        if (hit) return json_({ ok: true, data: JSON.parse(hit), duplicate: true });
      }
      var data = fn(req);
      if (rk) { try { cache.put(rk, data === undefined ? "null" : JSON.stringify(data), RID_TTL); } catch (x) {} }
      return json_({ ok: true, data: data });
    });
  } catch (err) {
    var msg = String(err && err.message || err);
    if (/Lock timeout/i.test(msg)) msg = "الخادم مشغول بطلب آخر، حاول بعد لحظات (لم يُنفَّذ شيء)";
    return json_({ ok: false, error: msg, fatal: !!(err && err.fatal) });
  }
}
function doGet(){ return json_({ ok: true, data: "خادم الحضور يعمل" }); }
function json_(o){ return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

var API = {
  // فحص خفيف للقراءة فقط: هل هذا الهاتف معتمد في ورقة «الأجهزة»؟ (يفتح به الرابط المباشر شاشة الموظف)
  // لا يرجع اسمًا ولا بيانات — فقط نعم/لا والدور. يشمل «الإدارة» لأنهم يستعملون الموقع وإن لم يخضعوا للحضور.
  device_check: function(req){
    var id = String(req.deviceId || "");
    if (id.length < 8) return { ok: false };
    var dev = getDevices_().filter(function(d){ return d.deviceId === id && d.status === DEV_OK; })[0];
    var emp = dev ? getEmployees_().filter(function(x){ return String(x.id) === String(dev.empId) && x.active; })[0] : null;
    return emp ? { ok: true, role: emp.role } : { ok: false };
  },

  config: function(){
    var rules = getRules_();
    var taken = getDevices_().filter(function(d){ return d.status === DEV_OK; }).map(function(d){ return String(d.empId); });
    return { employees: getEmployees_().filter(function(x){ return x.active && x.counted; }).map(function(x){
               return { id: x.id, name: x.name, taken: taken.indexOf(String(x.id)) !== -1 }; }),
             rules: publicRules_(rules), now: nowParts_() };
  },

  // ---------------- الموظف ----------------
  // ربط الهاتف باسم الموظف: أول مرة تُعتمد مباشرة، وأي تغيير بعدها يحتاج موافقة الإدارة
  emp_register: function(req){
    var deviceId = String(req.deviceId || "").slice(0, 64);
    if (deviceId.length < 8) throw new Error("معرّف الجهاز غير صالح");
    var emp = getEmployees_().filter(function(x){ return String(x.id) === String(req.empId) && x.active; })[0];
    if (!emp) throw new Error("الموظف غير موجود أو موقوف");
    if (!emp.counted) throw new Error("هذا الحساب لا يخضع للحضور");
    var devs = getDevices_();
    var mine = devs.filter(function(d){ return d.deviceId === deviceId && d.status === DEV_OK; })[0];
    if (mine && String(mine.empId) === String(emp.id)) return { status: "approved", status_data: API.emp_status({ deviceId: deviceId }) };
    var nameTaken = devs.some(function(d){ return String(d.empId) === String(emp.id) && d.status === DEV_OK; });
    // هاتف جديد واسم مسجّل على هاتف آخر: لا يُسمح — تُلغي الإدارة ربط الهاتف القديم أولًا
    if (!mine && nameTaken) throw new Error("هذا الاسم مسجّل على هاتف آخر. لا يمكن تسجيل هاتف جديد — راجع الإدارة.");
    // لا اعتماد تلقائي: كل ربط جديد (حتى أول مرة) ينتظر موافقة الإدارة
    var res = { status: "pending", current: mine ? mine.name : "", requested: emp.name, code: devCode_(deviceId) };
    var own = devs.filter(function(d){ return d.deviceId === deviceId && d.status === DEV_PENDING; });
    if (own.some(function(d){ return devPending_(d) && String(d.empId) === String(emp.id); })) return res; // الطلب نفسه قائم
    var others = devs.filter(function(d){ return d.deviceId !== deviceId && devPending_(d); }).length;
    if (others >= DEV_MAX_PENDING) throw new Error("توجد طلبات كثيرة بانتظار الموافقة — راجع الإدارة.");
    // طلب واحد لكل هاتف: إنهاء السابق، وتعليم المنتهية صلاحيتها
    own.forEach(function(d){ setDeviceStatus_(d.row, DEV_OLD, ""); });
    devs.filter(function(d){ return d.deviceId !== deviceId && devExpired_(d); })
        .forEach(function(d){ setDeviceStatus_(d.row, DEV_EXPIRED, ""); });
    addDevice_(deviceId, emp, DEV_PENDING, mine ? "تغيير من " + mine.name : "تسجيل أول مرة");
    return res;
  },

  // حالة طلب ربط هذا الهاتف (قراءة فقط): لا يرجع أي بيانات حضور
  emp_request_status: function(req){
    var id = String(req.deviceId || "");
    var last = id.length < 8 ? null : getDevices_().filter(function(d){ return d.deviceId === id; }).pop();
    if (!last) return { state: "none" };
    if (devPending_(last)) return { state: "pending", requested: last.name, code: devCode_(id) };
    if (devExpired_(last) || last.status === DEV_EXPIRED) return { state: "expired" };
    if (last.status === DEV_REJECTED) return { state: "rejected" };
    return { state: last.status === DEV_OK ? "approved" : "none" };
  },

  emp_status: function(req){
    var emp = authEmployee_(req);
    var now = nowParts_(), rules = getRules_();
    var mk = req.month || now.date.slice(0, 7);
    var all = readMonth_(mk);
    var myExits = readExits_().filter(function(x){ return x.emp === emp.name; });
    var monthExits = myExits.filter(function(x){ return attMonthKey(x.date) === mk; });
    var allCl = monthClosures_(mk);
    var res = attComputeMonth(all.filter(function(r){ return r.emp === emp.name; }), rules, monthExits, allCl);
    var today = res.records.filter(function(r){ return r.date === now.date; })[0] || null;
    // الإغلاقات التي تخصّه فقط: أغلقها هو، أو كان حاضرًا في ذلك اليوم
    var myDays = {}; res.records.forEach(function(r){ if (r.inTime) myDays[r.date] = true; });
    var myCl = allCl.filter(function(c){ return c.emp === emp.name || myDays[c.date]; }).map(function(c){ return closurePublic_(c, now.date, rules); });
    var todays = all.filter(function(r){ return r.date === now.date; });
    return { emp: { id: emp.id, name: emp.name, hours: attHoursFor(emp.name, rules) }, now: now, rules: publicRules_(rules), today: today,
             openedBy: todays.filter(function(r){ return r.opener; }).map(function(r){ return r.emp; }),
             closedBy: todays.filter(function(r){ return r.closer; }).map(function(r){ return r.emp; }),
             records: res.records, summary: res.summary[emp.name] || null, month: mk,
             exits: monthExits.map(exitPublic_), closures: myCl, monthComplete: res.monthComplete,
             // أي خروج مفتوح (حتى من شهر سابق) يظهر للموظف ليسجّل رجوعه
             openExits: myExits.filter(function(x){ return x.status === ATT_EXIT.OPEN; }).map(exitPublic_) };
  },

  emp_checkin: function(req){
    var emp = authEmployee_(req);
    var now = queuedNow_(req), rules = getRules_();
    var rows = readMonth_(now.date.slice(0, 7));
    var existing = rows.filter(function(r){ return r.emp === emp.name && r.date === now.date; })[0];
    var requested = validTime_(req.time) || now.time;
    if (isFutureTime_(now.date, requested, now)) throw new Error(FUTURE_MSG_ + " (الوقت الآن " + attFmt12(now.time) + ")");
    if (existing && existing.inTime) {
      // نفس الموظف + نفس اليوم + نفس الوقت = نفس الطلب أُعيد إرساله: نتجاهله ونرجع نجاحًا بدل خطأ مضلّل
      if (requested === existing.inTime) return { status: existing.inStatus, reasons: [], distance: existing.inDist === "" ? null : existing.inDist, time: existing.inTime, duplicate: true };
      throw new Error("تم تسجيل حضورك اليوم من قبل");
    }
    var dist = locDistance_(req, rules);
    var d = attDecideStatus({ distance: dist, requested: requested, real: now.time }, rules);
    var rec = existing || { id: Utilities.getUuid().slice(0, 8), date: now.date, day: attDayName(now.date), emp: emp.name };
    rec.inTime = requested; rec.inReal = now.time; rec.inDist = dist === null ? "" : dist; rec.inStatus = d.status;
    rec.opener = !!req.opener;
    rec.allowance = !!req.allowance;
    rec.pending = d.reasons.length ? "حضور: " + d.reasons.join("، ") : "";
    rec.note = joinNote_(joinNote_(rec.note, req.note), now.lateNote);
    writeRecord_(rec);
    markDirty_(now.date.slice(0, 7));
    return { status: d.status, reasons: d.reasons, distance: dist, time: requested };
  },

  emp_checkout: function(req){
    var emp = authEmployee_(req);
    var now = queuedNow_(req), rules = getRules_();
    var rows = readMonth_(now.date.slice(0, 7));
    var rec = rows.filter(function(r){ return r.emp === emp.name && r.date === now.date; })[0];
    if (!rec || !rec.inTime) throw new Error("لم يُسجَّل حضورك اليوم بعد");
    var requested = validTime_(req.time) || now.time;
    if (isFutureTime_(now.date, requested, now)) throw new Error(FUTURE_MSG_ + " (الوقت الآن " + attFmt12(now.time) + ")");
    if (rec.outTime) {
      if (requested === rec.outTime) return { status: rec.outStatus, reasons: [], distance: rec.outDist === "" ? null : rec.outDist, time: rec.outTime, openExit: null, duplicate: true };
      throw new Error("تم تسجيل انصرافك اليوم من قبل");
    }
    // الانصراف لا يُغلق الخروج المفتوح — يبقى مفتوحًا حتى يسجّل الموظف رجوعه (ويظهر له تحذير)
    var dayExits = readExits_().filter(function(x){ return x.emp === emp.name && x.date === now.date; });
    exitsBeforeOut_(dayExits, requested);
    var openExit = dayExits.filter(function(x){ return x.status === ATT_EXIT.OPEN; })[0] || null;
    // الإغلاق بأمر الإدارة: يُتحقق منه كاملًا قبل كتابة الانصراف حتى لا يُحفظ نصفه
    var mgmtNote = String(req.closeNote || "").trim(), closeAll = null, closePrep = null;
    if (req.mgmtClose) {
      var cerr = attClosureCheck(rec, requested, rules, mgmtNote);
      if (cerr) throw new Error(cerr);
      closeAll = readClosures_();
      closePrep = prepClosure_(closeAll, emp.name, now.date, requested);
    }
    var dist = locDistance_(req, rules);
    var d = attDecideStatus({ distance: dist, requested: requested, real: now.time }, rules);
    rec.outTime = requested; rec.outReal = now.time; rec.outDist = dist === null ? "" : dist; rec.outStatus = d.status;
    rec.closer = !!req.closer || !!req.mgmtClose;
    var after = attToMin(requested) - attToMin(rules.work_end);
    rec.stay = req.stay && after > 0 ? "طلب نقاط: بقي " + after + " دقيقة لخدمة زبون" : "";
    var parts = []; if (rec.pending) parts.push(rec.pending);
    if (d.reasons.length) parts.push("انصراف: " + d.reasons.join("، "));
    rec.pending = parts.join(" | ");
    rec.note = joinNote_(joinNote_(rec.note, req.note), now.lateNote);
    writeRecord_(rec);
    var closure = null;
    if (req.mgmtClose) {
      closure = closePrep.existing || newClosure_(emp.name, now.date, requested, mgmtNote, EXIT_SRC_LIVE, now);
      if (!closePrep.existing) writeClosure_(closure);
    }
    markDirty_(now.date.slice(0, 7));
    return { status: d.status, reasons: d.reasons, distance: dist, time: requested, openExit: openExit ? exitPublic_(openExit) : null,
             closure: closure ? closurePublic_(closure, now.date, rules) : null };
  },

  // إغلاق مبكر بأمر الإدارة ليوم سابق (أو اليوم) — بلا حد لعدد الأيام للخلف، ويمرّ بنفس موافقة الإدارة. الملاحظة إلزامية.
  emp_close_add: function(req){
    var emp = authEmployee_(req), rules = getRules_(), now = nowParts_();
    var date = String(req.date || "");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("اختر التاريخ");
    if (date > now.date) throw new Error("لا يمكن تسجيل إغلاق ليوم لم يأتِ بعد");
    if (!attIsWorkday(date, rules)) throw new Error("هذا اليوم عطلة أسبوعية");
    var time = validTime_(req.time);
    var note = String(req.note || "").trim();
    var rec = readMonth_(attMonthKey(date)).filter(function(r){ return r.emp === emp.name && r.date === date; })[0];
    var err = attClosureCheck(rec, time, rules, note);
    if (err) throw new Error(err);
    var all = readClosures_();
    var prep = prepClosure_(all, emp.name, date, time);
    if (prep.existing) return { closure: closurePublic_(prep.existing, now.date, rules), duplicate: true }; // نفس الطلب أُرسل ثانيةً
    var c = newClosure_(emp.name, date, time, note, date === now.date ? EXIT_SRC_LIVE : EXIT_SRC_MANUAL, now);
    writeClosure_(c);
    markDirty_(attMonthKey(date));
    return { closure: closurePublic_(c, now.date, rules) };
  },

  // ---------------- الخروج المؤقت ----------------
  // خروج حي: يسجّل وقت الخروج الآن (قابل للتعديل، والوقت الفعلي يُحفظ معه) ويبقى «مفتوحًا» حتى يضغط «رجوع»
  emp_exit_out: function(req){
    var emp = authEmployee_(req), now = nowParts_();
    var rec = readMonth_(now.date.slice(0, 7)).filter(function(r){ return r.emp === emp.name && r.date === now.date; })[0];
    if (!rec || !rec.inTime) throw new Error("سجّل حضورك أولًا — الخروج المؤقت يكون بين الحضور والانصراف");
    if (rec.outTime) throw new Error("تم تسجيل انصرافك اليوم — لإذن خروج سابق استخدم «إذن خروج (إدخال يدوي)»");
    var t = validTime_(req.time) || now.time;
    if (isFutureTime_(now.date, t, now)) throw new Error(FUTURE_MSG_ + " (الوقت الآن " + attFmt12(now.time) + ")");
    var dayExits = readExits_().filter(function(x){ return x.emp === emp.name && x.date === now.date; });
    var same = dayExits.filter(function(y){ return y.status === ATT_EXIT.OPEN && y.out === t; })[0];
    if (same) return { exit: exitPublic_(same), duplicate: true }; // نفس الخروج المفتوح أُرسل ثانيةً
    var err = attExitCheck(rec, dayExits, { id: "", out: t, back: "" });
    if (err) throw new Error(err);
    var x = { id: Utilities.getUuid().slice(0, 8), emp: emp.name, date: now.date, out: t, back: "", dur: "",
              note: String(req.note || "").trim().slice(0, 200), status: ATT_EXIT.OPEN,
              real: "خروج " + now.date + " " + now.time, by: "", at: "", source: EXIT_SRC_LIVE };
    writeExit_(x);
    return { exit: exitPublic_(x) };
  },

  // رجوع من خروج مفتوح (اليوم، أو خروج نسي الموظف إغلاقه في يوم سابق) — يصير الطلب «بانتظار» موافقة الإدارة
  emp_exit_back: function(req){
    var emp = authEmployee_(req), now = nowParts_();
    var all = readExits_();
    var x = all.filter(function(e){ return e.id === String(req.id || "") && e.emp === emp.name; })[0];
    if (!x) throw new Error("الخروج غير موجود");
    if (x.status !== ATT_EXIT.OPEN) {
      if (x.back && validTime_(req.time) === x.back) return { exit: exitPublic_(x), duplicate: true }; // نفس الرجوع أُرسل ثانيةً
      throw new Error("تم تسجيل الرجوع لهذا الخروج من قبل");
    }
    var t = validTime_(req.time) || (x.date === now.date ? now.time : "");
    if (!t) throw new Error("اختر وقت الرجوع");
    if (isFutureTime_(x.date, t, now)) throw new Error(FUTURE_MSG_ + " (الوقت الآن " + attFmt12(now.time) + ")");
    var rec = readMonth_(attMonthKey(x.date)).filter(function(r){ return r.emp === emp.name && r.date === x.date; })[0];
    var err = attExitCheck(rec, all.filter(function(e){ return e.emp === emp.name && e.date === x.date; }), { id: x.id, out: x.out, back: t });
    if (err) throw new Error(err);
    x.back = t; x.dur = attToMin(t) - attToMin(x.out); x.status = ATT_EXIT.PENDING;
    x.real = joinNote_(x.real, "رجوع " + now.date + " " + now.time);
    x.note = joinNote_(x.note, req.note);
    writeExit_(x);
    markDirty_(attMonthKey(x.date));
    return { exit: exitPublic_(x) };
  },

  // إذن خروج بإدخال يدوي (اليوم أو أي يوم سابق): وقت الخروج + وقت الرجوع أو عدد الساعات — بانتظار موافقة الإدارة
  emp_exit_add: function(req){
    var emp = authEmployee_(req), now = nowParts_();
    var date = String(req.date || "");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("اختر التاريخ");
    if (date > now.date) throw new Error("لا يمكن تسجيل خروج ليوم لم يأتِ بعد");
    var a = validTime_(req.out);
    if (!a) throw new Error("اختر وقت الخروج");
    var b = validTime_(req.back);
    if (!b && Number(req.hours) > 0) {
      var m = attToMin(a) + Math.round(Number(req.hours) * 60);
      if (m >= 1440) throw new Error("المدة تتجاوز نهاية اليوم");
      b = attFromMin(m);
    }
    if (!b) throw new Error("اختر وقت الرجوع أو عدد الساعات");
    var rec = readMonth_(attMonthKey(date)).filter(function(r){ return r.emp === emp.name && r.date === date; })[0];
    var all = readExits_();
    var same = all.filter(function(y){ return y.emp === emp.name && y.date === date && y.out === a && y.back === b && y.status !== ATT_EXIT.REJECTED; })[0];
    if (same) return { exit: exitPublic_(same), duplicate: true }; // نفس الإذن اليدوي أُرسل ثانيةً
    var err = attExitCheck(rec, all.filter(function(e){ return e.emp === emp.name && e.date === date; }), { id: "", out: a, back: b });
    if (err) throw new Error(err);
    var x = { id: Utilities.getUuid().slice(0, 8), emp: emp.name, date: date, out: a, back: b, dur: attToMin(b) - attToMin(a),
              note: String(req.note || "").trim().slice(0, 200), status: ATT_EXIT.PENDING,
              real: "طلب " + now.date + " " + now.time, by: "", at: "", source: EXIT_SRC_MANUAL };
    writeExit_(x);
    markDirty_(attMonthKey(date));
    return { exit: exitPublic_(x) };
  },

  // إضافة يوم سابق نسي الموظف تسجيله، أو طلب عطلة — كلاهما بانتظار موافقة الإدارة
  emp_add_day: function(req){
    var emp = authEmployee_(req), rules = getRules_(), now = nowParts_();
    var date = String(req.date || "");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("اختر التاريخ");
    var diffDays = Math.round((attParseDate(date) - attParseDate(now.date)) / 86400000);
    var kind = req.kind === "leave" ? "leave" : "work";
    if (kind === "work" && diffDays > 0) throw new Error("لا يمكن تسجيل حضور ليوم لم يأتِ بعد");
    if (diffDays < -45 || diffDays > 45) throw new Error("التاريخ بعيد جدًا");
    if (!attIsWorkday(date, rules)) throw new Error("هذا اليوم عطلة أسبوعية");
    var reason = String(req.reason || "").trim().slice(0, 200);
    if (!reason) throw new Error("اكتب السبب");
    if (kind === "work" && (isFutureTime_(date, validTime_(req.inTime), now) || isFutureTime_(date, validTime_(req.outTime), now))) throw new Error(FUTURE_MSG_ + " (الوقت الآن " + attFmt12(now.time) + ")");
    var mk = attMonthKey(date);
    var rec = readMonth_(mk).filter(function(r){ return r.emp === emp.name && r.date === date; })[0];
    // انصراف فقط: الحضور مسجّل والموظف نسي الانصراف — يُضاف وقت الانصراف بانتظار موافقة الإدارة
    var part = req.part === "out" || req.part === "in" || req.part === "both" ? req.part : "";
    if (kind === "work" && part === "out") {
      if (diffDays >= 0) throw new Error("انصراف اليوم يُسجَّل من زر «تسجيل الانصراف»");
      if (!rec || !rec.inTime) throw new Error("لا يوجد حضور مسجّل لهذا اليوم — اختر «الحضور والانصراف»");
      if (rec.outTime) {
        if (validTime_(req.outTime) === rec.outTime && /إضافة انصراف ليوم سابق/.test(rec.pending || "")) return { status: ATT_STATUS.PENDING, duplicate: true };
        throw new Error("انصرافك مسجّل لهذا اليوم — استخدم «طلب تعديل الوقت» من السجل");
      }
      var o = validTime_(req.outTime);
      if (!o) throw new Error("اختر وقت الانصراف");
      if (attToMin(o) <= attToMin(rec.inTime)) throw new Error("وقت الانصراف لازم يكون بعد وقت الحضور");
      exitsBeforeOut_(readExits_().filter(function(x){ return x.emp === emp.name && x.date === date; }), o);
      rec.outTime = o; rec.outReal = ""; rec.outDist = ""; rec.outStatus = ATT_STATUS.PENDING; rec.closer = !!req.closer;
      var tag = "إضافة انصراف ليوم سابق (سُجّل يوم " + now.date + " " + now.time + ") — السبب: " + reason;
      rec.pending = rec.pending ? rec.pending + " | " + tag : tag;
      writeRecord_(rec);
      markDirty_(mk);
      return { status: ATT_STATUS.PENDING };
    }
    // نفس الطلب أُرسل ثانيةً (نفس الموظف + نفس اليوم + نفس النوع): نتجاهله ونرجع نجاحًا
    if (rec && kind === "leave" && rec.inStatus === ATT_STATUS.PENDING && /^طلب عطلة/.test(rec.pending || "")) return { status: ATT_STATUS.PENDING, duplicate: true };
    if (rec && kind === "work" && rec.inTime && rec.inTime === validTime_(req.inTime) && /إضافة يوم سابق/.test(rec.pending || "")) return { status: ATT_STATUS.PENDING, duplicate: true };
    if (rec && rec.inTime) throw new Error(rec.outTime || !part ? "يوجد تسجيل لهذا اليوم — استخدم \"طلب تعديل الوقت\" من السجل" : "حضورك مسجّل لهذا اليوم — اختر «الانصراف فقط»");
    if (rec && rec.inStatus === ATT_STATUS.LEAVE) throw new Error("هذا اليوم مسجّل عطلة من قبل");
    if (rec && rec.inStatus === ATT_STATUS.TRIP) throw new Error("هذا اليوم مسجّل سفر عمل");
    if (rec && rec.inStatus === ATT_STATUS.CLOSED) throw new Error("الشركة مغلقة في هذا اليوم");
    rec = rec || { id: Utilities.getUuid().slice(0, 8), date: date, day: attDayName(date), emp: emp.name, points: 0 };
    if (kind === "leave") {
      rec.inStatus = ATT_STATUS.PENDING;
      rec.pending = "طلب عطلة — السبب: " + reason;
    } else {
      var tin = validTime_(req.inTime), tout = part === "in" ? null : validTime_(req.outTime);
      if (!tin) throw new Error("اختر وقت الحضور");
      if (part === "both" && !tout) throw new Error("اختر وقت الانصراف");
      if (tout && attToMin(tout) <= attToMin(tin)) throw new Error("وقت الانصراف لازم يكون بعد وقت الحضور");
      rec.inTime = tin; rec.inReal = ""; rec.inDist = ""; rec.inStatus = ATT_STATUS.PENDING;
      rec.outTime = tout || ""; rec.outReal = ""; rec.outDist = ""; rec.outStatus = tout ? ATT_STATUS.PENDING : "";
      rec.opener = !!req.opener; rec.closer = !!tout && !!req.closer;
      rec.pending = "إضافة يوم سابق (سُجّل يوم " + now.date + " " + now.time + ") — السبب: " + reason;
    }
    rec.note = joinNote_(rec.note && !/سُجّل تلقائيًا/.test(rec.note) ? rec.note : "", "");
    writeRecord_(rec);
    markDirty_(mk);
    return { status: ATT_STATUS.PENDING };
  },

  // طلب سفر عمل لفترة (من تاريخ إلى تاريخ) — بانتظار موافقة الإدارة، وكل أيام الطلب تُعتمد أو تُرفض معًا
  emp_trip: function(req){
    var emp = authEmployee_(req), rules = getRules_(), now = nowParts_();
    var reason = String(req.reason || "").trim().slice(0, 200);
    if (!reason) throw new Error("اكتب الوجهة أو سبب السفر");
    var days = rangeDays_(req.from, req.to, rules, now, -45, 90);
    // رقم المجموعة يُشتق من محتوى الطلب نفسه، فإعادة إرساله تنتج الوسم نفسه ويُتجاهل بدل أن يُكتب من جديد
    var gid = hash4_([emp.name, req.from, req.to, reason].join("|"));
    var tag = "طلب سفر عمل #" + gid + " (" + req.from + " → " + req.to + ") — " + reason;
    var same = 0;
    var res = writeRange_(days, [emp], function(rec){
      if (rec.pending === tag) { same++; return false; }
      if (rec.inTime || rec.inStatus === ATT_STATUS.LEAVE || rec.inStatus === ATT_STATUS.TRIP || rec.inStatus === ATT_STATUS.CLOSED) return false;
      rec.inStatus = ATT_STATUS.PENDING; rec.pending = tag; return true;
    });
    if (!res.done && same) return { status: ATT_STATUS.PENDING, days: 0, skipped: [], duplicate: true };
    if (!res.done) throw new Error("لا توجد أيام عمل متاحة في هذه الفترة" + (res.skipped.length ? " (" + res.skipped.join("، ") + ")" : ""));
    return { status: ATT_STATUS.PENDING, days: res.done, skipped: res.skipped };
  },

  // طلب تعديل وقت سابق — يبقى الوقت الأصلي حتى توافق الإدارة
  emp_edit: function(req){
    var emp = authEmployee_(req);
    var t = validTime_(req.time); if (!t) throw new Error("الوقت غير صحيح");
    var reason = String(req.reason || "").slice(0, 200);
    if (!reason) throw new Error("اكتب سبب التعديل");
    var mk = String(req.date).slice(0, 7);
    var rec = readMonth_(mk).filter(function(r){ return r.id === req.id && r.emp === emp.name; })[0];
    if (!rec) throw new Error("السجل غير موجود");
    var field = req.field === "out" ? "out" : "in";
    var label = field === "in" ? "الحضور" : "الانصراف";
    if (isFutureTime_(rec.date, t, nowParts_())) throw new Error(FUTURE_MSG_);
    var tag = "تعديل " + label + " إلى " + t + " — السبب: " + reason;
    // طلب مماثل معلّق (نفس الحقل ونفس الوقت): لا نكرره، ونُعلم الموظف صراحةً ليعرف أن لا حاجة لطلب جديد
    if (String(rec.pending || "").indexOf("تعديل " + label + " إلى " + t) !== -1) return { status: ATT_STATUS.PENDING, duplicate: true, field: field, time: t };
    rec.pending = rec.pending ? rec.pending + " | " + tag : tag;
    rec[field + "Status"] = ATT_STATUS.PENDING;
    writeRecord_(rec);
    markDirty_(mk);
    return { status: ATT_STATUS.PENDING };
  },

  // ---------------- الإدارة ----------------
  admin_month: function(req){
    var who = authAdmin_(req);
    var mk = req.month || nowParts_().date.slice(0, 7);
    if (isDirty_(mk)) recalcMonth_(mk);
    var rules = getRules_();
    // «الإدارة» خارج كل تقارير الحضور والغياب والخصومات حتى لو وُجدت لهم سجلات قديمة
    var mgmt = {};
    getEmployees_().forEach(function(x){ if (!x.counted) mgmt[x.name] = true; });
    var allExits = readExits_().filter(function(x){ return !mgmt[x.emp]; });
    var monthExits = allExits.filter(function(x){ return attMonthKey(x.date) === mk; });
    var nowP = nowParts_();
    var allCl = readClosures_().filter(function(c){ return !mgmt[c.emp]; });
    var monthCl = monthClosures_(mk, allCl);
    var res = attComputeMonth(readMonth_(mk), rules, monthExits, monthCl);
    var devs = getDevices_();
    var recs = res.records.filter(function(r){ return !mgmt[r.emp]; });
    var summ = {}; Object.keys(res.summary || {}).forEach(function(k){ if (!mgmt[k]) summ[k] = res.summary[k]; });
    return { month: mk, records: recs, summary: summ, rules: rules, canEditRoles: inHashes_(ROLE_EDITOR_HASHES, who),
             exits: monthExits.map(exitPublic_),
             // الإغلاق المبكر: طلبات الشهر، والمعلّقة من كل الأشهر (الأقدم أولًا، وعليها علامة «متأخر» بعد نهاية يوم العمل التالي)
             closures: monthCl.map(function(c){ return closurePublic_(c, nowP.date, rules); }),
             closuresPending: allCl.filter(function(c){ return c.status === ATT_CLOSE.PENDING; })
               .sort(function(a, b){ return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; })
               .map(function(c){ return closurePublic_(c, nowP.date, rules); }),
             monthComplete: res.monthComplete, pendingClosures: res.pendingClosures,
             canDecideClose: true, proxyApprover: inHashes_(STAFF_HASHES, who),
             // أذونات الخروج المعلّقة والمفتوحة من كل الأشهر (الإدخال اليدوي بلا حد زمني للخلف)
             exitsPending: allExits.filter(function(x){ return x.status === ATT_EXIT.PENDING || x.status === ATT_EXIT.OPEN; }).map(exitPublic_),
             employees: getEmployees_().map(function(x){
               return { id: x.id, name: x.name, hours: x.hours, active: x.active, role: x.role, counted: x.counted,
                        device: devs.some(function(d){ return String(d.empId) === String(x.id) && d.status === DEV_OK; }) }; }),
             dayFlags: res.dayFlags,
             months: listMonths_(), now: nowParts_(),
             deviceRequests: devs.filter(devPending_).map(function(d){
               var cur = devs.filter(function(x){ return x.deviceId === d.deviceId && x.status === DEV_OK; })[0];
               return { deviceId: d.deviceId, empId: d.empId, name: d.name, current: cur ? cur.name : "", reason: d.reason, at: d.at, code: devCode_(d.deviceId) };
             }),
             log: readLog_(60) };
  },

  // إلغاء ربط هاتف الموظف (عند تغيير هاتفه) — بعدها يسجّل من هاتفه الجديد مباشرة
  admin_device_reset: function(req){
    var who = authAdmin_(req);
    var emp = getEmployees_().filter(function(x){ return String(x.id) === String(req.empId); })[0];
    if (!emp) throw new Error("الموظف غير موجود");
    var n = 0;
    getDevices_().filter(function(d){ return String(d.empId) === String(emp.id) && (d.status === DEV_OK || d.status === DEV_PENDING); })
      .forEach(function(d){ setDeviceStatus_(d.row, DEV_OLD, who); n++; });
    log_(who, "إلغاء ربط هاتف", emp.name, n ? "يمكنه التسجيل من هاتف جديد" : "لم يكن له هاتف مسجّل", "");
    return { ok: true };
  },

  admin_device_decide: function(req){
    var who = authAdmin_(req);
    var devs = getDevices_();
    var d = devs.filter(function(x){ return x.deviceId === req.deviceId && String(x.empId) === String(req.empId) && x.status === DEV_PENDING; })[0];
    if (!d) throw new Error("الطلب غير موجود أو تمت معالجته");
    if (devExpired_(d)) throw new Error("انتهت صلاحية الطلب (24 ساعة) — يعيد الموظف إرساله");
    var cur = devs.filter(function(x){ return x.deviceId === d.deviceId && x.status === DEV_OK; })[0];
    if (req.decision === "approve") {
      // الاسم الواحد لا يصير له هاتفان (سواء تسجيل أول أو تغيير اسم)
      if (devs.some(function(x){ return String(x.empId) === String(d.empId) && x.status === DEV_OK && x.deviceId !== d.deviceId; }))
        throw new Error("هذا الاسم مربوط بهاتف آخر — ألغِ ربطه من «الموظفون» ثم يعيد الموظف طلبه");
      devs.filter(function(x){ return x.deviceId === d.deviceId && x.status === DEV_OK; }).forEach(function(x){ setDeviceStatus_(x.row, DEV_OLD, who); });
      setDeviceStatus_(d.row, DEV_OK, who);
      log_(who, "موافقة على تغيير اسم الهاتف", cur ? cur.name : "هاتف جديد", d.name, d.reason);
    } else {
      setDeviceStatus_(d.row, DEV_REJECTED, who);
      log_(who, "رفض تغيير اسم الهاتف", cur ? cur.name : "هاتف جديد", d.name + " (مرفوض)", d.reason);
    }
    return { ok: true };
  },

  // قرار الإدارة على سجل: approve | reject | excuse | absent_excused | absent | stay_points | stay_no
  admin_decide: function(req){
    var who = authAdmin_(req);
    var mk = String(req.month);
    var rec = readMonth_(mk).filter(function(r){ return r.id === req.id; })[0];
    if (!rec) throw new Error("السجل غير موجود");
    var before = describe_(rec), rules = getRules_(), d = req.decision;
    var snap = JSON.stringify(rec); // لقطة قبل القرار: لو لم يتغير السجل بعده فالقرار مكرر ولا يُكتب شيء ولا يُسجَّل
    if (attIsTripRequest(rec) && (d === "approve" || d === "reject")) {
      var gid = attTripGroup(rec), txt = String(rec.pending), today = nowParts_().date;
      var rng = txt.match(/\((\d{4}-\d{2}-\d{2}) → (\d{4}-\d{2}-\d{2})\)/);
      var months = rng ? monthsBetween_(rng[1], rng[2]) : [mk];
      var why = txt.replace(/^طلب سفر عمل #\w+ /, ""), n = 0;
      months.forEach(function(m){
        var touched = false;
        readMonth_(m).forEach(function(x){
          if (x.emp !== rec.emp || !attIsTripRequest(x) || attTripGroup(x) !== gid) return;
          if (d === "approve") { x.inStatus = ATT_STATUS.TRIP; x.note = joinNote_(x.note, "سفر عمل " + why); }
          else { x.inStatus = attParseDate(x.date) < attParseDate(today) ? ATT_STATUS.ABSENT : ""; x.note = joinNote_(x.note, "رُفض طلب سفر العمل"); }
          x.pending = ""; writeRecord_(x); n++; touched = true;
        });
        if (touched) recalcMonth_(m);
      });
      log_(who, d === "approve" ? "موافقة على سفر عمل" : "رفض سفر عمل", rec.emp + " — " + n + " أيام", why, req.note || "");
      return { ok: true, days: n };
    }
    if (attIsLeaveRequest(rec) && (d === "approve" || d === "reject")) {
      var why = String(rec.pending).replace(/^طلب عطلة — /, "");
      if (d === "approve") { rec.inStatus = ATT_STATUS.LEAVE; rec.note = joinNote_(rec.note, "عطلة — " + why); }
      else { rec.inStatus = attParseDate(rec.date) < attParseDate(nowParts_().date) ? ATT_STATUS.ABSENT : ""; rec.note = joinNote_(rec.note, "رُفض طلب العطلة — " + why); }
      rec.pending = "";
      writeRecord_(rec);
      recalcMonth_(mk);
      log_(who, d === "approve" ? "موافقة على عطلة" : "رفض عطلة", rec.emp + " — " + rec.date, why, req.note || "");
      return { ok: true };
    }
    if (d === "approve" || d === "excuse") {
      // تطبيق تعديلات الوقت المطلوبة (إن وجدت) ثم اعتماد السجل
      String(rec.pending || "").split(" | ").forEach(function(p){
        var m = p.match(/تعديل (الحضور|الانصراف) إلى (\d{2}:\d{2})/);
        if (m) { if (m[1] === "الحضور") rec.inTime = m[2]; else rec.outTime = m[2]; }
      });
      if (rec.inTime) rec.inStatus = ATT_STATUS.OK;
      if (rec.outTime) rec.outStatus = ATT_STATUS.OK;
      if (d === "excuse") rec.excuse = true;
      rec.pending = "";
    } else if (d === "reject") {
      // رفض الطلب المعلّق: لو كان تعديل وقت نرجع للوقت الأصلي، ولو كان تسجيلًا خارج النطاق يُرفض الحضور
      // رفض إضافة انصراف ليوم سابق: يرجع اليوم بلا انصراف كما كان
      if (/إضافة انصراف ليوم سابق/.test(rec.pending || "")) {
        rec.outTime = ""; rec.outReal = ""; rec.outDist = ""; rec.outStatus = ""; rec.closer = false;
        rec.note = joinNote_(rec.note, "رُفض طلب إضافة الانصراف");
      }
      var editOnly = /^(تعديل [^|]+)( \| تعديل [^|]+)*$/.test(rec.pending || "");
      if (editOnly) { rec.inStatus = rec.inTime ? ATT_STATUS.OK : rec.inStatus; if (rec.outTime) rec.outStatus = ATT_STATUS.OK; }
      else { if (rec.inStatus === ATT_STATUS.PENDING) rec.inStatus = ATT_STATUS.REJECTED; if (rec.outStatus === ATT_STATUS.PENDING) rec.outStatus = ATT_STATUS.REJECTED; }
      rec.pending = "";
    } else if (d === "absent_excused" || d === "absent") {
      // بعد قرار الإدارة يخرج اليوم من قائمة «بانتظار الموافقة» (كانت «بدون عذر» تبقيه فيها)
      rec.inStatus = d === "absent" ? ATT_STATUS.ABSENT : ATT_STATUS.ABSENT_EXCUSED; rec.pending = "";
      rec.note = String(rec.note || "").replace("سُجّل تلقائيًا", "راجعته الإدارة");
    }
    else if (d === "stay_points") {
      if (rec.stay === "تمت الموافقة على النقاط") return { ok: true, duplicate: true }; // النقاط مُنحت من قبل — لا تُمنح مرتين
      rec.points = (Number(rec.points) || 0) + rules.points_per_stay; rec.stay = "تمت الموافقة على النقاط";
    }
    else if (d === "stay_no") { rec.stay = "رُفض طلب النقاط"; }
    else throw new Error("قرار غير معروف");
    if (JSON.stringify(rec) === snap) return { ok: true, duplicate: true };
    writeRecord_(rec);
    recalcMonth_(mk);
    log_(who, decisionLabel_(d), rec.emp + " — " + rec.date + ": " + before, describe_(rec), req.note || "");
    return { ok: true };
  },

  // قرار الإدارة على إذن خروج: approve | reject (كل الحالات تحتاج موافقة، بما فيها طلبات الأدمن نفسه)
  admin_exit_decide: function(req){
    var who = authAdmin_(req), now = nowParts_();
    var x = readExits_().filter(function(e){ return e.id === String(req.id || ""); })[0];
    if (!x) throw new Error("الطلب غير موجود");
    if (x.status === ATT_EXIT.OPEN) throw new Error("الخروج مفتوح — لم يسجّل الموظف رجوعه بعد، ولا يُحسب شيء حتى يُغلق");
    if (req.decision !== "approve" && req.decision !== "reject") throw new Error("قرار غير معروف");
    var ok = req.decision === "approve";
    // القرار نفسه نُفِّذ من قبل (ضغطتان): نجاح بلا كتابة ولا سجل مكرر
    if (x.status === (ok ? ATT_EXIT.OK : ATT_EXIT.REJECTED)) return { ok: true, duplicate: true };
    if (x.status !== ATT_EXIT.PENDING) throw new Error("تمت معالجة هذا الطلب من قبل (" + x.status + ")");
    x.status = ok ? ATT_EXIT.OK : ATT_EXIT.REJECTED; x.by = who; x.at = now.date + " " + now.time;
    writeExit_(x);
    recalcMonth_(attMonthKey(x.date));
    log_(who, ok ? "موافقة على خروج مؤقت" : "رفض خروج مؤقت", x.emp + " — " + x.date + ": " + x.out + " → " + x.back + " (" + x.dur + " د، " + x.source + ")",
         ok ? "بعذر — يُنقص الساعات المطلوبة" : "يُحسب نقص ساعات", x.note || "");
    return { ok: true };
  },

  // قرار الإدارة على إغلاق مبكر: approve | reject (الرفض يتطلب سببًا قصيرًا يظهر للموظف).
  // كل حسابات الإدارة (ADMIN_HASHES) تعتمد وترفض. إذا اعتمد حساب STAFF_HASHES (إسلام) فعليه تحديد «وافق من الإدارة» و«الوسيلة»
  // ويُحفظان ويظهر وسم «اعتُمد نيابةً عن الإدارة». رفضه بسبب قصير فقط. اعتماد عبد الوهاب/عبد المنعم لا يحتاج الحقلين.
  admin_close_decide: function(req){
    var who = authAdmin_(req), now = nowParts_(), rules = getRules_();
    var c = readClosures_().filter(function(x){ return x.id === String(req.id || ""); })[0];
    if (!c) throw new Error("الطلب غير موجود");
    if (req.decision !== "approve" && req.decision !== "reject") throw new Error("قرار غير معروف");
    var ok = req.decision === "approve";
    var reason = String(req.reason || "").trim().slice(0, 200);
    if (!ok && !reason) throw new Error("اكتب سبب الرفض — يظهر للموظف");
    var proxy = "", via = "";
    if (ok && inHashes_(STAFF_HASHES, who)) {
      proxy = String(req.proxy || "").trim(); via = String(req.via || "").trim();
      if (CLOSE_PROXY_NAMES.indexOf(proxy) === -1) throw new Error("حدّد من وافق من الإدارة (" + CLOSE_PROXY_NAMES.join(" / ") + ")");
      if (CLOSE_VIA.indexOf(via) === -1) throw new Error("حدّد وسيلة الموافقة (" + CLOSE_VIA.join(" / ") + ")");
    }
    // القرار نفسه نُفِّذ من قبل (ضغطتان): نجاح بلا كتابة ولا سجل مكرر
    if (c.status === (ok ? ATT_CLOSE.OK : ATT_CLOSE.REJECTED)) return { ok: true, duplicate: true };
    if (c.status !== ATT_CLOSE.PENDING) throw new Error("تمت معالجة هذا الطلب من قبل (" + c.status + ")");
    if (ok) {
      // لا يُعتمد إغلاق ليوم فيه إغلاق معتمد آخر
      var other = readClosures_().filter(function(x){ return x.id !== c.id && x.date === c.date && x.status === ATT_CLOSE.OK; })[0];
      if (other) throw new Error("يوجد إغلاق معتمد لهذا اليوم من " + other.emp + " (" + attFmt12(other.time) + ")");
    }
    c.status = ok ? ATT_CLOSE.OK : ATT_CLOSE.REJECTED; c.reason = ok ? "" : reason; c.proxy = proxy; c.via = via; c.by = who; c.at = now.date + " " + now.time;
    writeClosure_(c);
    recalcMonth_(attMonthKey(c.date)); // يُعاد حساب اليوم والشهر فورًا
    log_(who, ok ? "موافقة على إغلاق مبكر" : "رفض إغلاق مبكر", c.emp + " — " + c.date + ": إغلاق " + c.time + (proxy ? " (نيابةً عن الإدارة — وافق: " + proxy + "، " + via + ")" : ""),
         ok ? "بعذر — المطلوب حتى وقت الإغلاق لكل من بقي" : "يُحسب النقص بلا عذر", ok ? (c.note || "") : reason);
    return { ok: true };
  },

  // تعديل مباشر من الإدارة: مسؤول الفتح / العذر / النقاط / الملاحظة
  admin_update: function(req){
    var who = authAdmin_(req);
    var mk = String(req.month);
    var rec = readMonth_(mk).filter(function(r){ return r.id === req.id; })[0];
    if (!rec) throw new Error("السجل غير موجود");
    var f = req.fields || {}, changes = [];
    ["opener","closer","excuse","allowance"].forEach(function(k){
      if (k in f && !!f[k] !== !!rec[k]) { changes.push(fieldLabel_(k) + ": " + yn_(rec[k]) + " ← " + yn_(f[k])); rec[k] = !!f[k]; }
    });
    if ("points" in f && Number(f.points) !== (Number(rec.points) || 0)) { changes.push("النقاط: " + (Number(rec.points) || 0) + " ← " + Number(f.points)); rec.points = Number(f.points); }
    if ("note" in f && String(f.note) !== String(rec.note || "")) { changes.push("ملاحظة: " + String(f.note)); rec.note = String(f.note).slice(0, 300); }
    if (!changes.length) return { ok: true };
    writeRecord_(rec);
    recalcMonth_(mk);
    log_(who, "تعديل سجل", rec.emp + " — " + rec.date, changes.join("، "), "");
    return { ok: true };
  },

  // سفر عمل تضيفه الإدارة مباشرة لموظف (معتمد بدون طلب)
  admin_trip_add: function(req){
    var who = authAdmin_(req), rules = getRules_(), now = nowParts_();
    var emp = getEmployees_().filter(function(x){ return String(x.id) === String(req.empId); })[0];
    if (!emp) throw new Error("اختر الموظف");
    if (!emp.counted) throw new Error("هذا الحساب لا يخضع للحضور");
    var reason = String(req.reason || "").trim().slice(0, 200);
    if (!reason) throw new Error("اكتب الوجهة أو سبب السفر");
    var days = rangeDays_(req.from, req.to, rules, now, -60, 120);
    var tripNote = joinNote_("", "سفر عمل (" + req.from + " → " + req.to + ") — " + reason + " — أضافته الإدارة"), same = 0;
    var res = writeRange_(days, [emp], function(rec){
      if (rec.inStatus === ATT_STATUS.TRIP && rec.note === tripNote) { same++; return false; } // مضاف مسبقًا بالنص نفسه
      if (rec.inTime || rec.inStatus === ATT_STATUS.CLOSED) return false;
      rec.inStatus = ATT_STATUS.TRIP; rec.pending = ""; rec.note = tripNote;
      return true;
    });
    if (!res.done && same) return { days: 0, skipped: [], duplicate: true };
    log_(who, "إضافة سفر عمل", emp.name + " — " + req.from + " → " + req.to, res.done + " أيام" + (res.skipped.length ? " (لم يُغيَّر: " + res.skipped.join("، ") + ")" : ""), reason);
    return { days: res.done, skipped: res.skipped };
  },

  // إغلاق الشركة لكل الموظفين لفترة (مناسبة أو ظرف) — لا يُحسب غيابًا ولا عطلة ولا خصمًا
  admin_closure: function(req){
    var who = authAdmin_(req), rules = getRules_(), now = nowParts_();
    var reason = String(req.reason || "").trim().slice(0, 200);
    if (!reason) throw new Error("اكتب سبب الإغلاق");
    var days = rangeDays_(req.from, req.to, rules, now, -60, 120);
    var emps = getEmployees_().filter(function(e){ return e.active && e.counted; });
    var closeNote = "إغلاق الشركة — " + reason, same = 0;
    var res = writeRange_(days, emps, function(rec){
      if (rec.inStatus === ATT_STATUS.CLOSED && rec.note === closeNote) { same++; return false; } // مغلق مسبقًا بالسبب نفسه
      if (rec.inTime) return false;
      rec.inStatus = ATT_STATUS.CLOSED; rec.pending = ""; rec.note = closeNote;
      return true;
    });
    // الطلب نفسه أُرسل ثانيةً: لا سجل مكرر في «سجل التعديلات» ولا بريد مكرر للإدارة
    if (!res.done && same) return { days: days.length, skipped: [], duplicate: true };
    log_(who, "إغلاق الشركة", req.from + " → " + req.to + " (" + days.length + " أيام عمل)", reason, res.skipped.length ? "حضر فعلًا: " + res.skipped.join("، ") : "");
    notifyAdmins_(who, "إغلاق الشركة", "إغلاق الشركة من " + req.from + " إلى " + req.to + "\nالسبب: " + reason);
    return { days: days.length, skipped: res.skipped };
  },

  // إلغاء إغلاق الشركة (أو سفر عمل) ليوم أو فترة — تعود الأيام فارغة
  admin_closure_cancel: function(req){
    var who = authAdmin_(req), rules = getRules_(), now = nowParts_();
    var status = req.kind === "trip" ? ATT_STATUS.TRIP : ATT_STATUS.CLOSED;
    var days = rangeDays_(req.from, req.to || req.from, rules, now, -120, 365);
    var n = 0;
    monthsBetween_(days[0], days[days.length - 1]).forEach(function(m){
      var touched = false;
      readMonth_(m).forEach(function(x){
        if (days.indexOf(x.date) === -1 || x.inStatus !== status) return;
        if (req.emp && x.emp !== req.emp) return;
        x.inStatus = ""; x.note = joinNote_(x.note, "أُلغي " + status); writeRecord_(x); n++; touched = true;
      });
      if (touched) recalcMonth_(m);
    });
    log_(who, "إلغاء " + status, (req.emp ? req.emp + " — " : "") + req.from + (req.to && req.to !== req.from ? " → " + req.to : ""), n + " سجلات", "");
    return { changed: n };
  },

  admin_rules_save: function(req){
    var who = authAdmin_(req);
    var old = getRules_(), next = req.rules || {}, changes = [];
    var sh = sheet_(SH_RULES), vals = sh.getDataRange().getValues();
    Object.keys(ATT_DEFAULT_RULES).forEach(function(k){
      if (!(k in next)) return;
      var nv = String(next[k]).trim();
      if (String(old[k]) === nv) return;
      changes.push({ k: k, o: String(old[k]), n: nv });
      for (var i = 1; i < vals.length; i++) if (vals[i][0] === k) { sh.getRange(i + 1, 2).setValue(nv); return; }
      sh.appendRow([k, nv, ATT_RULE_LABELS[k] || ""]);
    });
    if (!changes.length) return { changed: 0 };
    bust_();
    changes.forEach(function(c){ log_(who, "تعديل قاعدة", (ATT_RULE_LABELS[c.k] || c.k) + ": " + c.o, c.n, req.note || ""); });
    // كل الأشهر المفتوحة تُعاد حسبتها بالقواعد الجديدة؟ لا — فقط الشهر الحالي، حتى لا تتغير أشهر مقفلة
    recalcMonth_(nowParts_().date.slice(0, 7));
    notifyAdmins_(who, "تعديل قواعد الحضور", changes.map(function(c){
      return "• " + (ATT_RULE_LABELS[c.k] || c.k) + ": " + c.o + " ← " + c.n; }).join("\n"));
    return { changed: changes.length };
  },

  admin_log: function(req){
    authAdmin_(req);
    return readLog_(200);
  },

  admin_employees_save: function(req){
    var who = authAdmin_(req);
    var list = req.employees || [], sh = sheet_(SH_EMP), cur = getEmployees_();
    var canRoles = inHashes_(ROLE_EDITOR_HASHES, who);
    // تحقق مسبق من كل التغييرات في الدور قبل أي كتابة، حتى لا يُحفظ نصف الطلب
    list.forEach(function(e){
      if (e.role === undefined || e.role === null || e.role === "") return;
      var r = String(e.role).trim();
      if (r !== ROLE_ADMIN && r !== ROLE_MGMT && r !== ROLE_STAFF) throw new Error("دور غير صالح");
      var m = matchEmp_(cur, e);
      if (m.ambiguous) throw new Error("رقم الموظف " + e.id + " مكرر في ورقة «الموظفون» — أصلح الرقم أولًا ثم احفظ");
      var old = m.ex;
      var oldRole = old ? old.role : ROLE_STAFF;
      if (r !== oldRole && !canRoles) throw new Error("تعديل الدور للأدمن فقط");
    });
    list.forEach(function(e){
      var name = String(e.name || "").trim(); if (!name) return;
      var mt = matchEmp_(cur, e);
      if (mt.ambiguous) throw new Error("رقم الموظف " + e.id + " مكرر في ورقة «الموظفون» — أصلح الرقم أولًا ثم احفظ");
      var ex = mt.ex;
      var newRole = (e.role === undefined || e.role === null || e.role === "") ? null : String(e.role).trim();
      if (ex) {
        var row = ex.row;
        if (newRole && newRole !== ex.role) { sh.getRange(row, 5).setValue(newRole); log_(who, "تعديل الدور", name + ": " + ex.role, newRole, ""); }
        if (ex.name !== name) { log_(who, "تعديل موظف", ex.name, name, ""); sh.getRange(row, 2).setValue(name); }
        var nh = Number(e.hours) > 0 ? Number(e.hours) : "";
        if (String(nh) !== String(ex.hours)) { sh.getRange(row, 3).setValue(nh); log_(who, "تعديل ساعات العمل", name + ": " + (ex.hours || "الافتراضي"), nh || "الافتراضي", ""); }
        if (!!e.active !== ex.active) { sh.getRange(row, 4).setValue(e.active ? "نشط" : "موقوف"); log_(who, e.active ? "تفعيل موظف" : "إيقاف موظف", name, "", ""); }
      } else {
        // لا يُضاف موظف باسم موجود أصلًا (ضغطتان على «حفظ»): نفس الاسم = نفس الموظف
        var key = name.replace(/\s+/g, " ").toLowerCase();
        if (cur.some(function(c){ return String(c.name).replace(/\s+/g, " ").toLowerCase() === key; })) return;
        var id = cur.reduce(function(m, c){ return Math.max(m, Number(c.id) || 0); }, 0) + 1;
        sh.appendRow([id, name, Number(e.hours) > 0 ? Number(e.hours) : "", "نشط", newRole || ROLE_STAFF]);
        cur.push({ row: sh.getLastRow(), id: id, name: name, hours: "", active: true, role: normRole_(newRole), counted: normRole_(newRole) !== ROLE_MGMT });
        log_(who, "إضافة موظف", "", name, "");
      }
    });
    bust_();
    return { ok: true };
  }
};

// مطابقة الموظف المرسَل من الواجهة بصفّه في الورقة: بالرقم والاسم معًا.
// لو تكرّر الرقم في الورقة (خطأ قديم) لا نخمّن: المطابقة تتم بالاسم، وإن تعذّرت (مثل تغيير اسم) نرجع ambiguous
// بدل أن نكتب فوق صفّ موظف آخر. ورقم غير مكرر يُطابَق بالرقم وحده كما كان (يسمح بتغيير الاسم).
function matchEmp_(cur, e){
  var nm = String(e.name || "").replace(/\s+/g, " ").trim().toLowerCase();
  var byId = cur.filter(function(c){ return String(c.id) === String(e.id); });
  var exact = byId.filter(function(c){ return String(c.name).replace(/\s+/g, " ").trim().toLowerCase() === nm; })[0];
  if (exact) return { ex: exact, ambiguous: false };
  if (byId.length === 1) return { ex: byId[0], ambiguous: false };
  return { ex: null, ambiguous: byId.length > 1 };
}

// ---------------------------------------------------------------------
// التحقق من الهوية
// ---------------------------------------------------------------------
function authEmployee_(req){
  var dev = getDevices_().filter(function(d){ return d.deviceId === String(req.deviceId || "") && d.status === DEV_OK; })[0];
  if (!dev) throw new Error("هذا الهاتف غير مسجّل — اختر اسمك");
  var emp = getEmployees_().filter(function(x){ return String(x.id) === String(dev.empId) && x.active; })[0];
  if (!emp) throw new Error("الموظف موقوف — تواصل مع الإدارة");
  if (!emp.counted) throw new Error("هذا الحساب لا يخضع للحضور");
  return emp;
}

// يتحقق من دخول الإدارة عبر Firebase (نفس حسابات الإدارة العامة بالموقع)
function authAdmin_(req){
  if (!req.idToken) throw new Error("لازم تسجيل دخول الإدارة");
  var cache = CacheService.getScriptCache();
  var ck = "tok_" + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, req.idToken)).slice(0, 40);
  var email = cache.get(ck);
  if (!email) {
    var res = UrlFetchApp.fetch("https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=" + FIREBASE_API_KEY, {
      method: "post", contentType: "application/json", payload: JSON.stringify({ idToken: req.idToken }), muteHttpExceptions: true });
    var body = JSON.parse(res.getContentText() || "{}");
    email = body.users && body.users[0] && String(body.users[0].email || "").toLowerCase();
    if (!email) throw new Error("انتهت جلسة الإدارة — سجّل دخولك من جديد");
    cache.put(ck, email, 300);
  }
  if (!inHashes_(ADMIN_HASHES, email)) throw new Error("هذا الحساب غير مسموح له");
  try { rememberAdmin_(email); } catch (e) {}
  return email;
}

// ---------------------------------------------------------------------
// الشيت
// ---------------------------------------------------------------------
function ss_(){ return SpreadsheetApp.getActiveSpreadsheet(); }
function sheet_(name){ var s = ss_().getSheetByName(name); if (!s) { setup(); s = ss_().getSheetByName(name); } return s; }

// ذاكرة مؤقتة لتسريع الرد: القراءة من الشيت مرة كل 5 دقائق أو عند أي تعديل
var MEMO_ = {};
function cached_(key, fn){
  if (MEMO_[key]) return MEMO_[key];
  var c = CacheService.getScriptCache(), hit = c.get(key);
  if (hit) { MEMO_[key] = JSON.parse(hit); return MEMO_[key]; }
  var v = fn(); MEMO_[key] = v;
  try { c.put(key, JSON.stringify(v), 300); } catch (e) {}
  return v;
}
function bust_(){ MEMO_ = {}; CacheService.getScriptCache().removeAll(["c_emp", "c_rules", "c_dev"]); }

function getEmployees_(){ return cached_("c_emp", readEmployees_); }
function readEmployees_(){
  var vals = sheet_(SH_EMP).getDataRange().getValues();
  var out = [];
  for (var i = 1; i < vals.length; i++) if (vals[i][1])
    out.push({ row: i + 1, id: vals[i][0], name: String(vals[i][1]).trim(), hours: Number(vals[i][2]) || "", active: vals[i][3] !== "موقوف",
               role: normRole_(vals[i][4]), counted: normRole_(vals[i][4]) !== ROLE_MGMT });
  return out;
}
function getRules_(){
  var hours = {};
  getEmployees_().forEach(function(e){ if (Number(e.hours) > 0) hours[e.name] = Number(e.hours); });
  var r = attMergeRules(cached_("c_rules", function(){
    var vals = sheet_(SH_RULES).getDataRange().getValues(), r = {};
    for (var i = 1; i < vals.length; i++) if (vals[i][0]) r[vals[i][0]] = vals[i][1] instanceof Date ? fmtTime_(vals[i][1]) : vals[i][1];
    return r;
  }));
  r.emp_hours = hours;
  return r;
}

// الأجهزة: كل هاتف مربوط باسم موظف
function getDevices_(){
  return cached_("c_dev", function(){
    var sh = sheet_(SH_DEV), last = sh.getLastRow();
    if (last < 2) return [];
    return sh.getRange(2, 1, last - 1, 7).getValues().map(function(r, i){
      return { row: i + 2, deviceId: String(r[0]), empId: r[1], name: r[2], status: r[3], reason: r[4], at: fmtDateTime_(r[5]), ts: r[5] instanceof Date ? r[5].getTime() : 0, by: r[6] };
    }).filter(function(d){ return d.deviceId; });
  });
}
function addDevice_(deviceId, emp, status, reason){
  sheet_(SH_DEV).appendRow([deviceId, emp.id, emp.name, status, reason || "", new Date(), ""]);
  bust_();
}
function setDeviceStatus_(row, status, who){
  sheet_(SH_DEV).getRange(row, 4).setValue(status);
  if (who) sheet_(SH_DEV).getRange(row, 7).setValue(who);
  bust_();
}
function readLog_(n){
  var sh = sheet_(SH_LOG), last = sh.getLastRow();
  if (last < 2) return [];
  var from = Math.max(2, last - n + 1);
  return sh.getRange(from, 1, last - from + 1, 6).getValues().reverse().map(function(r){
    return { at: fmtDateTime_(r[0]), by: r[1], type: r[2], old: r[3], val: r[4], note: r[5] }; });
}
function publicRules_(r){
  return { work_start: r.work_start, work_end: r.work_end, prompt_from: r.prompt_from, workdays: r.workdays,
           radius_m: r.radius_m, shop_lat: r.shop_lat, shop_lng: r.shop_lng, allowance_max: r.allowance_max, grace_min: r.grace_min,
           shift_hours: r.shift_hours, emp_hours: r.emp_hours };
}

function monthSheet_(mk, create){
  var title = attMonthTitle(mk), sh = ss_().getSheetByName(title);
  if (!sh && create) {
    sh = ss_().insertSheet(title, 0);
    sh.setRightToLeft(true);
    sh.getRange(1, 1, 1, COLS.length).setValues([COLS]).setFontWeight("bold").setBackground("#1F3A5F").setFontColor("#FFFFFF");
    sh.setFrozenRows(1);
    sh.hideColumns(1);
    sh.getRange("B:B").setNumberFormat("@");
    sh.getRange("E:F").setNumberFormat("@"); sh.getRange("I:J").setNumberFormat("@");
  }
  return sh;
}
// ترقية ورقة شهر أُنشئت بالأعمدة القديمة (قبل إضافة ساعات العمل)
function ensureCols_(sh){
  var col = KEYS.indexOf("closer") + 1;
  if (sh.getRange(1, col).getValue() === COLS[col - 1]) return;
  sh.getRange(1, col, sh.getMaxRows(), 30).clearContent();
  sh.getRange(1, 1, 1, COLS.length).setValues([COLS]).setFontWeight("bold").setBackground("#1F3A5F").setFontColor("#FFFFFF");
}
function readMonth_(mk){
  var sh = monthSheet_(mk, false); if (!sh) return [];
  ensureCols_(sh);
  var last = sh.getLastRow(); if (last < 2) return [];
  var rng = sh.getRange(2, 1, last - 1, COLS.length);
  var vals = rng.getValues(), disp = rng.getDisplayValues();
  var TIME_KEYS = ["inTime","inReal","outTime","outReal"];
  return vals.map(function(r, ri){
    if (!r[0]) return null;
    var o = {}; KEYS.forEach(function(k, i){ o[k] = r[i]; });
    o.date = o.date instanceof Date ? Utilities.formatDate(o.date, TZ, "yyyy-MM-dd") : String(o.date);
    // الأوقات تُقرأ كما تظهر في الخلية (حتى لو عدّلها أحد يدويًا في الشيت) لتجنب انحراف المنطقة الزمنية
    TIME_KEYS.forEach(function(k){ o[k] = validTime_(disp[ri][KEYS.indexOf(k)]) || ""; });
    BOOL_KEYS.forEach(function(k){ o[k] = o[k] === true || o[k] === "نعم"; });
    o.points = Number(o.points) || 0;
    return o;
  }).filter(function(o){ return o; });
}
function writeRecord_(rec){
  var mk = attMonthKey(rec.date), sh = monthSheet_(mk, true);
  var row = KEYS.map(function(k){
    var v = rec[k];
    if (BOOL_KEYS.indexOf(k) !== -1) return v ? "نعم" : "";
    if (v === undefined || v === null || v === "") return "";
    // التاريخ والأوقات تُكتب كنص (بعلامة ') حتى لا يحوّلها جوجل شيت إلى قيمة وقت تنحرف عند القراءة
    if (k === "date" || k === "inTime" || k === "inReal" || k === "outTime" || k === "outReal") return "'" + v;
    return v;
  });
  var last = sh.getLastRow();
  var head = last > 1 ? sh.getRange(2, 1, last - 1, 4).getValues() : []; // أعمدة id والتاريخ واليوم والموظف
  var idx = -1;
  for (var i = 0; i < head.length; i++) if (head[i][0] === rec.id) { idx = i; break; }
  if (idx === -1) {
    // شبكة أمان: سجل جديد لموظف عنده سجل بالفعل في نفس اليوم = تكرار، يُتجاهل ولا يُضاف صف ثانٍ
    for (var j = 0; j < head.length; j++) {
      var dv = head[j][1] instanceof Date ? Utilities.formatDate(head[j][1], TZ, "yyyy-MM-dd") : String(head[j][1]);
      if (head[j][0] && dv === String(rec.date) && String(head[j][3]) === String(rec.emp)) return false;
    }
  }
  var rowNum = idx === -1 ? last + 1 : idx + 2;
  sh.getRange(rowNum, 1, 1, KEYS.length).setValues([row]);
  return true;
}

// يعيد حساب التأخير والخصم لكل الشهر ويكتب الملخص بجانب الجدول
function recalcMonth_(mk){
  PropertiesService.getScriptProperties().deleteProperty("dirty_" + mk);
  var sh = monthSheet_(mk, false); if (!sh) return;
  var res = attComputeMonth(readMonth_(mk), getRules_(), readExits_().filter(function(x){ return attMonthKey(x.date) === mk; }), monthClosures_(mk));
  var byId = {}; res.records.forEach(function(r){ byId[r.id] = r; });
  var last = sh.getLastRow();
  if (last > 1) {
    var ids = sh.getRange(2, 1, last - 1, 1).getValues();
    var out = ids.map(function(r){ var x = byId[r[0]]; return x ? [x.opener && x.lateMin !== null ? x.lateMin : "", x.cat, x.deduct] : ["", "", ""]; });
    sh.getRange(2, KEYS.indexOf("lateMin") + 1, out.length, 3).setValues(out);
    var hrs = ids.map(function(r){ var x = byId[r[0]]; return x ? [x.workedMin === null ? "" : attFmtDur(x.workedMin), x.shortMin === null ? "" : x.shortMin] : ["", ""]; });
    sh.getRange(2, KEYS.indexOf("worked") + 1, hrs.length, 2).setNumberFormat("@").setValues(hrs);
    sh.getRange(2, 1, last - 1, COLS.length).sort([{ column: 2, ascending: true }, { column: 4, ascending: true }]);
  }
  // ملخص الشهر
  var head = ["الموظف","أيام الحضور","ساعات العمل","المطلوب","أيام فتح المحل","أيام الإغلاق","منتظم","16–30 د","31–60 د","أكثر من ساعة","سماح شهري","عذر طارئ","غياب","غياب بعذر","أيام العطل","سفر عمل","إغلاق الشركة","بانتظار الموافقة","مجموع الخصم (يوم)","النقاط","التقييم","فروق الوقت","ملاحظة للإدارة",
              "خروج مؤقت بعذر (د)","خروج مؤقت مرفوض (د)","خروج بانتظار/مفتوح","نقص بعذر إغلاق مبكر (د)","أيام معلّقة بإغلاق مبكر","حالة الشهر"];
  var rows = Object.keys(res.summary).map(function(k){
    var s = res.summary[k];
    return [s.emp, s.present, attFmtDur(s.workedMin), attFmtDur(s.reqMin), s.openDays, s.closeDays, s.onTime, s.t2, s.t3, s.t4, s.allowance, s.excuse, s.absent, s.absentExcused, s.leave, s.trip, s.closed, s.pending, s.deduct, s.points, s.rating, s.diffCount, s.diffAlert,
            s.exitOkMin, s.exitBadMin, s.exitPending + s.exitOpen, s.closeExcusedMin || 0, s.closeHeld || 0,
            res.monthComplete ? "مكتمل" : "غير مكتمل — " + res.pendingClosures + " إغلاق مبكر بانتظار الإدارة"];
  });
  sh.getRange(1, SUMMARY_COL, Math.max(sh.getMaxRows(), 2), head.length + 4).clearContent();
  sh.getRange(1, SUMMARY_COL, 1, head.length).setValues([head]).setFontWeight("bold").setBackground("#E10A1E").setFontColor("#FFFFFF");
  if (rows.length) sh.getRange(2, SUMMARY_COL, rows.length, head.length).setNumberFormat("@").setValues(rows);
  // ملاحظات الأيام: من فتح المحل ومن أغلقه
  var fr = rows.length + 4;
  sh.getRange(fr, SUMMARY_COL, 1, 2).setValues([["التاريخ","ملاحظات اليوم"]]).setFontWeight("bold");
  if (res.dayFlags.length) sh.getRange(fr + 1, SUMMARY_COL, res.dayFlags.length, 2)
    .setValues(res.dayFlags.map(function(d){ return [d.date, d.flags.join(" | ")]; }));
}

// ---------------------------------------------------------------------
// أذونات الخروج — ورقة واحدة لكل الأشهر
// ---------------------------------------------------------------------
function exitSheet_(){
  var ss = ss_(), sh = ss.getSheetByName(SH_EXIT);
  if (!sh) {
    sh = ss.insertSheet(SH_EXIT);
    sh.setRightToLeft(true);
    sh.getRange(1, 1, 1, EXIT_COLS.length).setValues([EXIT_COLS]).setFontWeight("bold").setBackground("#1F3A5F").setFontColor("#FFFFFF");
    sh.setFrozenRows(1);
    sh.hideColumns(1);
    sh.getRange("C:E").setNumberFormat("@"); sh.getRange("I:I").setNumberFormat("@"); sh.getRange("K:K").setNumberFormat("@");
  }
  return sh;
}
function readExits_(){
  var sh = exitSheet_(), last = sh.getLastRow();
  if (last < 2) return [];
  // تُقرأ كما تظهر في الخلية (مثل أوراق الأشهر) لتجنب انحراف المنطقة الزمنية
  return sh.getRange(2, 1, last - 1, EXIT_KEYS.length).getDisplayValues().map(function(r, i){
    if (!String(r[0]).trim()) return null;
    var o = { row: i + 2 };
    EXIT_KEYS.forEach(function(k, j){ o[k] = String(r[j] == null ? "" : r[j]).trim(); });
    o.out = validTime_(o.out) || ""; o.back = validTime_(o.back) || "";
    o.dur = o.back ? Number(o.dur) || (attToMin(o.back) - attToMin(o.out)) : 0;
    return o;
  }).filter(function(o){ return o; });
}
function writeExit_(x){
  var sh = exitSheet_();
  // شبكة أمان: إذن جديد مطابق لإذن موجود (نفس الموظف + اليوم + الخروج + الرجوع + المصدر) = تكرار، لا يُضاف صف ثانٍ
  if (!x.row) {
    var dup = readExits_().filter(function(y){
      return y.emp === x.emp && y.date === x.date && y.out === x.out && y.back === (x.back || "") && y.source === x.source && y.status !== ATT_EXIT.REJECTED; })[0];
    if (dup) { x.row = dup.row; x.id = dup.id; return false; }
  }
  var row = EXIT_KEYS.map(function(k){
    var v = x[k];
    if (v === undefined || v === null || v === "") return "";
    return EXIT_TEXT_KEYS.indexOf(k) !== -1 ? "'" + v : v;
  });
  var rowNum = x.row || sh.getLastRow() + 1;
  sh.getRange(rowNum, 1, 1, EXIT_KEYS.length).setValues([row]);
  x.row = rowNum;
  return true;
}
function exitPublic_(x){
  var o = {}; EXIT_KEYS.forEach(function(k){ o[k] = x[k]; }); return o;
}
// ---------------------------------------------------------------------
// الإغلاق المبكر بأمر الإدارة — ورقة واحدة لكل الأشهر (تُنشأ تلقائيًا عند أول قراءة)
// ---------------------------------------------------------------------
function closeSheet_(){
  var ss = ss_(), sh = ss.getSheetByName(SH_CLOSE);
  if (!sh) {
    sh = ss.insertSheet(SH_CLOSE);
    sh.setRightToLeft(true);
    sh.getRange(1, 1, 1, CLOSE_COLS.length).setValues([CLOSE_COLS]).setFontWeight("bold").setBackground("#1F3A5F").setFontColor("#FFFFFF");
    sh.setFrozenRows(1);
    sh.hideColumns(1);
    sh.getRange("C:D").setNumberFormat("@"); sh.getRange("H:H").setNumberFormat("@"); sh.getRange("J:J").setNumberFormat("@");
  }
  return sh;
}
function readClosures_(){
  var sh = closeSheet_(), last = sh.getLastRow();
  if (last < 2) return [];
  return sh.getRange(2, 1, last - 1, CLOSE_KEYS.length).getDisplayValues().map(function(r, i){
    if (!String(r[0]).trim()) return null;
    var o = { row: i + 2 };
    CLOSE_KEYS.forEach(function(k, j){ o[k] = String(r[j] == null ? "" : r[j]).trim(); });
    o.time = validTime_(o.time) || "";
    return o;
  }).filter(function(o){ return o; });
}
function writeClosure_(c){
  var sh = closeSheet_();
  var row = CLOSE_KEYS.map(function(k){
    var v = c[k];
    if (v === undefined || v === null || v === "") return "";
    return CLOSE_TEXT_KEYS.indexOf(k) !== -1 ? "'" + v : v;
  });
  var rowNum = c.row || sh.getLastRow() + 1;
  sh.getRange(rowNum, 1, 1, CLOSE_KEYS.length).setValues([row]);
  c.row = rowNum;
}
function closurePublic_(c, today, rules){
  var o = {}; CLOSE_KEYS.forEach(function(k){ o[k] = c[k]; });
  o.late = attClosureOverdue(c, today, rules);
  return o;
}
// طلب الإغلاق القائم ليوم (غير المرفوض) — يوم واحد = إغلاق واحد
function activeClosure_(all, date){
  return all.filter(function(c){ return c.date === date && c.status !== ATT_CLOSE.REJECTED; })[0] || null;
}
// يجهّز طلب إغلاق جديد: يرجع { existing } إذا كان نفس الطلب أُرسل ثانيةً، ويرمي خطأ إذا لليوم إغلاق آخر
function prepClosure_(all, empName, date, time){
  var cur = activeClosure_(all, date);
  if (!cur) return { existing: null };
  if (cur.emp === empName && cur.time === time) return { existing: cur };
  throw new Error("يوجد طلب إغلاق مبكر لهذا اليوم (" + cur.emp + " — " + attFmt12(cur.time) + " — " + cur.status + ")");
}
function newClosure_(empName, date, time, note, source, now){
  return { id: Utilities.getUuid().slice(0, 8), emp: empName, date: date, time: time, note: String(note || "").trim().slice(0, 200),
           status: ATT_CLOSE.PENDING, reason: "", real: (source === EXIT_SRC_LIVE ? "إغلاق " : "طلب ") + now.date + " " + now.time, by: "", at: "", source: source };
}
function monthClosures_(mk, all){
  return (all || readClosures_()).filter(function(c){ return attMonthKey(c.date) === mk; });
}

// الانصراف لازم يكون بعد كل خروج مسجّل في نفس اليوم (المرفوض لا يُحسب)
function exitsBeforeOut_(dayExits, outTime){
  var o = attToMin(outTime);
  dayExits.forEach(function(x){
    if (x.status === ATT_EXIT.REJECTED) return;
    var end = attToMin(x.back || x.out);
    if (end !== null && end > o) throw new Error("وقت الانصراف قبل " + (x.back ? "رجوعك من الخروج المؤقت (" + attFmt12(x.back) + ")" : "خروجك المؤقت المفتوح (" + attFmt12(x.out) + ")"));
  });
}

// أيام العمل بين تاريخين (شاملة) مع التحقق من الحدود
function rangeDays_(from, to, rules, now, minOff, maxOff){
  from = String(from || ""); to = String(to || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) throw new Error("اختر تاريخ البداية والنهاية");
  var a = attParseDate(from), b = attParseDate(to), t = attParseDate(now.date);
  if (b < a) throw new Error("تاريخ النهاية قبل البداية");
  if ((b - a) / 86400000 > 45) throw new Error("الفترة طويلة جدًا (الحد 45 يومًا)");
  if ((a - t) / 86400000 < minOff || (b - t) / 86400000 > maxOff) throw new Error("التاريخ بعيد جدًا");
  var out = [];
  for (var d = new Date(a); d <= b; d.setDate(d.getDate() + 1)) {
    ds = d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2);
    if (attIsWorkday(ds, rules)) out.push(ds);
  }
  if (!out.length) throw new Error("لا توجد أيام عمل في هذه الفترة");
  return out;
}
function monthsBetween_(a, b){
  var out = [], m = attMonthKey(a), end = attMonthKey(b);
  while (m <= end) { out.push(m); var y = Number(m.slice(0, 4)), mo = Number(m.slice(5)) + 1; if (mo > 12) { mo = 1; y++; } m = y + "-" + (mo < 10 ? "0" : "") + mo; }
  return out;
}
// يكتب سجلًا لكل (يوم × موظف) عبر الأشهر؛ fn تعدّل السجل وترجع false لتخطيه
function writeRange_(days, emps, fn){
  var done = 0, skipped = [];
  monthsBetween_(days[0], days[days.length - 1]).forEach(function(m){
    var rows = readMonth_(m), touched = false;
    days.filter(function(d){ return attMonthKey(d) === m; }).forEach(function(ds){
      emps.forEach(function(e){
        var rec = rows.filter(function(r){ return r.emp === e.name && r.date === ds; })[0];
        var isNew = !rec;
        rec = rec || { id: Utilities.getUuid().slice(0, 8), date: ds, day: attDayName(ds), emp: e.name, points: 0 };
        if (!isNew && /سُجّل تلقائيًا/.test(rec.note || "")) rec.note = "";
        if (fn(rec) === false) { skipped.push((emps.length > 1 ? firstName_(e.name) + " " : "") + Number(ds.slice(8)) + "/" + Number(ds.slice(5, 7))); return; }
        writeRecord_(rec); done++; touched = true;
      });
    });
    if (touched) markDirty_(m);
  });
  return { done: done, skipped: skipped };
}
function firstName_(n){ return String(n).split(" ")[0]; }

function listMonths_(){
  var out = [];
  ss_().getSheets().forEach(function(s){
    var n = s.getName();
    for (var m = 0; m < 12; m++) if (n.indexOf(ATT_MONTH_NAMES[m] + " ") === 0) {
      var y = n.split(" ")[1]; out.push(y + "-" + (m < 9 ? "0" : "") + (m + 1));
    }
  });
  return out.sort().reverse();
}

function log_(who, type, oldVal, newVal, note){
  // نفس السطر بالحرف خلال 30 ثانية = تكرار (ضغطتان أو إعادة إرسال): لا يُكتب مرتين
  var c = CacheService.getScriptCache(), k = "lg_" + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,
            [who, type, oldVal, newVal, note || ""].join("\u0001"))).slice(0, 40);
  if (c.get(k)) return;
  sheet_(SH_LOG).appendRow([new Date(), who, type, oldVal, newVal, note || ""]);
  try { c.put(k, "1", 30); } catch (e) {}
}
// رمز قصير ثابت من نص (لا يتغير لنفس المدخلات) — يُستعمل لتمييز الطلب نفسه عند إعادة إرساله
function hash4_(s){
  var b = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(s));
  return (b[0] & 255).toString(16).replace(/^(.)$/, "0$1") + (b[1] & 255).toString(16).replace(/^(.)$/, "0$1");
}
function notifyAdmins_(who, subject, body){
  try {
    var to = adminMails_().filter(function(e){ return e !== who && inHashes_(ADMIN_HASHES, e); }).join(",");
    if (to) MailApp.sendEmail(to, "جادو — " + subject, who + " قام بالتعديلات التالية:\n\n" + body + "\n\nالتفاصيل في سجل التعديلات بالموقع.");
  } catch (e) { /* لو ما فيه صلاحية إرسال بريد، نكتفي بالسجل */ }
}

// ---------------------------------------------------------------------
// تسجيل الغياب تلقائيًا — يشتغل يوميًا (مشغّل زمني) بعد نهاية الدوام
// ---------------------------------------------------------------------
// المشغّلات الزمنية تمرّ من القفل المشترك نفسه الذي يمرّ منه doPost، فلا تكتب أو تفرز الورقة أثناء تسجيل موظف
function markAbsences(){ withLock_(120000, markAbsences_); }
function markAbsences_(){
  var now = nowParts_(), rules = getRules_();
  if (!attIsWorkday(now.date, rules)) return;
  var mk = now.date.slice(0, 7);
  var rows = readMonth_(mk).filter(function(r){ return r.date === now.date; });
  getEmployees_().filter(function(e){ return e.active && e.counted; }).forEach(function(e){
    if (rows.some(function(r){ return r.emp === e.name; })) return;
    writeRecord_({ id: Utilities.getUuid().slice(0, 8), date: now.date, day: attDayName(now.date), emp: e.name,
                   inStatus: ATT_STATUS.ABSENT, note: "سُجّل تلقائيًا" });
  });
  recalcMonth_(mk);
}

// ---------------------------------------------------------------------
// إعداد الملف لأول مرة — شغّل هذه الدالة مرة واحدة من محرر السكربت
// ---------------------------------------------------------------------
function setup(){
  var ss = ss_();
  if (!ss.getSheetByName(SH_EMP)) {
    var e = ss.insertSheet(SH_EMP); e.setRightToLeft(true);
    e.getRange(1, 1, 1, 5).setValues([["رقم","اسم الموظف","ساعات العمل اليومية (فارغ = 8)","الحالة","الدور"]]).setFontWeight("bold");
    e.getRange(2, 1, 3, 5).setValues([[1,"إسلام الجهاني","","نشط",ROLE_ADMIN],[2,"حكيم سحيم","","نشط",ROLE_STAFF],[3,"أنس الترهوني","","نشط",ROLE_STAFF]]);
  }
  else ss.getSheetByName(SH_EMP).getRange(1, 3).setValue("ساعات العمل اليومية (فارغ = 8)");
  if (!ss.getSheetByName(SH_RULES)) {
    var r = ss.insertSheet(SH_RULES); r.setRightToLeft(true);
    r.getRange("B:B").setNumberFormat("@");
    var rows = [["المفتاح","القيمة","الوصف"]];
    Object.keys(ATT_DEFAULT_RULES).forEach(function(k){ rows.push([k, String(ATT_DEFAULT_RULES[k]), ATT_RULE_LABELS[k] || ""]); });
    r.getRange(1, 1, rows.length, 3).setValues(rows);
    r.getRange(1, 1, 1, 3).setFontWeight("bold");
  }
  if (!ss.getSheetByName(SH_DEV)) {
    var dv = ss.insertSheet(SH_DEV); dv.setRightToLeft(true);
    dv.getRange(1, 1, 1, 7).setValues([["معرّف الهاتف","رقم الموظف","اسم الموظف","الحالة","السبب","التاريخ","قرار من"]]).setFontWeight("bold");
    dv.getRange("A:A").setNumberFormat("@");
  }
  if (!ss.getSheetByName(SH_LOG)) {
    var l = ss.insertSheet(SH_LOG); l.setRightToLeft(true);
    l.getRange(1, 1, 1, 6).setValues([["التاريخ والوقت","من قام بالتعديل","نوع التعديل","القيمة القديمة","القيمة الجديدة","ملاحظة"]]).setFontWeight("bold");
  }
  exitSheet_(); // «أذونات الخروج» (تُنشأ أيضًا تلقائيًا مع أول خروج)
  closeSheet_(); // «الإغلاق المبكر» (تُنشأ أيضًا تلقائيًا مع أول قراءة أو طلب — لا خطوة يدوية)
  // مشغّل يومي لتسجيل الغياب الساعة 9 مساءً بتوقيت ليبيا
  var has = ScriptApp.getProjectTriggers().some(function(t){ return t.getHandlerFunction() === "markAbsences"; });
  if (!has) ScriptApp.newTrigger("markAbsences").timeBased().atHour(21).everyDays(1).inTimezone(TZ).create();
  // تحديث ملخص الشهر في الشيت كل 10 دقائق (بدل حسابه مع كل تسجيل — أسرع للموظف)
  var has2 = ScriptApp.getProjectTriggers().some(function(t){ return t.getHandlerFunction() === "recalcDirty"; });
  if (!has2) ScriptApp.newTrigger("recalcDirty").timeBased().everyMinutes(10).create();
}

// ---------------------------------------------------------------------
// أدوات مساعدة
// ---------------------------------------------------------------------
function nowParts_(){
  var d = new Date();
  return { date: Utilities.formatDate(d, TZ, "yyyy-MM-dd"), time: Utilities.formatDate(d, TZ, "HH:mm"), day: attDayName(Utilities.formatDate(d, TZ, "yyyy-MM-dd")) };
}
function fmtTime_(d){ return Utilities.formatDate(d, TZ, "HH:mm"); }
function fmtDateTime_(d){ return d instanceof Date ? Utilities.formatDate(d, TZ, "yyyy-MM-dd HH:mm") : String(d); }
// وقت بعد الآن بأكثر من دقيقة في نفس اليوم = مستقبلي (بتوقيت بنغازي)
function isFutureTime_(date, time, now){
  return !!time && date === now.date && attToMin(time) > attToMin(now.time) + 1;
}
var FUTURE_MSG_ = "لا يمكن تسجيل وقت لم يأتِ بعد";
function validTime_(t){
  var s = String(t || "").trim().replace(/[٠-٩]/g, function(d){ return "٠١٢٣٤٥٦٧٨٩".indexOf(d); })
            .replace(/[۰-۹]/g, function(d){ return "۰۱۲۳۴۵۶۷۸۹".indexOf(d); });
  var m = s.match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM|ص|م)?$/i);
  if (!m) return null;
  var h = +m[1], mi = +m[2], ap = (m[3] || "").toUpperCase();
  if (ap === "PM" || ap === "م") { if (h < 12) h += 12; } else if ((ap === "AM" || ap === "ص") && h === 12) h = 0;
  if (h > 23 || mi > 59) return null;
  return (h < 10 ? "0" : "") + h + ":" + (mi < 10 ? "0" : "") + mi;
}

// حالة "تحتاج إعادة حساب" لكل شهر — الحساب الكامل يتم عند فتح الإدارة أو كل 10 دقائق
function markDirty_(mk){ PropertiesService.getScriptProperties().setProperty("dirty_" + mk, "1"); }
function isDirty_(mk){ return PropertiesService.getScriptProperties().getProperty("dirty_" + mk) === "1"; }
function recalcDirty(){
  // لو القفل مشغول مدة طويلة نتخطى هذه الدورة (تتكرر كل 10 دقائق) بدل أن نتعارض مع تسجيل جارٍ
  try { withLock_(60000, recalcDirty_); } catch (e) { if (!/Lock timeout/i.test(String(e && e.message || e))) throw e; }
}
function recalcDirty_(){
  var props = PropertiesService.getScriptProperties(), all = props.getProperties();
  Object.keys(all).forEach(function(k){
    if (k.indexOf("dirty_") !== 0 || all[k] !== "1") return;
    recalcMonth_(k.slice(6));
  });
}

// وقت التسجيل: وقت الخادم، إلا إذا أُرسل الطلب متأخرًا من هاتف بلا إنترنت (أكثر من 3 دقائق)
function queuedNow_(req){
  var now = nowParts_();
  var cd = String(req.clientDate || ""), ct = validTime_(req.clientTime);
  if (!ct || !/^\d{4}-\d{2}-\d{2}$/.test(cd)) return now;
  var y = new Date(Date.now() - 86400000), yest = Utilities.formatDate(y, TZ, "yyyy-MM-dd");
  if (cd !== now.date && cd !== yest) return now;
  var late = (cd === now.date ? attToMin(now.time) : attToMin(now.time) + 1440) - attToMin(ct);
  if (late < 3 || late > 1440) return now;
  return { date: cd, time: ct, day: attDayName(cd),
           lateNote: "سُجّل على الهاتف الساعة " + ct + " ووصل للخادم الساعة " + now.time + " (ضعف الإنترنت)" };
}
function locDistance_(req, rules){
  if (typeof req.lat !== "number" || typeof req.lng !== "number") return null;
  return attDistance(req.lat, req.lng, rules.shop_lat, rules.shop_lng);
}
function joinNote_(a, b){ b = String(b || "").trim().slice(0, 200); return !b ? (a || "") : (a ? a + " | " + b : b); }
function yn_(v){ return v ? "نعم" : "لا"; }
function fieldLabel_(k){ return { opener: "فتح المحل", closer: "أغلق المحل", excuse: "عذر طارئ", allowance: "سماح شهري" }[k] || k; }
function describe_(r){
  if (r.inStatus === ATT_STATUS.LEAVE || r.inStatus === ATT_STATUS.TRIP || r.inStatus === ATT_STATUS.CLOSED) return r.inStatus;
  var t = function(v, real){ return (v || "—") + (real && real !== v ? " [سُجّل فعليًا " + real + "]" : ""); };
  return "حضور " + t(r.inTime, r.inReal) + " (" + (r.inStatus || "—") + ")" + (r.outTime ? "، انصراف " + t(r.outTime, r.outReal) + " (" + r.outStatus + ")" : "");
}
function decisionLabel_(d){
  return { approve: "موافقة", reject: "رفض", excuse: "موافقة كعذر طارئ", absent_excused: "غياب بعذر",
           absent: "غياب بدون عذر", stay_points: "منح نقاط بقاء", stay_no: "رفض نقاط بقاء" }[d] || d;
}

// تشغيل يدوي مرة واحدة بعد نشر هذا الإصدار: يضيف عمود «الدور» ويضبط الأدوار الحالية
// (إسلام = أدمن، حكيم وأنس = موظف). أي شخص آخر بلا قيمة يُعتبر موظفًا. «الإدارة» تُضبط من صفحة الموظفين.
function migrateRoles(){
  var sh = sheet_(SH_EMP);
  if (!String(sh.getRange(1, 5).getValue() || "").trim()) sh.getRange(1, 5).setValue("الدور").setFontWeight("bold");
  var vals = sh.getDataRange().getValues();
  for (var i = 1; i < vals.length; i++) {
    if (!vals[i][1] || String(vals[i][4] || "").trim()) continue;
    var n = String(vals[i][1]).trim();
    sh.getRange(i + 1, 5).setValue(/^إسلام/.test(n) ? ROLE_ADMIN : ROLE_STAFF);
  }
  bust_();
}
