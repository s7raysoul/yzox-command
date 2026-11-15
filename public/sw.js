// Alertes d'Erigo : affiche la notification reçue, pose la pastille de l'icône et ouvre sa page au clic.
// Pas de cache, pas de mode hors connexion.

// Une nouvelle version prend la main tout de suite, y compris sur les pages déjà ouvertes (navigation au clic d'une alerte).
self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : "" };
  }
  // Pastille de l'icône (nombre de choses à faire) : ignorée par les navigateurs qui ne la gèrent pas.
  let badge = Promise.resolve();
  try {
    if (typeof data.badge === "number" && self.navigator.setAppBadge) badge = self.navigator.setAppBadge(data.badge).catch(() => {});
  } catch {
    // Pastille refusée : la notification s'affiche quand même.
  }
  event.waitUntil(
    Promise.all([
      // Le nom vient de NOM_APPLICATION (src/brand/nom.ts) : ce fichier statique ne peut pas l'importer, il le recopie
      // (src/kit/kit.test.ts vérifie que la copie suit).
      self.registration.showNotification(data.title || "Erigo", {
        body: data.body || "",
        icon: "/icon-192.png",
        // Petite icône de la barre d'état (Android) : le signe Erigo, en blanc sur fond transparent.
        badge: "/badge-72.png",
        tag: data.tag,
        data: { url: data.url || "/" },
      }),
      badge,
    ]),
  );
});

/** Ouvre la page de l'alerte dans une fenêtre déjà ouverte de l'application, sinon dans une nouvelle. */
async function openAlert(href) {
  const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  const client = windows.find((c) => new URL(c.url).origin === self.location.origin);
  if (!client) return self.clients.openWindow(href);
  try {
    await client.focus();
  } catch {
    // Mise au premier plan refusée : la page change quand même.
  }
  try {
    // Seule une fenêtre contrôlée par ce service worker peut être dirigée d'ici.
    await client.navigate(href);
  } catch {
    // Fenêtre non contrôlée : la page navigue elle-même (AppBadge écoute ce message).
    client.postMessage({ type: "naviguer", url: href });
  }
}

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  // Uniquement une page de l'application : une adresse d'un autre site est remplacée par l'accueil.
  const url = new URL(event.notification.data?.url || "/", self.location.origin);
  const href = url.origin === self.location.origin ? url.href : new URL("/", self.location.origin).href;
  event.waitUntil(openAlert(href));
});
