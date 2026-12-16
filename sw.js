/* 한 번 연 가이드는 전파가 약해도 열려요. 화면은 최신본을 먼저 받고, 사진은 저장본을 먼저 써요. */
const C = 'jst2027-v1';
self.addEventListener('install', e => e.waitUntil((async () => {
  const c = await caches.open(C), r = await fetch('./', { cache: 'no-store' });
  if (!r.ok) throw new Error('index ' + r.status);
  const t = await r.clone().text();
  await c.put('./', r);
  const imgs = [...new Set([...t.matchAll(/"img":"([\w.-]+\.jpg)"/g)].map(m => 'img/' + m[1]))];
  await Promise.all(imgs.map(i => c.add(i).catch(() => { })));
  self.skipWaiting();
})()));
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('jst2027-') && k !== C) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  if (e.request.mode === 'navigate') {
    e.respondWith(fetch(e.request).then(r => { if (r.ok) { const k = r.clone(); caches.open(C).then(c => c.put('./', k)); } return r; }).catch(() => caches.match('./')));
  } else if (u.pathname.includes('/img/')) {
    e.respondWith(caches.match(e.request).then(h => h || fetch(e.request).then(r => { if (r.ok) { const k = r.clone(); caches.open(C).then(c => c.put(e.request, k)); } return r; })));
  }
});
