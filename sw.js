// Service Worker لتطبيق جادو — تثبيت كتطبيق + عمل بدون إنترنت
// ملاحظة: بيانات الأصناف (الشيت) وبيانات الإدارة (Firestore) تُجلب دائمًا من الشبكة
// مباشرة من كود الصفحة نفسها (مع نسخة احتياطية محليًا عبر localStorage)،
// هذا الملف مسؤول فقط عن تخزين "هيكل" التطبيق (الصفحة، الصور، المكتبات) عشان يفتح بدون إنترنت.

const CACHE_NAME = 'jadu-app-v40';
const CORE_ASSETS = [
  './',
  './index.html',
  './staff.html',
  './app.css',
  './app.js',
  './attendance-core.js',
  './attendance.js',
  './attendance.css',
  './item-images.js',
  './share-cart.js',
  './share-cart.css',
  './photo-upload.js',
  './photo-upload.css',
  './qr-tool.js',
  './qr-tool.css',
  './manifest.json',
  './manifest-staff.json',
  './icon-192.png',
  './icon-512.png',
  './jadu-logo.jpg',
  './jadu-intro-poster.jpg'
];

const ZXING_URL = 'https://unpkg.com/@zxing/library@0.20.0/umd/index.min.js?sri=1';

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => {
        // قارئ الباركود يُخزَّن في الخلفية ليعمل دون إنترنت، وفشله لا يوقف التثبيت
        cache.add(ZXING_URL).catch(() => {});
        return cache.addAll(CORE_ASSETS);
      })
      .catch(err => console.warn('تعذّر تخزين بعض ملفات التطبيق الأساسية', err))
  );
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  if (req.cache === 'no-store') return; // فحص النسخة الجديدة: من الشبكة مباشرة

  // قائمة الأصناف (الأسعار): الشبكة أولًا، والنسخة المخزنة عند الانقطاع فقط
  if (new URL(req.url).hostname === 'docs.google.com') {
    event.respondWith(
      fetch(req)
        .then(res => {
          if (res && res.ok) { const copy = res.clone(); caches.open(CACHE_NAME).then(cache => cache.put(req, copy)); }
          return res;
        })
        .catch(() => caches.match(req))
    );
    return;
  }

  // طلب فتح الصفحة نفسها: جرّب الشبكة أول (عشان آخر تحديث)، ولو ما فيه إنترنت ارجع للنسخة المخزنة
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req, { cache: 'no-cache' })
        .then(res => {
          const copy = res.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(req, copy));
          return res;
        })
        // كل صفحة ترجع لنسختها المخزنة (صفحة الموظفين ما ترجع لصفحة الزبون والعكس)
        .catch(() => caches.match(req, { ignoreSearch: true })
          .then(r => r || caches.match(new URL(req.url).pathname.endsWith('staff.html') ? './staff.html' : './index.html')))
    );
    return;
  }

  // كود التطبيق نفسه (app.js / app.css / item-images.js): الشبكة أول مثل الصفحة،
  // عشان أي تحديث يوصل فورًا وما تشتغل صفحة جديدة مع كود قديم من الكاش
  const url = new URL(req.url);
  if (url.origin === self.location.origin && /\.(js|css)$/.test(url.pathname)) {
    event.respondWith(
      fetch(req, { cache: 'no-cache' })
        .then(res => {
          if (res && res.ok) { const copy = res.clone(); caches.open(CACHE_NAME).then(cache => cache.put(req, copy)); }
          return res;
        })
        .catch(() => caches.match(req, { ignoreSearch: true }))
    );
    return;
  }

  // باقي الملفات (صور، خطوط، مكتبات JS الخارجية): كاش أول لسرعة فورية، وتحديث بالخلفية
  event.respondWith(
    caches.match(req).then(cached => {
      // نسخة «معتمة» مخزنة لا تصلح لطلب CORS (المكتبات ذات البصمة)
      if (cached && cached.type === 'opaque' && req.mode !== 'no-cors') cached = undefined;
      const networkFetch = fetch(req)
        .then(res => {
          if (res && (res.ok || res.type === 'opaque')) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then(cache => cache.put(req, copy));
          }
          return res;
        })
        .catch(() => cached);
      return cached || networkFetch;
    })
  );
});
