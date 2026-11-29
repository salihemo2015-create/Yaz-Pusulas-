// YazıPusulası — Background Web Push Service Worker
// Lock-screen notifications only display sanitized, PII-free summary text.

self.addEventListener('install', (event) => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  let payload = {
    title: 'YazıPusulası',
    body: 'Yeni bir bildiriminiz var.',
    url: '/bildirimler',
    tag: 'yazipusulasi-general',
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      if (parsed && typeof parsed === 'object') {
        payload = {
          title: typeof parsed.title === 'string' && parsed.title.trim() ? parsed.title.slice(0, 80) : payload.title,
          body: typeof parsed.body === 'string' && parsed.body.trim() ? parsed.body.slice(0, 160) : payload.body,
          url: typeof parsed.url === 'string' && parsed.url.startsWith('/') ? parsed.url : payload.url,
          tag: typeof parsed.tag === 'string' && parsed.tag.trim() ? parsed.tag.slice(0, 64) : payload.tag,
        };
      }
    } catch {
      try {
        const text = event.data.text();
        if (text && text.trim()) {
          payload.body = text.trim().slice(0, 160);
        }
      } catch {
        // Fallback to default sanitized payload
      }
    }
  }

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      tag: payload.tag,
      renotify: false,
      data: { url: payload.url },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const rawUrl = event.notification?.data?.url;
  const targetPath = typeof rawUrl === 'string' && rawUrl.startsWith('/') ? rawUrl : '/bildirimler';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        try {
          const clientUrl = new URL(client.url);
          if (clientUrl.origin === self.location.origin && 'focus' in client) {
            if ('navigate' in client && typeof client.navigate === 'function') {
              return client.navigate(targetPath).then(() => client.focus());
            }
            return client.focus();
          }
        } catch {
          // Ignore malformed client URL
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetPath);
      }
      return undefined;
    })
  );
});
