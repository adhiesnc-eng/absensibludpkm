const CACHE_NAME = "absensi-pkm-sampanahan-v1";
const PRECACHE_ASSETS = [
  "./",
  "./index.html",
  "./admin.html",
  "./izin-rekap.html",
  "./firebase-config.js",
  "./gas-client.js",
  "./manifest.json",
  "./weights/tiny_face_detector_model-weights_manifest.json",
  "./weights/tiny_face_detector_model-shard1",
  "./weights/face_landmark_68_tiny_model-weights_manifest.json",
  "./weights/face_landmark_68_tiny_model-shard1",
  "./weights/face_recognition_model-weights_manifest.json",
  "./weights/face_recognition_model-shard1"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      cache.addAll(PRECACHE_ASSETS).catch((err) => {
        console.warn("Sebagian aset gagal di-precache:", err);
      })
    )
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);
  if (
    url.hostname.includes("firestore.googleapis.com") ||
    url.hostname.includes("firebase") ||
    url.hostname.includes("googleapis.com") ||
    url.hostname.includes("script.google.com") ||
    url.hostname.includes("api.fonnte.com")
  ) {
    return;
  }

  event.respondWith(
    caches.match(req).then((cached) => {
      if (cached) return cached;
      return fetch(req)
        .then((res) => {
          if (res && res.status === 200 && url.origin === self.location.origin) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
          }
          return res;
        })
        .catch(() => caches.match("./index.html"));
    })
  );
});
