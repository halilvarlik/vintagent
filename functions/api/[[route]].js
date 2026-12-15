// Vintagent yönetim API'si (Cloudflare Pages Functions)
//
// Gizli değerler Cloudflare'de ayarlanır (Settings → Variables and Secrets):
//   GITHUB_TOKEN    : sadece bu depoya "Contents: Read and write" izinli GitHub anahtarı
//   ADMIN_PASSWORD  : Erkan abinin panel şifresi
// İsteğe bağlı: GITHUB_OWNER, GITHUB_REPO, GITHUB_BRANCH (varsayılanlar aşağıda)
//
// Tarayıcı GitHub anahtarını hiçbir zaman görmez. Şifre doğruysa 30 günlük imzalı bir oturum çerezi verilir.

const DEF = { owner: "halilvarlik", repo: "vintagent", branch: "main" };
const DATA = "data/listings.json";
const CATS = ["Elektro Gitar", "Bas Gitar", "Akustik Gitar", "Amfi", "Pedal", "Preamp", "Diğer"];
const CONDS = ["Mint", "Excellent", "Very Good", "Good", "Fair", "Project"];
const ORIG = ["Tamamen orijinal", "Büyük ölçüde orijinal", "Modifiyeli", "Restore edilmiş", "Bilinmiyor"];
const STAT = ["taslak", "satista", "rezerve", "satildi"];
const SESSION_DAYS = 30;
const COOKIE = "vg_session";
const MAX_PHOTOS = 40;
const MAX_PHOTO_B64 = 8 * 1024 * 1024; // ~6 MB fotoğraf

const enc = new TextEncoder();
const json = (obj, status = 200, headers = {}) =>
  new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers } });
const fail = (msg, status = 400) => json({ ok: false, error: msg }, status);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, "0")).join("");

async function sha256(s) { return crypto.subtle.digest("SHA-256", enc.encode(s)); }
async function sameSecret(a, b) {
  const [x, y] = await Promise.all([sha256(String(a)), sha256(String(b))]);
  const u = new Uint8Array(x), v = new Uint8Array(y);
  let d = 0; for (let i = 0; i < u.length; i++) d |= u[i] ^ v[i];
  return d === 0;
}
async function hmacKey(env) {
  // Oturum imzası anahtar + şifreden türetilir: şifre değişirse tüm oturumlar düşer
  const raw = await sha256("vintagent-session|" + env.GITHUB_TOKEN + "|" + env.ADMIN_PASSWORD);
  return crypto.subtle.importKey("raw", raw, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
}
async function sign(env, exp) { return hex(await crypto.subtle.sign("HMAC", await hmacKey(env), enc.encode("v1." + exp))); }
async function makeSession(env) { const exp = Date.now() + SESSION_DAYS * 864e5; return `${exp}.${await sign(env, exp)}`; }
async function validSession(env, request) {
  const m = (request.headers.get("Cookie") || "").match(new RegExp(`(?:^|;\\s*)${COOKIE}=([0-9]+)\\.([0-9a-f]{64})`));
  if (!m) return false;
  const exp = Number(m[1]); if (!(exp > Date.now())) return false;
  return sameSecret(m[2], await sign(env, exp));
}
const cookie = (val, maxAge) => `${COOKIE}=${val}; Path=/api; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;

// ---- GitHub ----
function gh(env) {
  const o = env.GITHUB_OWNER || DEF.owner, r = env.GITHUB_REPO || DEF.repo, B = env.GITHUB_BRANCH || DEF.branch;
  const base = (env.GITHUB_API || "https://api.github.com") + `/repos/${o}/${r}`;
  async function call(path, opt = {}) {
    const res = await fetch(base + path, { ...opt, headers: {
      Authorization: `Bearer ${env.GITHUB_TOKEN}`, Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "vintagent-admin",
      ...(opt.body ? { "Content-Type": "application/json" } : {}) } });
    if (!res.ok) { const e = new Error(`GitHub ${res.status}: ${(await res.json().catch(() => ({}))).message || ""}`); e.status = res.status; throw e; }
    return res.status === 204 ? null : res.json();
  }
  const post = (p, body) => call(p, { method: "POST", body: JSON.stringify(body) });
  async function head() { return (await call(`/git/ref/heads/${B}`)).object.sha; }
  async function readList(ref) {
    try {
      const f = await call(`/contents/${DATA}?ref=${ref}`);
      const bin = atob(f.content.replace(/\n/g, ""));
      const j = JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, c => c.charCodeAt(0))));
      return Array.isArray(j) ? j : [];
    } catch (e) { if (e.status === 404) return []; throw e; }
  }
  // Fotoğraflar + liste tek commit; çakışırsa en güncel hâli okuyup tekrar dener
  async function commit({ mutate, add = [], message }) {
    const blobs = [];
    for (const f of add) blobs.push({ path: f.path, sha: (await post("/git/blobs", { content: f.b64, encoding: "base64" })).sha });
    for (let i = 0; i < 4; i++) {
      const h = await head();
      const tree0 = (await call(`/git/commits/${h}`)).tree.sha;
      const { list, del = [] } = mutate(await readList(h));
      const jb = await post("/git/blobs", { content: JSON.stringify(list, null, 2) + "\n", encoding: "utf-8" });
      const entries = [{ path: DATA, mode: "100644", type: "blob", sha: jb.sha }, ...blobs.map(b => ({ path: b.path, mode: "100644", type: "blob", sha: b.sha }))];
      const dels = del.map(p => ({ path: p, mode: "100644", type: "blob", sha: null }));
      let tree;
      try { tree = await post("/git/trees", { base_tree: tree0, tree: [...entries, ...dels] }); }
      catch { tree = await post("/git/trees", { base_tree: tree0, tree: entries }); } // silinecek dosya zaten yoksa
      const c = await post("/git/commits", { message, tree: tree.sha, parents: [h] });
      try { await call(`/git/refs/heads/${B}`, { method: "PATCH", body: JSON.stringify({ sha: c.sha }) }); return list; }
      catch (e) { if (e.status !== 422 && e.status !== 409) throw e; await sleep(400 * (i + 1)); }
    }
    throw new Error("Aynı anda başka bir değişiklik yapıldı, tekrar dene.");
  }
  return { head, readList, commit };
}

// ---- doğrulama ----
const str = (v, max) => { if (v == null) return null; const s = String(v).trim(); return s ? s.slice(0, max) : null; };
function clean(x) {
  const year = x.year === "" || x.year == null ? null : Number(x.year);
  const price = x.price === "" || x.price == null ? null : Number(x.price);
  if (year !== null && !(Number.isInteger(year) && year >= 1900 && year <= 2100)) throw new Error("Üretim yılı 1900–2100 arasında olmalı.");
  if (price !== null && !(Number.isFinite(price) && price >= 0 && price <= 1e9)) throw new Error("Fiyat geçersiz.");
  const o = {
    brand: str(x.brand, 80), model: str(x.model, 120), year, country: str(x.country, 60),
    category: CATS.includes(x.category) ? x.category : "Diğer",
    condition: CONDS.includes(x.condition) ? x.condition : null,
    originality: ORIG.includes(x.originality) ? x.originality : "Bilinmiyor",
    price: price === null ? null : Math.round(price),
    status: STAT.includes(x.status) ? x.status : "satista",
    featured: x.featured === true,
    specs: str(x.specs, 4000), description: str(x.description, 8000)
  };
  if (!o.brand || !o.model) throw new Error("Marka ve model zorunlu.");
  o.title = [o.year, o.brand, o.model].filter(Boolean).join(" ");
  return o;
}
const newId = () => crypto.randomUUID().replace(/-/g, "").slice(0, 12);

// ---- yönlendirme ----
export async function onRequest({ request, env, params }) {
  const route = [].concat(params.route || []).join("/");
  const method = request.method;
  if (!env.GITHUB_TOKEN || !env.ADMIN_PASSWORD) return fail("Sunucu ayarları eksik: Cloudflare'de GITHUB_TOKEN ve ADMIN_PASSWORD tanımlanmalı.", 503);
  if (method !== "GET" && request.headers.get("X-Vintagent") !== "1") return fail("Geçersiz istek.", 403);

  if (route === "login" && method === "POST") {
    const body = await request.json().catch(() => ({}));
    if (!(await sameSecret(body.password || "", env.ADMIN_PASSWORD))) { await sleep(1200); return fail("Şifre yanlış.", 401); }
    return json({ ok: true }, 200, { "Set-Cookie": cookie(await makeSession(env), SESSION_DAYS * 86400) });
  }
  if (route === "logout" && method === "POST") return json({ ok: true }, 200, { "Set-Cookie": cookie("", 0) });

  if (!(await validSession(env, request))) return fail("Giriş gerekli.", 401);
  const g = gh(env);

  try {
    if (route === "me" && method === "GET") return json({ ok: true });
    if (route === "list" && method === "GET") return json({ ok: true, items: await g.readList(await g.head()) });

    if (route === "save" && method === "POST") {
      const b = await request.json();

      if (b.op === "status") {
        if (!STAT.includes(b.status)) return fail("Geçersiz durum.");
        const items = await g.commit({ message: `Durum: ${b.status}`, mutate: l => {
          if (!l.some(i => i.id === b.id)) throw new Error("Kayıt bulunamadı.");
          return { list: l.map(i => i.id === b.id ? { ...i, status: b.status } : i) };
        } });
        return json({ ok: true, items });
      }

      if (b.op === "delete") {
        let name = "";
        const items = await g.commit({ message: "Sil", mutate: l => {
          const it = l.find(i => i.id === b.id); if (!it) throw new Error("Kayıt bulunamadı.");
          name = it.title || "";
          return { list: l.filter(i => i.id !== b.id), del: (it.photos || []).filter(p => /^images\//.test(p)) };
        } });
        return json({ ok: true, items, name });
      }

      if (b.op === "upsert") {
        const row = clean(b.item || {});
        const add = Array.isArray(b.add) ? b.add : [];
        const order = Array.isArray(b.photos) ? b.photos : [];
        if (order.length > MAX_PHOTOS || add.length > MAX_PHOTOS) return fail(`En fazla ${MAX_PHOTOS} fotoğraf.`);
        const id = typeof b.id === "string" && /^[a-z0-9]{6,40}$/.test(b.id) ? b.id : newId();
        const year = new Date().getFullYear();
        const files = add.map((b64, k) => {
          if (typeof b64 !== "string" || b64.length > MAX_PHOTO_B64 || !b64.startsWith("/9j/")) throw new Error("Fotoğraf okunamadı (JPEG olmalı).");
          return { path: `images/${year}/${id}-${newId().slice(0, 6)}${k}.jpg`, b64 };
        });
        const items = await g.commit({
          message: (b.id ? "Düzenle: " : "Yeni: ") + row.title, add: files,
          mutate: l => {
            const old = l.find(i => i.id === id);
            const oldPhotos = old?.photos || [];
            // Sadece bu ilanın kendi fotoğrafları tutulabilir ya da silinebilir
            const photos = order.map(p => typeof p?.add === "number" ? files[p.add]?.path : oldPhotos.includes(p?.path) ? p.path : null).filter(Boolean);
            const item = { id, ...row, photos, created_at: old?.created_at || new Date().toISOString() };
            let rest = l.filter(i => i.id !== id);
            if (item.featured) rest = rest.map(i => i.featured ? { ...i, featured: false } : i);
            return { list: [item, ...rest], del: oldPhotos.filter(p => !photos.includes(p) && /^images\//.test(p)) };
          }
        });
        return json({ ok: true, items, id });
      }
      return fail("Bilinmeyen işlem.");
    }
    return fail("Bulunamadı.", 404);
  } catch (e) {
    const auth = e.status === 401 || e.status === 403;
    return fail(auth ? "GitHub anahtarı geçersiz ya da süresi dolmuş. Cloudflare'deki GITHUB_TOKEN yenilenmeli." : e.message, auth ? 502 : 500);
  }
}
