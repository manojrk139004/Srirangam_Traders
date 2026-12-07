/* Background FCM Push Notification Handler for Sri Rangam Traders (Owner Alerts) */

self.addEventListener('push', (event) => {
  if (!event.data) return;

  let payload = {};
  try {
    payload = event.data.json();
  } catch {
    payload = { notification: { title: 'Sri Rangam Traders', body: event.data.text() } };
  }

  const notification = payload.notification || {};
  const data = payload.data || {};

  const title = notification.title || data.title || 'Sri Rangam Traders Alert';
  const body = notification.body || data.body || 'New shop activity recorded.';
  const tag = data.tag || data.type || 'sri-rangam-owner-alert';

  const options = {
    body,
    tag,
    renotify: true,
    requireInteraction: true,
    vibrate: [200, 100, 200],
    icon:
      notification.icon ||
      "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 192 192'%3E%3Crect width='192' height='192' rx='36' fill='%230f172a'/%3E%3Crect x='28' y='28' width='62' height='62' rx='10' fill='%23d97706'/%3E%3Crect x='102' y='28' width='62' height='62' rx='10' fill='%23f59e0b'/%3E%3Crect x='28' y='102' width='62' height='62' rx='10' fill='%23f59e0b'/%3E%3Crect x='102' y='102' width='62' height='62' rx='10' fill='%23b45309'/%3E%3C/svg%3E",
    data: {
      url: data.url || '/',
      ...data,
    },
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || '/';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          client.focus();
          if ('navigate' in client && targetUrl !== '/') {
            return client.navigate(targetUrl);
          }
          return client;
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});
