// 삿포로 여행 앱: 한 번 열어두면 인터넷이 없어도 열리게 저장해 두는 파일
// 12/15: 화면(index.html)은 저장본을 먼저 바로 보여 주고(약한 와이파이에서도 반쯤 열리다 멈추지 않게),
//        새 버전은 뒤에서 받아 저장한다. 저장본이 바뀌면 그 시각을 './__updated'에 적고 'page-updated'를 보낸다.
//        화면은 그 시각이 자기가 열린 시각보다 나중이면 '다시 열기' 띠를 보여 준다.
const CACHE = 'sapporo-202612150500';   // 올릴 때마다 바꾸기
const CORE = ['./manifest.json', './icon-192.png', './icon-512.png', './apple-touch-icon.png'];
const MARK = './__updated';
function stamp(r) { return r ? (r.headers.get('etag') || r.headers.get('last-modified') || '') : ''; }
async function tellPages() {
  const cs = await self.clients.matchAll({ type: 'window' });
  cs.forEach((c) => c.postMessage('page-updated'));
}
self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const olds = (await caches.keys()).filter((k) => k !== CACHE && k.startsWith('sapporo-'));
    const old = await caches.match('./index.html');   // 지금까지 보여 주던 저장본
    const c = await caches.open(CACHE);
    // 화면은 카톡 링크 주소('./')로 받아서 './index.html'로 저장한다. no-cache라서 방금 받은 것과 같으면 304로 끝남(2.2MB를 또 받지 않음)
    const pg = await fetch('./', { cache: 'no-cache' }).catch(() => null);
    if (pg && pg.ok) await c.put('./index.html', pg);
    await Promise.all(CORE.map((u) => c.add(new Request(u, { cache: 'no-cache' })).catch(() => null)));
    // 못 받은 것(인터넷이 끊긴 경우의 index.html 포함)과 글꼴 같은 저장본은 옛 저장소에서 옮겨 온다
    for (const k of olds) {
      const oc = await caches.open(k);
      for (const r of await oc.keys()) {
        const p = new URL(r.url).pathname;
        if (p.endsWith('/') || p.endsWith('/__updated')) continue;   // 옛 './' 사본(안 씀)과 표시는 옮기지 않음
        if (!(await c.match(r))) { const v = await oc.match(r); if (v) await c.put(r, v); }
      }
    }
    const fresh = await c.match('./index.html');
    if (!fresh) throw new Error('index.html not saved');   // 처음 설치인데 못 받았으면 설치 실패, 다음에 열 때 다시
    if (old && stamp(old) !== stamp(fresh)) await c.put(MARK, new Response(String(Date.now())));
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const ks = await caches.keys();
    await Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
    await tellPages();   // 화면이 './__updated' 시각을 보고 띠를 띄울지 정한다
  })());
});
const LIVE = ['open-meteo.com', 'frankfurter', 'er-api.com'];
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (LIVE.some((h) => url.hostname.includes(h))) return;
  const isPage = req.mode === 'navigate' || (url.origin === self.location.origin && (url.pathname.endsWith('/') || url.pathname.endsWith('.html')));
  if (isPage) {
    e.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const hit = await cache.match('./index.html');
      const net = fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' });
      const save = net.then(async (r) => {
        if (!r || !r.ok) return;
        const copy = r.clone();
        const changed = !!hit && !!stamp(copy) && stamp(copy) !== stamp(hit);
        await cache.put('./index.html', copy);
        if (changed) { await cache.put(MARK, new Response(String(Date.now()))); await tellPages(); }
      });
      e.waitUntil(save.catch(() => null));
      return hit || net;   // 저장본이 있으면 바로, 없으면(처음) 인터넷에서
    })());
    return;
  }
  const cacheable = url.origin === self.location.origin || url.hostname === 'cdnjs.cloudflare.com' || url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com';
  if (!cacheable) return;
  e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((r) => {
    if (r && (r.ok || r.type === 'opaque')) { const cp = r.clone(); caches.open(CACHE).then((c) => c.put(req, cp)); }
    return r;
  })));
});
