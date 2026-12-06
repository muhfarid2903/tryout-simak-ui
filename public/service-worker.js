/* Service worker Tryout Superr — cache app-shell agar bisa dibuka offline.
   CACHE_VERSION = tanggal rilis (+ huruf bila rilis >1x sehari). Ganti setiap rilis aset inti;
   klien yang sedang terbuka mendapat bilah "Versi baru tersedia → Muat ulang". */
const CACHE_VERSION = "tryout-superr-2026-12-07a";
// Audio Listening disimpan terpisah (bertahan antar-versi), dibatasi jumlah filenya.
const AUDIO_CACHE = "tryout-audio-v1";
const AUDIO_MAX_ENTRIES = 80;
const CORE_ASSETS = [
  "./",
  "./index.html",
  "./rules.js",
  "./app.js",
  "./style.css",
  "./manifest.webmanifest",
  "./icon.svg",
  "./icons.js",
  "./fonts/inter-latin-wght.woff2",
  "./fonts/fraunces-latin-standard.woff2",
  "./icons/icon-192.png",
  "./icons/apple-touch-icon.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_VERSION).then((cache) => cache.addAll(CORE_ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_VERSION && k !== AUDIO_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // biarkan lintas-domain apa adanya
  if (url.pathname.startsWith("/api/")) return;     // API selalu ke jaringan (auth/sync)

  // Navigasi halaman: jaringan dulu, fallback ke index.html dari cache saat offline.
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req).catch(() => caches.match("./index.html").then((r) => r || caches.match("./")))
    );
    return;
  }

  // Audio Listening: cache-first saat pertama diputar; buang yang tertua bila melebihi batas.
  // Permintaan Range (seek) tak bisa disajikan dari cache.put → biarkan ke jaringan.
  if (/\.(?:mp3|m4a|aac|ogg|opus|wav)$/i.test(url.pathname)) {
    if (req.headers.has("range")) return;
    event.respondWith(
      caches.open(AUDIO_CACHE).then(async (cache) => {
        const hit = await cache.match(req);
        if (hit) return hit;
        const res = await fetch(req);
        if (res && res.ok && res.status === 200) {
          await cache.put(req, res.clone());
          const keys = await cache.keys();
          for (let i = 0; i < keys.length - AUDIO_MAX_ENTRIES; i++) await cache.delete(keys[i]);
        }
        return res;
      })
    );
    return;
  }

  // App-shell (HTML/JS/CSS) HARUS sinkron dengan index.html (yang selalu network-first).
  // Maka shell pun network-first: ambil versi terbaru saat online, fallback ke cache saat offline.
  // (Cache-first di sini pernah menyajikan app.js/style.css basi yang tak cocok dengan HTML baru
  //  → UI tampil tapi tak bisa di-tap. Lihat README/catatan.)
  const isShell = /\.(?:js|css)$|\/index\.html$|\/manifest\.webmanifest$/.test(url.pathname) || url.pathname === "/";
  if (isShell) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_VERSION).then((cache) => cache.put(req, copy));
          }
          return res;
        })
        .catch(() => caches.match(req))
    );
    return;
  }

  // Aset lain (gambar/ikon/font): sajikan dari cache, perbarui di latar belakang (stale-while-revalidate).
  event.respondWith(
    caches.match(req).then((cached) => {
      const network = fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_VERSION).then((cache) => cache.put(req, copy));
          }
          return res;
        })
        .catch(() => cached);
      return cached || network;
    })
  );
});

// Pengingat review (best-effort, hanya pada PWA terpasang di browser yang mendukung).
self.addEventListener("periodicsync", (event) => {
  if (event.tag === "review-reminder") {
    event.waitUntil(
      self.registration.showNotification("Waktunya review 📅", {
        body: "Buka Tryout Superr untuk mengulang soal yang jatuh tempo hari ini.",
        icon: "./icon.svg",
        badge: "./icon.svg",
        tag: "review-reminder",
      })
    );
  }
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: "window" }).then((list) => {
      for (const c of list) { if ("focus" in c) return c.focus(); }
      if (self.clients.openWindow) return self.clients.openWindow("./");
    })
  );
});
