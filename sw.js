// सरल सर्विस वर्कर: पहले इंटरनेट से ताज़ा फाइल लाता है, न मिले तो पुरानी याद रखी हुई।
// इससे ऐप "इंस्टॉल होने लायक" बनता है, और बदली हुई फाइलें हमेशा ताज़ा दिखती हैं।
const CACHE = "khana-jeevan-v1";

self.addEventListener("install", function () {
  self.skipWaiting();
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k !== CACHE; })
        .map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener("fetch", function (event) {
  const req = event.request;
  if (req.method !== "GET") return;

  // सिर्फ अपनी ही साइट की फाइलें संभालो। Firebase और दूसरी सेवाओं को छुओ मत।
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    fetch(req).then(function (res) {
      const copy = res.clone();
      caches.open(CACHE).then(function (c) { c.put(req, copy); });
      return res;
    }).catch(function () {
      return caches.match(req);
    })
  );
});
