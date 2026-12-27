/*
 * Offline support: network first, cache when the network fails, so a deploy is
 * visible right away. This worker's scope covers every project page on the
 * domain, so it only ever touches the files listed here.
 */
"use strict";

const CACHE = "devtools-v1";
const PAGES = ["", "base64/", "json/", "json_compare/", "jwt/", "timestamp/", "uuid/"];
const ASSETS = [
  "apps/",
  "apps/css/style.css",
  "assets/index.css",
  "assets/index.js",
  "assets/toolkit/json.js",
  "assets/toolkit/theme.js",
  "assets/toolkit/tool.css",
  "assets/toolkit/tool.js",
  "img/favicon.png",
  "img/icon.svg",
  "img/icon-192.png",
  "img/icon-512.png",
  "manifest.webmanifest",
  ...PAGES.filter(Boolean).flatMap((page) => [`${page}css/style.css`, `${page}js/app.js`])
];
const base = new URL("./", self.location.href).href;
const known = new Set([...PAGES, ...ASSETS].map((file) => base + file));

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll([...known])).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((names) => Promise.all(names
        .filter((name) => name.startsWith("devtools-") && name !== CACHE)
        .map((name) => caches.delete(name))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const key = event.request.url.replace(/[?#].*$/, "").replace(/\/index\.html$/, "/");

  if (event.request.method !== "GET" || !known.has(key)) {
    return;
  }

  event.respondWith(
    fetch(event.request)
      .then((response) => {
        if (response.ok) {
          const copy = response.clone();
          event.waitUntil(caches.open(CACHE).then((cache) => cache.put(key, copy)));
        }
        return response;
      })
      .catch(() => caches.match(key).then((cached) => cached || Response.error()))
  );
});
