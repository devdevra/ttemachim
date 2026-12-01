// 때마침 서비스 워커: 알림 받기와 누르기만 합니다. 화면은 캐시하지 않아요(예전 화면이 남지 않게).
// 애플은 보이지 않는 알림을 허용하지 않으므로, 받은 알림은 항상 바로 보여 줍니다.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data ? e.data.text() : '' }; }
  const title = typeof d.title === 'string' && d.title ? d.title : '때마침';
  e.waitUntil(self.registration.showNotification(title, {
    body: typeof d.body === 'string' ? d.body : '',
    tag: typeof d.tag === 'string' ? d.tag : undefined,
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    lang: 'ko',
    data: { url: typeof d.url === 'string' && d.url.startsWith('/') ? d.url : '/' }
  }));
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL(e.notification.data?.url ?? '/', self.location.origin).href;
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    // 이미 열린 창이 있으면 새로 열지 않고, 그 창에 '이 주소를 열어 달라'고 알립니다.
    for (const w of wins) if (new URL(w.url).origin === self.location.origin) { w.postMessage({ type: 'open', url: new URL(url).pathname + new URL(url).search }); await w.focus(); return; }
    await self.clients.openWindow(url);
  })());
});
