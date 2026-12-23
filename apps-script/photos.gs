// =====================================================================
// رفع صور الأصناف — يُضاف إلى all.gs بعد server.gs (انظر build-all.js)
// ---------------------------------------------------------------------
// • الهوية تُتحقق هنا في الخادم وليس في الصفحة فقط:
//     - إدارة عامة: توكن Firebase صالح + إيميل ضمن ADMIN_HASHES
//     - موظف: هاتف معتمد في ورقة «الأجهزة» (نظام الحضور) والموظف غير موقوف
//       (القائمة تُقرأ من الشيت، فأي موظف يُضاف لاحقًا يعمل تلقائيًا)
//     - أي هاتف آخر: مرفوض
// • الإدارة: الصورة تُنشر مباشرة إلى images/رقم-الصنف.jpg في GitHub
//   ويُحدَّث item-images.js ليظهر الصنف بصورته.
// • الموظف: الصورة تذهب لمجلد انتظار في Drive وتظهر في صفحة الموافقات للإدارة.
// • مفتاح GitHub يُقرأ من Script Properties فقط (GITHUB_TOKEN) ولا يُرسل
//   لأي صفحة ولا يُكتب في أي ملف.
//
// الإعدادات في Script Properties (إعدادات المشروع ← خصائص النص):
//   GITHUB_TOKEN   (إلزامي) مفتاح Fine-grained بصلاحية Contents: Read and write على المستودع فقط
//   GITHUB_REPO    (اختياري) الافتراضي companyjadu-sketch/JADU-APP
//   GITHUB_BRANCH  (اختياري) الافتراضي main
// =====================================================================

var SH_PHOTOS = "صور الأصناف";
var PH_COLS = ["id","رقم الصنف","اسم الصنف","من","الطريقة","وقت الرفع","ملف Drive","الحالة","قرار من","وقت القرار","ملاحظة"];
var PH_STAGED = "جاهزة للنشر";
var PH_PENDING = "بانتظار الموافقة", PH_APPROVED = "مقبولة", PH_REJECTED = "مرفوضة", PH_PUBLISHED = "نُشرت مباشرة";
var PH_MAX_BYTES = 1200000;
// حدود GitHub: الصور تُرفع واحدة واحدة بمهلة بينها، وعدد قليل في كل طلب لأن الطلب يحجز قفل الخادم (ومعه الحضور)
var PH_STEP = 6, PH_PAUSE_MS = 1000, PH_TRIES = 3;
var PH_DEFAULT_REPO = "companyjadu-sketch/JADU-APP", PH_DEFAULT_BRANCH = "main";
var PH_FOLDER_NAME = "جادو — صور بانتظار الموافقة";
// طلب «ربط صورة موجودة»: لا ملف في Drive؛ عمود «ملف Drive» يحمل link:رقم-الصنف-المصدر
var PH_LINK = "link:";
// نفس رابط الشيت المنشور الذي يقرأه الموقع (للتأكد أن رقم الصنف موجود)
var PH_SHEET_CSV = "https://docs.google.com/spreadsheets/d/e/2PACX-1vSYJP_O-jmrABM6jSTcEGTq5WZAE1J5k-wO-deCQvnpM_5gHbZmuYR2PVR7cPSZoAQHXtk68dOzH65K/pub?gid=385150651&single=true&output=csv";

// خطأ لا فائدة من إعادة المحاولة عليه (الموقع يتوقف عن المحاولة ويعرض الرسالة)
function fatal_(msg){ var e = new Error(msg); e.fatal = true; return e; }

// ---------------------------------------------------------------------
// الهوية
// ---------------------------------------------------------------------
// يرجع { role: "admin" | "staff" | "none", name }  — لا يرمي خطأ للهاتف غير المسجّل
function photoWho_(req){
  if (req.idToken) {
    try { return { role: "admin", name: authAdmin_(req) }; } catch (e) { /* التوكن غير صالح: نجرب الهاتف */ }
  }
  var devId = String(req.deviceId || "");
  if (devId.length >= 8) {
    var dev = getDevices_().filter(function(d){ return d.deviceId === devId && d.status === DEV_OK; })[0];
    if (dev) {
      var emp = getEmployees_().filter(function(x){ return String(x.id) === String(dev.empId) && x.active; })[0];
      if (emp) return { role: "staff", name: emp.name };
    }
  }
  return { role: "none", name: "" };
}
function photoAdmin_(req){
  var w = photoWho_(req);
  if (w.role !== "admin") throw fatal_("هذه العملية للإدارة العامة فقط");
  return w.name;
}

// ---------------------------------------------------------------------
// التحقق من المدخلات
// ---------------------------------------------------------------------
function cleanItemNo_(v){
  var s = String(v == null ? "" : v).trim();
  if (!/^[A-Za-z0-9_\-]{1,30}$/.test(s)) throw fatal_("رقم الصنف غير صالح");
  return s;
}
function decodeJpeg_(b64){
  var s = String(b64 || "").replace(/^data:image\/\w+;base64,/, "");
  if (!s) throw fatal_("لا توجد صورة");
  var bytes;
  try { bytes = Utilities.base64Decode(s); } catch (e) { throw fatal_("صورة غير صالحة"); }
  if (bytes.length < 1000) throw fatal_("صورة غير صالحة");
  if (bytes.length > PH_MAX_BYTES) throw fatal_("حجم الصورة كبير بعد الضغط");
  // JPEG يبدأ بـ FF D8 FF (البايتات في Apps Script موقّعة)
  if (!(bytes[0] === -1 && bytes[1] === -40 && bytes[2] === -1)) throw fatal_("الصورة يجب أن تكون JPEG");
  return bytes;
}
// أرقام الأصناف من الشيت المنشور (للتأكد أن الرقم موجود). null = تعذّر التحقق فلا نمنع
function knownItems_(){
  var cache = CacheService.getScriptCache(), hit = cache.get("ph_items");
  if (hit) return JSON.parse(hit);
  try {
    var res = UrlFetchApp.fetch(PH_SHEET_CSV, { muteHttpExceptions: true });
    if (res.getResponseCode() !== 200) return null;
    var rows = Utilities.parseCsv(res.getContentText());
    var col = rows[0].map(function(h){ return String(h).trim(); }).indexOf("رقم الصنف");
    if (col < 0) return null;
    var nums = [];
    for (var i = 1; i < rows.length; i++) { var n = String(rows[i][col] || "").trim(); if (n) nums.push(n); }
    if (!nums.length) return null;
    try { cache.put("ph_items", JSON.stringify(nums), 6 * 3600); } catch (e) {}
    return nums;
  } catch (e) { return null; }
}

// ---------------------------------------------------------------------
// سجل الصور (ورقة «صور الأصناف») + مجلد الانتظار في Drive
// ---------------------------------------------------------------------
function photoSheet_(){
  var sh = ss_().getSheetByName(SH_PHOTOS);
  if (!sh) {
    sh = ss_().insertSheet(SH_PHOTOS); sh.setRightToLeft(true);
    sh.getRange(1, 1, 1, PH_COLS.length).setValues([PH_COLS]).setFontWeight("bold");
    sh.getRange("A:B").setNumberFormat("@");
    sh.setFrozenRows(1);
  }
  return sh;
}
function photoRows_(){
  var sh = photoSheet_(), last = sh.getLastRow();
  if (last < 2) return [];
  return sh.getRange(2, 1, last - 1, PH_COLS.length).getValues().map(function(r, i){
    return { row: i + 2, id: String(r[0]), itemNo: String(r[1]), itemNos: String(r[1]).split(",").filter(Boolean), itemName: r[2], by: r[3], how: r[4],
             at: r[5] instanceof Date ? fmtDateTime_(r[5]) : String(r[5]), fileId: r[6], status: r[7],
             from: String(r[6]).indexOf(PH_LINK) === 0 ? String(r[6]).slice(PH_LINK.length) : "" };
  }).filter(function(x){ return x.id; });
}
function photoAdd_(id, itemNo, itemName, by, how, status, fileId){
  photoSheet_().appendRow([id, itemNo, String(itemName || "").slice(0, 120), by, how, new Date(), fileId || "", status, "", "", ""]);
}
function photoDecide_(row, status, who){
  var sh = photoSheet_();
  sh.getRange(row, 8, 1, 3).setValues([[status, who, new Date()]]);
}
function pendingFolder_(){
  var props = PropertiesService.getScriptProperties(), id = props.getProperty("PENDING_FOLDER_ID");
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) {} }
  var it = DriveApp.getFoldersByName(PH_FOLDER_NAME);
  var f = it.hasNext() ? it.next() : DriveApp.createFolder(PH_FOLDER_NAME);
  props.setProperty("PENDING_FOLDER_ID", f.getId());
  return f;
}

// ---------------------------------------------------------------------
// GitHub (المفتاح من Script Properties فقط)
// ---------------------------------------------------------------------
function ghCfg_(){
  var p = PropertiesService.getScriptProperties(), t = p.getProperty("GITHUB_TOKEN");
  if (!t) throw fatal_("مفتاح GitHub غير مضاف في Script Properties");
  return { token: t, repo: p.getProperty("GITHUB_REPO") || PH_DEFAULT_REPO, branch: p.getProperty("GITHUB_BRANCH") || PH_DEFAULT_BRANCH };
}
function ghOpt_(cfg, method, path, body){
  var opt = { url: "https://api.github.com/repos/" + cfg.repo + path, method: method, muteHttpExceptions: true, contentType: "application/json",
    headers: { Authorization: "Bearer " + cfg.token, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "jadu-apps-script" } };
  if (body) opt.payload = JSON.stringify(body);
  return opt;
}
function ghParse_(res){
  var json = null, head = {}, all = res.getAllHeaders ? res.getAllHeaders() : {};
  for (var k in all) head[k.toLowerCase()] = all[k];
  try { json = JSON.parse(res.getContentText()); } catch (e) {}
  return { code: res.getResponseCode(), json: json, head: head };
}
function gh_(cfg, method, path, body){
  var o = ghOpt_(cfg, method, path, body), url = o.url; delete o.url;
  return ghParse_(UrlFetchApp.fetch(url, o));
}
// ثواني الانتظار إن كان الرد بسبب حد الطلبات، و 0 إن لم يكن
function ghWait_(r){
  if (r.code !== 403 && r.code !== 429) return 0;
  var h = r.head || {}, msg = String(r.json && r.json.message || "");
  var after = Number(h["retry-after"]) || 0;
  if (after) return after;
  if (String(h["x-ratelimit-remaining"]) === "0") return Math.max(60, Math.ceil(Number(h["x-ratelimit-reset"]) - Date.now() / 1000) || 0);
  return (r.code === 429 || /rate limit|abuse/i.test(msg)) ? 60 : 0;
}
function ghFail_(r){
  var why = r.json && r.json.message ? ": " + r.json.message : "";
  var wait = ghWait_(r);
  if (wait) {
    var e = new Error("GitHub أوقف الطلبات مؤقتًا لكثرتها (" + r.code + ") — أعد المحاولة بعد " + wait + " ثانية" + why);
    e.wait = wait; return e;
  }
  if (r.code === 401) return fatal_("مفتاح GitHub غير صالح أو منتهي (401)" + why);
  if (r.code === 403) return fatal_("GitHub رفض الطلب (403)" + why);
  return new Error("تعذّر الحفظ في GitHub (" + r.code + ")" + why);
}

// يضيف/يعدّل سطر الصنف داخل قائمة ITEM_IMAGES فقط (دون لمس MODEL_IMAGES ولا TYPE_CODE_IMAGES)
function setItemImageEntry_(src, itemNo, value){
  var start = src.indexOf("const ITEM_IMAGES = {");
  if (start < 0) throw new Error("تعذّر إيجاد قائمة ITEM_IMAGES في item-images.js");
  var bodyStart = src.indexOf("{", start) + 1;
  var end = src.indexOf("\n};", bodyStart);
  if (end < 0) throw new Error("تعذّر إيجاد نهاية قائمة ITEM_IMAGES في item-images.js");
  var body = src.slice(bodyStart, end);
  var re = new RegExp('(^|\\n)([ \\t]*)"' + itemNo.replace(/[-\/\\^$*+?.()|[\]{}]/g, "\\$&") + '"[ \\t]*:[ \\t]*"[^"]*"');
  if (re.test(body)) body = body.replace(re, function(m, nl, ind){ return nl + ind + '"' + itemNo + '": "' + value + '"'; });
  else body = body.replace(/\s*$/, "") + '\n  "' + itemNo + '": "' + value + '",';
  return src.slice(0, bodyStart) + body + src.slice(end);
}

// خريطة الصور الحالية داخل ITEM_IMAGES: رقم الصنف ← المسار (بدون ?v=)
function itemImageRefs_(src){
  var start = src.indexOf("const ITEM_IMAGES = {"), out = {};
  if (start < 0) return out;
  var bodyStart = src.indexOf("{", start) + 1, end = src.indexOf("\n};", bodyStart);
  var body = src.slice(bodyStart, end < 0 ? src.length : end), re = /(?:^|\n)[ \t]*"([^"]+)"[ \t]*:[ \t]*"([^"?]*)(?:\?[^"]*)?"/g, m;
  while ((m = re.exec(body))) out[m[1]] = m[2];
  return out;
}

// القيمة الكاملة لصورة الصنف داخل ITEM_IMAGES (مع ?v=) أو "" إن لم توجد
function itemImageRaw_(src, itemNo){
  var start = src.indexOf("const ITEM_IMAGES = {");
  if (start < 0) return "";
  var bodyStart = src.indexOf("{", start) + 1, end = src.indexOf("\n};", bodyStart);
  var body = src.slice(bodyStart, end < 0 ? src.length : end);
  var m = new RegExp('(?:^|\\n)[ \\t]*"' + itemNo.replace(/[-\/\\^$*+?.()|[\]{}]/g, "\\$&") + '"[ \\t]*:[ \\t]*"([^"]*)"').exec(body);
  return m ? m[1] : "";
}

// ينشر مجموعة صور في commit واحد (Git Data API): كل الملفات الجديدة + تعديل item-images.js معًا،
// فيُعاد بناء GitHub Pages مرة واحدة فقط.
// entries = [{ itemNos: [..], sha }]  (الملف مرفوع مسبقًا كـ blob) — الصورة الواحدة تُحفظ مرة واحدة ويشير إليها كل أصنافها (بلا نسخ للملف).
// اسم الملف: images/أول-صنف.jpg؛ لكن إن كان هذا الملف مستخدمًا لصنف آخر خارج هذه الصورة
// (صورة مشتركة سابقة) نستعمل اسمًا جديدًا حتى لا يتغيّر شكل الصنف الآخر.
// يرجع { رقم الصنف: "images/....jpg?v=..." }
// links = [{ from, to }]: ربط صنف بصورة صنف آخر موجودة (بلا ملف جديد) — في نفس الـ commit
function publishImages_(entries, who, links){
  links = links || [];
  who = String(who).replace(/[^\s()]+@[^\s()]+/g, "الإدارة"); // رسالة الحفظ عامة: بلا بريد
  // الصنف الذي تظهر له صورتان في الدفعة: آخر واحدة تفوز؛ والصورة التي خسرت كل أصنافها تُحذف
  var owner = {};
  entries.forEach(function(e, i){ e.itemNos.forEach(function(n){ owner[n] = i; }); });
  var keep = [];
  entries.forEach(function(e, i){
    var mine = e.itemNos.filter(function(n){ return owner[n] === i; });
    if (mine.length) keep.push({ itemNos: mine, sha: e.sha });
  });
  if (!keep.length && !links.length) return {};
  var cfg = ghCfg_(), stamp = Utilities.formatDate(new Date(), TZ, "yyyyMMddHHmmss");
  var all = [];
  keep.forEach(function(e){ all = all.concat(e.itemNos); });
  var msg = (keep.length ? "إضافة " + keep.length + " صورة (" + all.length + " صنف)" : "ربط " + links.length + " صنف بصور موجودة") + " — " + who +
    "\n\nالأصناف: " + all.concat(links.map(function(l){ return l.to + "←" + l.from; })).slice(0, 60).join("، ");
  for (var attempt = 0; attempt < 4; attempt++) {
    var ref = gh_(cfg, "GET", "/git/ref/heads/" + encodeURIComponent(cfg.branch));
    if (ref.code !== 200) throw ghFail_(ref);
    var head = ref.json.object.sha;
    var commit = gh_(cfg, "GET", "/git/commits/" + head);
    if (commit.code !== 200) throw ghFail_(commit);
    var cur = gh_(cfg, "GET", "/contents/item-images.js?ref=" + head);
    if (cur.code !== 200) throw ghFail_(cur);
    var js = Utilities.newBlob(Utilities.base64Decode(String(cur.json.content).replace(/\s/g, ""))).getDataAsString("UTF-8");
    var paths = {}, tree = [], used = {};
    keep.forEach(function(e, i){
      var file = "images/" + e.itemNos[0] + ".jpg", refs = itemImageRefs_(js), mineSet = {};
      e.itemNos.forEach(function(n){ mineSet[n] = true; });
      var shared = Object.keys(refs).some(function(k){ return refs[k] === file && !mineSet[k]; });
      if (shared || used[file]) file = "images/" + e.itemNos[0] + "-" + stamp + (i ? "-" + i : "") + ".jpg";
      used[file] = true;
      e.itemNos.forEach(function(n){ paths[n] = file + "?v=" + stamp; js = setItemImageEntry_(js, n, paths[n]); });
      tree.push({ path: file, mode: "100644", type: "blob", sha: e.sha });
    });
    links.forEach(function(l){
      var v = paths[l.from] || itemImageRaw_(js, l.from);
      if (!v) throw fatal_("الصنف " + l.from + " لم تعد له صورة على الموقع — لا يمكن الربط");
      paths[l.to] = v; js = setItemImageEntry_(js, l.to, v);
    });
    var jsBlob = gh_(cfg, "POST", "/git/blobs", { content: js, encoding: "utf-8" });
    if (jsBlob.code !== 201) throw ghFail_(jsBlob);
    tree.push({ path: "item-images.js", mode: "100644", type: "blob", sha: jsBlob.json.sha });
    var t = gh_(cfg, "POST", "/git/trees", { base_tree: commit.json.tree.sha, tree: tree });
    if (t.code !== 201) throw ghFail_(t);
    var c = gh_(cfg, "POST", "/git/commits", { message: msg, tree: t.json.sha, parents: [head] });
    if (c.code !== 201) throw ghFail_(c);
    var up = gh_(cfg, "PATCH", "/git/refs/heads/" + encodeURIComponent(cfg.branch), { sha: c.json.sha, force: false });
    if (up.code === 200) return paths;
    if (up.code === 409 || up.code === 422) { Utilities.sleep(900 * (attempt + 1)); continue; }   // أحدٌ دفع commit للتو: نعيد على آخر نسخة
    throw ghFail_(up);
  }
  throw new Error("تعذّر النشر في GitHub بسبب تعارض متكرر — حاول مرة أخرى");
}

// يرفع ملف صف واحد كـ blob ويعيد المحاولة على الأعطال العابرة
function uploadBlob_(cfg, row){
  for (var attempt = 1; ; attempt++) {
    try {
      var bytes = DriveApp.getFileById(row.fileId).getBlob().getBytes();
      var r = gh_(cfg, "POST", "/git/blobs", { content: Utilities.base64Encode(bytes), encoding: "base64" });
      if (r.code !== 201) throw ghFail_(r);
      return r.json.sha;
    } catch (e) {
      // حد الطلبات أو رفض المفتاح: لا فائدة من الإعادة الآن
      if (e.wait || e.fatal || attempt >= PH_TRIES) throw e;
      Utilities.sleep(2000 * attempt);
    }
  }
}

// ينشر صفوفًا من السجل (ملفاتها في Drive) في commit واحد.
// ترفع الملفات واحدًا واحدًا (opt.step ملفًا كحد أقصى في الطلب) ويُحفظ ما رُفع فلا يُعاد رفعه.
// opt.skip = معرّفات فشلت في هذه المحاولة فلا تُعاد الآن.
// ترجع { done: [id], paths, failed: [{id, error}], more, wait, error }
function publishRows_(rows, who, opt){
  opt = opt || {};
  var step = opt.step || Infinity, skip = opt.skip || [];
  var cache = CacheService.getScriptCache(), cfg = null, sent = 0;
  var out = { done: [], paths: {}, failed: [], more: false, wait: 0, error: "" };
  var ready = [], links = [];
  for (var i = 0; i < rows.length; i++) {
    var r = rows[i];
    if (r.from) { links.push(r); continue; }
    if (skip.indexOf(r.id) !== -1) continue;
    var sha = cache.get("ph_sha_" + r.id);
    if (!sha) {
      if (sent >= step) { out.more = true; continue; }
      if (!cfg) cfg = ghCfg_();
      if (sent) Utilities.sleep(PH_PAUSE_MS);
      sent++;
      try {
        sha = uploadBlob_(cfg, r);
        cache.put("ph_sha_" + r.id, sha, 21600);
      } catch (e) {
        if (e.fatal) throw e;
        if (e.wait) { out.wait = e.wait; out.error = e.message; return out; }
        out.failed.push({ id: r.id, error: e.message });
        continue;
      }
    }
    ready.push({ row: r, sha: sha });
  }
  if (out.more || (!ready.length && !links.length)) return out;
  try {
    out.paths = publishImages_(ready.map(function(x){ return { itemNos: x.row.itemNos, sha: x.sha }; }), who,
                               links.map(function(x){ return { from: x.from, to: x.itemNos[0] }; }));
  } catch (e) {
    if (!e.wait) throw e;
    out.wait = e.wait; out.error = e.message; return out;
  }
  ready.forEach(function(x){ out.done.push(x.row.id); try { DriveApp.getFileById(x.row.fileId).setTrashed(true); } catch (e) {} });
  links.forEach(function(x){ out.done.push(x.id); });
  return out;
}

// للصفحات القديمة التي لا ترسل step: أي نقص يُعرض كخطأ
function mustPublish_(out){
  if (out.wait) throw new Error(out.error);
  if (out.failed.length) throw new Error("تعذّر نشر " + out.failed.length + " صورة: " + out.failed[0].error);
}
function markRows_(rows, ids, status, who){
  rows.forEach(function(r){ if (ids.indexOf(r.id) !== -1) photoDecide_(r.row, status, who); });
}

// ---------------------------------------------------------------------
// الواجهة البرمجية
// ---------------------------------------------------------------------
// من أنا؟ يستعملها الموقع ليقرر إظهار زر «إضافة صور» (والتحقق الحقيقي يتكرر في كل عملية)
API.img_whoami = function(req){
  var w = photoWho_(req);
  return { role: w.role, name: w.name };
};

// رفع صورة واحدة (الموقع يرفع واحدة واحدة). id يصنعه الموقع فإعادة المحاولة بعد انقطاع الإنترنت لا تكرّر الصورة
API.img_upload = function(req){
  var who = photoWho_(req);
  if (who.role === "none") throw fatal_("هذا الهاتف غير مسجّل كموظف — لا يمكنه رفع الصور");
  var id = String(req.id || "").replace(/[^\w\-]/g, "").slice(0, 40);
  if (id.length < 8) throw fatal_("معرّف الصورة غير صالح");
  // الصورة الواحدة قد تخص عدة أصناف (itemNos)؛ itemNo وحده يبقى مدعومًا
  var raw = req.itemNos && req.itemNos.length ? req.itemNos : [req.itemNo], itemNos = [];
  if (raw.length > 12) throw fatal_("أكثر من 12 صنفًا لصورة واحدة");
  raw.forEach(function(n){ n = cleanItemNo_(n); if (itemNos.indexOf(n) === -1) itemNos.push(n); });
  var known = knownItems_();
  if (known) itemNos.forEach(function(n){ if (known.indexOf(n) === -1) throw fatal_("رقم الصنف " + n + " غير موجود في الشيت"); });
  var again = photoRows_().filter(function(x){ return x.id === id; })[0];
  if (again) return { status: again.status === PH_PUBLISHED ? "published" : again.status === PH_STAGED ? "staged" : "pending", duplicate: true };
  var bytes = decodeJpeg_(req.data);
  var name = (req.itemNames && req.itemNames.length ? req.itemNames : [req.itemName || ""]).map(function(s){ return String(s).replace(/\|/g, " "); }).join(" | ");
  var no = itemNos.join(",");
  var file = pendingFolder_().createFile(Utilities.newBlob(bytes, "image/jpeg", itemNos[0] + "__" + id + ".jpg"));
  if (who.role === "admin") {
    // الإدارة: تُحفظ مؤقتًا ثم تُنشر كلها في commit واحد عند استدعاء img_publish (آخر الدفعة)
    photoAdd_(id, no, name, who.name, "إدارة", PH_STAGED, file.getId());
    return { status: "staged" };
  }
  photoAdd_(id, no, name, who.name, "موظف", PH_PENDING, file.getId());
  return { status: "pending" };
};

// نشر كل صور الإدارة المرفوعة (staged) في commit واحد. آمنة للتكرار: لو لا يوجد شيء ترجع count = 0
API.img_publish = function(req){
  var who = photoAdmin_(req);
  var rows = photoRows_().filter(function(x){ return x.status === PH_STAGED; });
  if (!rows.length) return { count: 0, done: [], paths: {}, failed: [], more: false, wait: 0 };
  var out = publishRows_(rows, who, { step: req.step ? PH_STEP : 0, skip: (req.skip || []).map(String) });
  markRows_(rows, out.done, PH_PUBLISHED, who);
  if (!req.step) mustPublish_(out);
  out.count = out.done.length;
  return out;
};

// ربط صنف بصورة صنف آخر موجودة على الموقع (بدون رفع ولا نسخ الملف)
// الإدارة: يُنشر مباشرة. الموظف: يذهب لصفحة الموافقات مثل الصور.
API.img_link = function(req){
  var who = photoWho_(req);
  if (who.role === "none") throw fatal_("هذا الهاتف غير مسجّل كموظف — لا يمكنه ربط الصور");
  var from = cleanItemNo_(req.from), to = cleanItemNo_(req.to);
  if (from === to) throw fatal_("اختر صنفًا آخر غير نفس الصنف");
  var known = knownItems_();
  if (known) [from, to].forEach(function(n){ if (known.indexOf(n) === -1) throw fatal_("رقم الصنف " + n + " غير موجود في الشيت"); });
  var id = String(req.id || "").replace(/[^\w\-]/g, "").slice(0, 40);
  if (id.length < 8) throw fatal_("معرّف الطلب غير صالح");
  var again = photoRows_().filter(function(x){ return x.id === id; })[0];
  if (again) return { status: again.status === PH_PENDING ? "pending" : "published", duplicate: true };
  var name = String(req.toName || "").replace(/\|/g, " ");
  if (who.role === "admin") {
    var paths = publishImages_([], who.name + " (ربط صورة)", [{ from: from, to: to }]);
    photoAdd_(id, to, name, who.name, "ربط — إدارة", PH_PUBLISHED, PH_LINK + from);
    return { status: "published", path: paths[to] };
  }
  photoAdd_(id, to, name, who.name, "ربط — موظف", PH_PENDING, PH_LINK + from);
  return { status: "pending" };
};

function pendingRows_(){ return photoRows_().filter(function(x){ return x.status === PH_PENDING; }); }

// عدد الصور المنتظرة (للجرس)
API.img_pending_count = function(req){
  photoAdmin_(req);
  return { count: pendingRows_().length };
};
API.img_pending_list = function(req){
  photoAdmin_(req);
  return { items: pendingRows_().slice(-300).map(function(x){ return { id: x.id, itemNos: x.itemNos, itemNames: String(x.itemName || "").split(" | "), by: x.by, at: x.at, from: x.from }; }) };
};
// الصورة نفسها لمعاينتها في صفحة الموافقات
API.img_pending_get = function(req){
  photoAdmin_(req);
  var r = pendingRows_().filter(function(x){ return x.id === String(req.id); })[0];
  if (!r) throw fatal_("الصورة غير موجودة أو تمت معالجتها");
  if (r.from) throw fatal_("طلب ربط — الصورة موجودة على الموقع");
  return { data: Utilities.base64Encode(DriveApp.getFileById(r.fileId).getBlob().getBytes()) };
};
// قرار الإدارة: approve | reject
API.img_decide = function(req){
  var who = photoAdmin_(req);
  var r = pendingRows_().filter(function(x){ return x.id === String(req.id); })[0];
  if (!r) throw fatal_("الصورة غير موجودة أو تمت معالجتها");
  if (req.decision === "approve") {
    var out = publishRows_([r], who + " (اعتمد صورة " + r.by + ")");
    mustPublish_(out);
    var paths = out.paths;
    photoDecide_(r.row, PH_APPROVED, who);
    return { status: "approved", path: paths[r.itemNos[0]], paths: paths };
  }
  if (req.decision === "reject") {
    photoDecide_(r.row, PH_REJECTED, who);
    try { DriveApp.getFileById(r.fileId).setTrashed(true); } catch (e) {}
    return { status: "rejected" };
  }
  throw fatal_("قرار غير معروف");
};

// قرار على عدة صور دفعة واحدة (قبول الكل): كل المقبول في commit واحد (100 صورة كحد أقصى للـ commit)
API.img_decide_batch = function(req){
  var who = photoAdmin_(req);
  var ids = (req.ids || []).map(String);
  var rows = pendingRows_().filter(function(x){ return ids.indexOf(x.id) !== -1; });
  if (!rows.length) return { done: [], paths: {} };
  if (req.decision === "approve") {
    var out = publishRows_(rows, who + " (اعتمد صور موظفين)", { step: req.step ? PH_STEP : 0, skip: (req.skip || []).map(String) });
    markRows_(rows, out.done, PH_APPROVED, who);
    if (!req.step) mustPublish_(out);
    return out;
  }
  if (req.decision === "reject") {
    rows.forEach(function(r){ photoDecide_(r.row, PH_REJECTED, who); try { DriveApp.getFileById(r.fileId).setTrashed(true); } catch (e) {} });
    return { done: rows.map(function(r){ return r.id; }), paths: {} };
  }
  throw fatal_("قرار غير معروف");
};

// شغّلها مرة واحدة من محرر السكربت: تمنح صلاحية Drive وتنشئ الورقة والمجلد
function photosSetup(){
  photoSheet_(); pendingFolder_();
  ghCfg_();           // يتأكد أن GITHUB_TOKEN موجود
  UrlFetchApp.fetch("https://api.github.com/zen", { muteHttpExceptions: true });
}
