const FILES=["./app192.png","./assets/0-C7Lf8gqj.jpg","./assets/0-DWGyaOqy.mp3","./assets/1-MTAj9xWN.mp3","./assets/1-oWW_K3yQ.jpg","./assets/2-CM9mVpa5.mp3","./assets/2-CUcb0rD6.jpg","./assets/3-CUswQUzn.mp3","./assets/3-CWu5reuH.jpg","./assets/dm-mono-latin-400-normal-4GdczIuU.woff2","./assets/dm-sans-latin-wght-normal-Xz1IZZA0.woff2","./assets/index-BGzZspjS.css","./assets/index-D4I9dMvo.js","./creditos.txt","./icon.png","./","./manifest.webmanifest","./touch.png"], VERSION="08dd30fc87627829";
// Salva só os arquivos públicos do aplicativo. Os áudios do usuário vivem no IndexedDB.
const base = new URL(self.registration.scope);
const prefix = "fmlp-shell-" + encodeURIComponent(base.pathname) + "-";
const CACHE = prefix + VERSION;
const paths = FILES.map((name) => new URL(name, base).pathname);
const own = new Set(paths);
async function installShell() {
  const db = await caches.open(CACHE);
  // Em uma atualização, a versão anterior continua disponível até a cópia terminar.
  for (const path of paths) {
    const r = await fetch(path, {
      credentials: "same-origin",
      cache: "reload",
    });
    if (!r.ok || r.status !== 200 || r.redirected)
      throw Error("Não foi possível baixar " + path);
    if (path === base.pathname) {
      if (!(await r.clone().text()).includes('name="fm-lp-shell"'))
        throw Error("Página do player indisponível");
    } else if ((r.headers.get("content-type") || "").includes("text/html"))
      throw Error("Resposta inesperada");
    await db.put(path, r);
  }
  await self.skipWaiting();
}
self.addEventListener("install", (e) => e.waitUntil(installShell()));
self.addEventListener("activate", (e) =>
  e.waitUntil(
    (async () => {
      await self.clients.claim();
      const ids = await caches.keys();
      await Promise.all(
        ids
          .filter((id) => id.startsWith(prefix) && id !== CACHE)
          .map((id) => caches.delete(id)),
      );
    })(),
  ),
);
// Safari pode solicitar pequenos trechos das quatro faixas de demonstração.
async function serve(req, key) {
  const db = await caches.open(CACHE);
  const hit = await db.match(key, { ignoreVary: true });
  if (!hit) return fetch(req);
  const range = req.headers.get("Range");
  if (!range || !key.endsWith(".mp3")) return hit;
  const match = /^bytes=(\d*)-(\d*)$/i.exec(range);
  if (!match) return hit;
  const blob = await hit.blob();
  const size = blob.size;
  const start = match[1]
    ? Number(match[1])
    : Math.max(size - Number(match[2]), 0);
  const end =
    match[1] && match[2] ? Math.min(size - 1, Number(match[2])) : size - 1;
  if (start > end || start >= size)
    return new Response(null, {
      status: 416,
      headers: { "Content-Range": "bytes */" + size },
    });
  return new Response(blob.slice(start, end + 1, "audio/mpeg"), {
    status: 206,
    headers: {
      "Content-Type": "audio/mpeg",
      "Accept-Ranges": "bytes",
      "Content-Range": "bytes " + start + "-" + end + "/" + size,
      "Content-Length": String(end - start + 1),
    },
  });
}
self.addEventListener("fetch", (e) => {
  const r = e.request,
    url = new URL(r.url);
  if (r.method !== "GET" || url.origin !== self.location.origin) return;
  const key =
    url.pathname === base.pathname + "index.html"
      ? base.pathname
      : url.pathname;
  if (own.has(key)) e.respondWith(serve(r, key));
});
self.addEventListener("message", (e) => {
  if (e.data !== "verify" || !e.ports[0]) return;
  e.waitUntil(
    (async () => {
      const db = await caches.open(CACHE);
      const keys = new Set(
        (await db.keys()).map((k) => new URL(k.url).pathname),
      );
      const ok = paths.every((path) => keys.has(path));
      e.ports[0].postMessage({ ready: ok, version: CACHE });
    })(),
  );
});
