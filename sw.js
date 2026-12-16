// Painel — service worker (cópia do Control): o app abre sem rede e as atualizações chegam sozinhas.
// Estratégia:
//  · index.html (navegação): REDE PRIMEIRO com limite de 3 s, revalidando o cache HTTP (cache:"no-cache") —
//    online sempre abre a versão mais nova; offline (ou rede lenta) abre a última versão guardada.
//  · supabase-js (CDN) e Google Fonts: cache primeiro (mudam raramente; garantem o app inteiro offline).
//  · API/Auth do Supabase: nunca passa pelo cache (dados sempre da rede; o app já é offline-first via localStorage).
// Este arquivo NÃO precisa mudar a cada versão do app (a versão vive no index.html).
const CACHE = "painel-shell-v1";
const SHELL = "./index.html";
const NET_TIMEOUT = 3000;

self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.add(new Request(SHELL, { cache: "no-cache" }))).then(() => self.skipWaiting()));
});

self.addEventListener("activate", e => {
  // Só apaga caches do próprio Painel: Control (/op/) e Tracker (/trckz/) dividem a mesma origem e o mesmo Cache Storage.
  e.waitUntil(caches.keys()
    .then(ks => Promise.all(ks.filter(k => k.startsWith("painel-") && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// CX-147 (v2.42): sem rede e sem a cópia guardada, em vez do erro do navegador, uma página curta que explica e volta para
// o app de onde veio (o Control guarda a tela e a data no próprio endereço antes de sair, então "Voltar" cai no mesmo ponto).
function paginaOffline() {
  const html = `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Painel indisponível</title><style>body{margin:0;background:#121417;color:#E6E9ED;font:15px/1.5 "IBM Plex Sans",system-ui,sans-serif;display:flex;min-height:100vh;align-items:center;justify-content:center}
main{max-width:340px;padding:24px;background:#1B1F24;border-radius:12px;margin:16px}h1{font-size:18px;margin:0 0 8px}p{color:#A3ABB6;margin:0 0 16px}
button{display:block;width:100%;min-height:48px;margin-top:8px;border-radius:8px;font:inherit;cursor:pointer;border:1px solid #6FA8FF}
.pri{background:#6FA8FF;color:#121417}.sec{background:transparent;color:#6FA8FF}</style></head><body><main>
<h1>Painel indisponível sem internet</h1><p>Este aparelho ainda não tem uma cópia do Painel para abrir sem conexão. Volte para o app de onde veio, que reabre na mesma tela e data, e tente de novo com internet.</p>
<button class="pri" onclick="history.length>1?history.back():location.replace('../op/')">Voltar</button><button class="sec" onclick="location.reload()">Tentar de novo</button>
</main></body></html>`;
  return new Response(html, { status: 503, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
}

function networkFirstShell(req) {
  return caches.open(CACHE).then(cache => new Promise(resolve => {
    let done = false;
    const fallback = () => cache.match(SHELL).then(hit => { if (!done) { done = true; resolve(hit || paginaOffline()); } });
    const timer = setTimeout(fallback, NET_TIMEOUT);
    fetch(req, { cache: "no-cache" }).then(resp => {
      clearTimeout(timer);
      if (resp && resp.ok) cache.put(SHELL, resp.clone());
      if (!done) { done = true; resolve(resp); }
    }).catch(() => { clearTimeout(timer); fallback(); });
  }));
}

function cacheFirst(req) {
  return caches.open(CACHE).then(async cache => {
    const hit = await cache.match(req);
    if (hit) return hit;
    try {
      const resp = await fetch(req);
      if (resp && (resp.ok || resp.type === "opaque")) cache.put(req, resp.clone());
      return resp;
    } catch (err) {
      return Response.error();
    }
  });
}

self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.hostname.endsWith("supabase.co")) return;                       // dados: sempre rede
  if (req.mode === "navigate") { e.respondWith(networkFirstShell(req)); return; }
  if (url.hostname === "cdn.jsdelivr.net" || url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com") {
    e.respondWith(cacheFirst(req));
  }
});
