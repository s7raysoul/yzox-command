// Alertes de Yzox Command : affiche la notification reçue, pose la pastille de l'icône et ouvre sa page au clic.
// Pas de cache, pas de mode hors connexion.
self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : "" };
  }
  // Pastille de l'icône (nombre de chantiers à trier) : ignorée par les navigateurs qui ne la gèrent pas.
  let badge = Promise.resolve();
  try {
    if (typeof data.badge === "number" && self.navigator.setAppBadge) badge = self.navigator.setAppBadge(data.badge).catch(() => {});
  } catch {
    // Pastille refusée : la notification s'affiche quand même.
  }
  event.waitUntil(
    Promise.all([
      self.registration.showNotification(data.title || "Yzox Command", {
        body: data.body || "",
        icon: "/icon-192.png",
        tag: data.tag,
        data: { url: data.url || "/" },
      }),
      badge,
    ]),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  // Uniquement une page de l'application : une adresse d'un autre site est remplacée par l'accueil.
  const url = new URL(event.notification.data?.url || "/", self.location.origin);
  event.waitUntil(self.clients.openWindow(url.origin === self.location.origin ? url.href : "/"));
});
