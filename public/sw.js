// Shows alerts while the app is closed. It caches nothing.
self.addEventListener('push', (event) => {
  let data = {}
  try {
    data = event.data ? event.data.json() : {}
  } catch {
    // An alert must still be shown, or the browser withdraws permission.
  }
  event.waitUntil(
    self.registration.showNotification(data.title || 'CRM', {
      body: data.body || '',
      tag: data.tag,
      renotify: Boolean(data.tag),
      icon: '/icon-192.png',
      data: { url: data.url || '/follow-ups' },
    })
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = new URL(event.notification.data?.url || '/follow-ups', self.location.origin)
  if (url.origin !== self.location.origin) return
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (tabs) => {
      for (const tab of tabs) {
        try {
          await tab.navigate(url.href)
          return tab.focus()
        } catch {
          // A tab this worker does not control cannot be moved; open a new one.
        }
      }
      return self.clients.openWindow(url.href)
    })
  )
})
