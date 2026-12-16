// Vintagent yönetim API'si (Cloudflare Pages Functions)
//
// Gizli değerler Cloudflare'de ayarlanır (Settings → Variables and Secrets):
//   GITHUB_TOKEN    : "vintagent" ve "vintagent-ozel" depolarına "Contents: Read and write" izinli GitHub anahtarı
//   ADMIN_PASSWORD  : Erkan abinin panel şifresi
// İsteğe bağlı: GITHUB_OWNER, GITHUB_REPO, PRIVATE_REPO, GITHUB_BRANCH (varsayılanlar aşağıda)
//
// İlanlar herkese açık depoda (data/listings.json), alış/satış/kâr bilgileri GİZLİ depoda (finance.json) durur.
// Tarayıcı GitHub anahtarını hiçbir zaman görmez. Şifre doğruysa 30 günlük imzalı bir oturum çerezi verilir.

const DEF = { owner: "halilvarlik", repo: "vintagent", priv: "vintagent-ozel", branch: "main" };
const CATS = ["Elektro Gitar", "Bas Gitar", "Akustik Gitar", "Amfi", "Pedal", "Preamp", "Diğer"];
const CONDS = ["Mint", "Excellent", "Very Good", "Good", "Fair", "Project"];
const ORIG = ["Tamamen orijinal", "Büyük ölçüde orijinal", "Modifiyeli", "Restore edilmiş", "Bilinmiyor"];
const STAT = ["taslak", "satista", "rezerve", "satildi"];
const SESSION_DAYS = 30;
const COOKIE = "vg_session";
const MAX_PHOTOS = 40;
const MAX_PHOTO_B64 = 8 * 1024 * 1024; // ~6 MB fotoğraf
const MAX_IMPORT = 1000;

const enc = new TextEncoder();
const json = (obj, status = 200, headers = {}) =>
  new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers } });
const fail = (msg, status = 400) => json({ ok: false, error: msg }, status);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, "0")).join("");
const b64utf8 = s => { const u = enc.encode(s); let bin = ""; for (let i = 0; i < u.length; i += 0x8000) bin += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(bin); };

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

// ---- GitHub: bir depodaki tek bir JSON dosyasını okuyup tek commit'le yazar ----
function store(env, which) {
  const o = env.GITHUB_OWNER || DEF.owner, B = env.GITHUB_BRANCH || DEF.branch;
  const r = which === "private" ? (env.PRIVATE_REPO || DEF.priv) : (env.GITHUB_REPO || DEF.repo);
  const file = which === "private" ? "finance.json" : "data/listings.json";
  const empty = () => (which === "private" ? {} : []);
  const base = (env.GITHUB_API || "https://api.github.com") + `/repos/${o}/${r}`;
  async function call(path, opt = {}) {
    const res = await fetch(base + path, { ...opt, headers: {
      Authorization: `Bearer ${env.GITHUB_TOKEN}`, Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "vintagent-admin",
      ...(opt.body ? { "Content-Type": "application/json" } : {}) } });
    if (!res.ok) { const e = new Error(`GitHub (${r}) ${res.status}: ${(await res.json().catch(() => ({}))).message || ""}`); e.status = res.status; throw e; }
    return res.status === 204 ? null : res.json();
  }
  const post = (p, body) => call(p, { method: "POST", body: JSON.stringify(body) });
  async function head() {
    try { return (await call(`/git/ref/heads/${B}`)).object.sha; }
    catch (e) { if (e.status === 404 || e.status === 409) return null; throw e; } // boş depo
  }
  async function read(ref) {
    if (!ref) return empty();
    try {
      const f = await call(`/contents/${file}?ref=${ref}`);
      const bin = atob(f.content.replace(/\n/g, ""));
      const j = JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, c => c.charCodeAt(0))));
      return which === "private" ? (j && typeof j === "object" && !Array.isArray(j) ? j : {}) : (Array.isArray(j) ? j : []);
    } catch (e) { if (e.status === 404) return empty(); throw e; }
  }
  // mutate(data) → { data, del?: [silinecek dosya yolları] }
  async function commit({ mutate, add = [], message }) {
    const blobs = [];
    for (let i = 0; i < 4; i++) {
      const h = await head();
      if (!h) { // tamamen boş depo: ilk dosyayı contents API ile oluştur
        const { data } = mutate(empty());
        await call(`/contents/${file}`, { method: "PUT", body: JSON.stringify({ message, content: b64utf8(JSON.stringify(data, null, 2) + "\n"), branch: B }) });
        return data;
      }
      if (!blobs.length) for (const f of add) blobs.push({ path: f.path, sha: (await post("/git/blobs", { content: f.b64, encoding: "base64" })).sha });
      const tree0 = (await call(`/git/commits/${h}`)).tree.sha;
      const { data, del = [] } = mutate(await read(h));
      const jb = await post("/git/blobs", { content: JSON.stringify(data, null, 2) + "\n", encoding: "utf-8" });
      const entries = [{ path: file, mode: "100644", type: "blob", sha: jb.sha }, ...blobs.map(b => ({ path: b.path, mode: "100644", type: "blob", sha: b.sha }))];
      const dels = del.map(p => ({ path: p, mode: "100644", type: "blob", sha: null }));
      let tree;
      try { tree = await post("/git/trees", { base_tree: tree0, tree: [...entries, ...dels] }); }
      catch { tree = await post("/git/trees", { base_tree: tree0, tree: entries }); } // silinecek dosya zaten yoksa
      const c = await post("/git/commits", { message, tree: tree.sha, parents: [h] });
      try { await call(`/git/refs/heads/${B}`, { method: "PATCH", body: JSON.stringify({ sha: c.sha }) }); return data; }
      catch (e) { if (e.status !== 422 && e.status !== 409) throw e; await sleep(400 * (i + 1)); }
    }
    throw new Error("Aynı anda başka bir değişiklik yapıldı, tekrar dene.");
  }
  return { head, read, commit };
}

// ---- doğrulama ----
const str = (v, max) => { if (v == null) return null; const s = String(v).trim(); return s ? s.slice(0, max) : null; };
const money = (v, label) => {
  if (v === "" || v == null) return null;
  const n = Number(v);
  if (!(Number.isFinite(n) && n >= 0 && n <= 1e10)) throw new Error(`${label} geçersiz.`);
  return Math.round(n);
};
const day = (v, label) => {
  if (v === "" || v == null) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(v))) throw new Error(`${label} geçersiz.`);
  return String(v);
};
const rate = v => { const n = Number(v); return v === "" || v == null || !(n > 0 && n < 1e6) ? null : +n.toFixed(4); };
function clean(x) {
  const year = x.year === "" || x.year == null ? null : Number(x.year);
  if (year !== null && !(Number.isInteger(year) && year >= 1900 && year <= 2100)) throw new Error("Üretim yılı 1900–2100 arasında olmalı.");
  const o = {
    brand: str(x.brand, 80), model: str(x.model, 120), year, country: str(x.country, 60),
    category: CATS.includes(x.category) ? x.category : "Diğer",
    condition: CONDS.includes(x.condition) ? x.condition : null,
    originality: ORIG.includes(x.originality) ? x.originality : "Bilinmiyor",
    price: money(x.price, "Fiyat"),
    currency: CUR.includes(x.currency) ? x.currency : "TRY",
    status: STAT.includes(x.status) ? x.status : "satista",
    featured: x.featured === true,
    specs: str(x.specs, 4000), description: str(x.description, 8000)
  };
  if (!o.brand || !o.model) throw new Error("Marka ve model zorunlu.");
  o.title = [o.year, o.brand, o.model].filter(Boolean).join(" ");
  return o;
}
// Gizli alış/satış bilgisi: sadece bu alanlar kabul edilir
function cleanFin(f = {}) {
  return {
    cost: money(f.cost, "Alış fiyatı"), cost_date: day(f.cost_date, "Alış tarihi"),
    expenses: money(f.expenses, "Masraf"),
    sale_price: money(f.sale_price, "Satış fiyatı"), sale_date: day(f.sale_date, "Satış tarihi"),
    sale_rate: rate(f.sale_rate), sale_currency: CUR.includes(f.sale_currency) && f.sale_currency !== "TRY" ? f.sale_currency : null,
    note: str(f.note, 1000)
  };
}
const newId = () => crypto.randomUUID().replace(/-/g, "").slice(0, 12);

// ---- döviz kuru (herkese açık) ----
// Önce TCMB'nin günlük kuru (döviz satış), olmazsa iki ücretsiz yedek kaynak. 30 dakika önbellekte tutulur.
const CUR = ["TRY", "USD", "EUR"];
async function fetchRates() {
  const ok = r => r && r.USD > 1 && r.EUR > 1;
  const tries = [
    async () => {
      const t = await (await fetch("https://www.tcmb.gov.tr/kurlar/today.xml", { cf: { cacheTtl: 1800 } })).text();
      const pick = c => { const m = t.match(new RegExp(`CurrencyCode="${c}"[\\s\\S]*?<ForexSelling>([\\d.]+)</ForexSelling>`)); return m ? Number(m[1]) : null; };
      const d = (t.match(/Tarih="(\d{2})\.(\d{2})\.(\d{4})"/) || []);
      return { USD: pick("USD"), EUR: pick("EUR"), date: d[3] ? `${d[3]}-${d[2]}-${d[1]}` : null, source: "TCMB" };
    },
    async () => {
      const j = await (await fetch("https://open.er-api.com/v6/latest/TRY", { cf: { cacheTtl: 1800 } })).json();
      return { USD: 1 / j.rates.USD, EUR: 1 / j.rates.EUR, date: new Date(j.time_last_update_unix * 1000).toISOString().slice(0, 10), source: "ExchangeRate-API" };
    },
    async () => {
      const j = await (await fetch("https://api.frankfurter.app/latest?from=USD&to=TRY,EUR", { cf: { cacheTtl: 1800 } })).json();
      return { USD: j.rates.TRY, EUR: j.rates.TRY / j.rates.EUR, date: j.date, source: "ECB" };
    }
  ];
  for (const t of tries) { try { const r = await t(); if (ok(r)) return { ...r, USD: +r.USD.toFixed(4), EUR: +r.EUR.toFixed(4) }; } catch {} }
  return null;
}
async function rateResponse() {
  const cache = typeof caches !== "undefined" ? caches.default : null, key = new Request("https://vintagent.internal/kur/v1");
  if (cache) { const hit = await cache.match(key); if (hit) return hit; }
  const r = await fetchRates();
  if (!r) return fail("Kur alınamadı.", 503);
  const res = json({ ok: true, ...r, fetched_at: new Date().toISOString() }, 200, { "Cache-Control": "public, max-age=900" });
  if (cache) await cache.put(key, new Response(res.clone().body, { headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "public, max-age=1800" } }));
  return res;
}

// ---- yönlendirme ----
export async function onRequest({ request, env, params }) {
  const route = [].concat(params.route || []).join("/");
  const method = request.method;
  if (route === "kur" && method === "GET") return rateResponse();
  if (!env.GITHUB_TOKEN || !env.ADMIN_PASSWORD) return fail("Sunucu ayarları eksik: Cloudflare'de GITHUB_TOKEN ve ADMIN_PASSWORD tanımlanmalı.", 503);
  if (method !== "GET" && request.headers.get("X-Vintagent") !== "1") return fail("Geçersiz istek.", 403);

  if (route === "login" && method === "POST") {
    const body = await request.json().catch(() => ({}));
    if (!(await sameSecret(body.password || "", env.ADMIN_PASSWORD))) { await sleep(1200); return fail("Şifre yanlış.", 401); }
    return json({ ok: true }, 200, { "Set-Cookie": cookie(await makeSession(env), SESSION_DAYS * 86400) });
  }
  if (route === "logout" && method === "POST") return json({ ok: true }, 200, { "Set-Cookie": cookie("", 0) });

  if (!(await validSession(env, request))) return fail("Giriş gerekli.", 401);
  const pub = store(env, "public"), priv = store(env, "private");
  const now = () => new Date().toISOString();

  // Bir ilanın gizli kaydını günceller (ilan adı ve kategorisi raporda kullanılmak üzere kopyalanır)
  const saveFin = (id, patch, snap, message) => priv.commit({ message, mutate: fin => {
    const old = fin[id] || {};
    fin[id] = { ...old, ...patch, ...(snap ? { title: snap.title, category: snap.category, list_price: snap.price ?? null, list_currency: snap.currency || "TRY" } : {}), updated_at: now() };
    return { data: fin };
  } });

  try {
    if (route === "me" && method === "GET") return json({ ok: true });
    if (route === "list" && method === "GET") {
      const [items, finance] = await Promise.all([pub.read(await pub.head()), priv.read(await priv.head())]);
      return json({ ok: true, items, finance });
    }

    if (route === "save" && method === "POST") {
      const b = await request.json();

      if (b.op === "status") {
        if (!STAT.includes(b.status)) return fail("Geçersiz durum.");
        const fin = b.finance ? cleanFin(b.finance) : null;
        let snap = null;
        const items = await pub.commit({ message: `Durum: ${b.status}`, mutate: l => {
          const it = l.find(i => i.id === b.id); if (!it) throw new Error("Kayıt bulunamadı.");
          snap = { ...it, status: b.status };
          return { data: l.map(i => i.id === b.id ? snap : i) };
        } });
        let finance;
        if (fin) {
          const patch = {}; for (const k of ["sale_price", "sale_date", "sale_rate", "sale_currency"]) if (k in (b.finance || {})) patch[k] = fin[k];
          finance = await saveFin(b.id, patch, snap, `Satış: ${snap.title}`);
        }
        return json({ ok: true, items, ...(finance ? { finance } : {}) });
      }

      if (b.op === "delete") {
        let snap = null;
        const items = await pub.commit({ message: "Sil", mutate: l => {
          const it = l.find(i => i.id === b.id); if (!it) throw new Error("Kayıt bulunamadı.");
          snap = it;
          return { data: l.filter(i => i.id !== b.id), del: (it.photos || []).filter(p => /^images\//.test(p)) };
        } });
        // Satılmış ilanın muhasebe kaydı silinmez, "ilan silindi" olarak işaretlenir; satılmamışsa kayıt da kaldırılır
        const finance = await priv.commit({ message: `İlan silindi: ${snap.title || ""}`, mutate: fin => {
          const f = fin[b.id];
          if (f && f.sale_price != null) fin[b.id] = { ...f, deleted: true, title: snap.title, category: snap.category, updated_at: now() };
          else if (f) delete fin[b.id];
          return { data: fin };
        } });
        return json({ ok: true, items, finance });
      }

      if (b.op === "upsert") {
        const row = clean(b.item || {});
        const fin = b.finance ? cleanFin(b.finance) : null;
        const add = Array.isArray(b.add) ? b.add : [];
        const order = Array.isArray(b.photos) ? b.photos : [];
        if (order.length > MAX_PHOTOS || add.length > MAX_PHOTOS) return fail(`En fazla ${MAX_PHOTOS} fotoğraf.`);
        const id = typeof b.id === "string" && /^[a-z0-9]{6,40}$/.test(b.id) ? b.id : newId();
        const year = new Date().getFullYear();
        const files = add.map((b64, k) => {
          if (typeof b64 !== "string" || b64.length > MAX_PHOTO_B64 || !b64.startsWith("/9j/")) throw new Error("Fotoğraf okunamadı (JPEG olmalı).");
          return { path: `images/${year}/${id}-${newId().slice(0, 6)}${k}.jpg`, b64 };
        });
        let saved = null;
        const items = await pub.commit({
          message: (b.id ? "Düzenle: " : "Yeni: ") + row.title, add: files,
          mutate: l => {
            const old = l.find(i => i.id === id);
            const oldPhotos = old?.photos || [];
            // Sadece bu ilanın kendi fotoğrafları tutulabilir ya da silinebilir
            const photos = order.map(p => typeof p?.add === "number" ? files[p.add]?.path : oldPhotos.includes(p?.path) ? p.path : null).filter(Boolean);
            saved = { id, ...row, photos, created_at: old?.created_at || now() };
            let rest = l.filter(i => i.id !== id);
            if (saved.featured) rest = rest.map(i => i.featured ? { ...i, featured: false } : i);
            return { data: [saved, ...rest], del: oldPhotos.filter(p => !photos.includes(p) && /^images\//.test(p)) };
          }
        });
        const finance = fin ? await saveFin(id, fin, saved, `Kayıt: ${saved.title}`) : undefined;
        return json({ ok: true, items, id, ...(finance ? { finance } : {}) });
      }
      // Excel'den toplu aktarım. Her satır { key, item, finance, publish }.
      // key: satırın kimliği (marka+model+yıl+alış). Aynı Excel tekrar yüklenirse aynı satır ikinci kez eklenmez,
      // sadece yeni doldurulan alanlar (satış fiyatı, satış tarihi, masraf, not) güncellenir.
      if (b.op === "import") {
        const rows = Array.isArray(b.rows) ? b.rows : [];
        if (!rows.length) return fail("Aktarılacak satır yok.");
        if (rows.length > MAX_IMPORT) return fail(`Tek seferde en fazla ${MAX_IMPORT} satır aktarılabilir.`);
        const prep = rows.map((r, n) => {
          try {
            const key = str(r.key, 300); if (!key) throw new Error("satır anahtarı yok");
            const item = clean({ ...(r.item || {}), featured: false });
            const fin = cleanFin(r.finance || {});
            const sold = fin.sale_price != null || r.sold === true;
            item.status = sold ? "satildi" : "taslak";
            return { key, item, fin, sold, publish: !sold || r.publish === true };
          } catch (e) { throw new Error(`${n + 1}. satır: ${e.message}`); }
        });
        // Aynı dosyada tekrarlanan satırlar tek kayıt sayılır
        const seen = new Set(), uniq = prep.filter(p => !seen.has(p.key) && seen.add(p.key));
        const byKey0 = {}; for (const [id, f] of Object.entries(await priv.read(await priv.head()))) if (f.import_key) byKey0[f.import_key] = id;
        for (const p of uniq) { p.id = byKey0[p.key] || newId(); p.isNew = !byKey0[p.key]; }
        const stamp = now(), FILL = ["cost", "cost_date", "expenses", "sale_price", "sale_date", "note"];
        const stats = { added: 0, updated: 0, same: 0 };
        const finance = await priv.commit({ message: `Excel'den aktarım (${uniq.length} satır)`, mutate: fin => {
          stats.added = stats.updated = stats.same = 0;
          for (const p of uniq) {
            const old = fin[p.id];
            if (!old) {
              fin[p.id] = { ...p.fin, import_key: p.key, imported: true, title: p.item.title, category: p.item.category, list_price: p.item.price, updated_at: stamp };
              stats.added++; continue;
            }
            const patch = {};
            for (const k of FILL) if (p.fin[k] != null && p.fin[k] !== old[k]) patch[k] = p.fin[k];
            if (Object.keys(patch).length) { fin[p.id] = { ...old, ...patch, updated_at: stamp }; stats.updated++; p.changedSale = "sale_price" in patch; }
            else stats.same++;
          }
          return { data: fin };
        } });
        // İlanlar: yeni satırlar taslak (ya da satılmışsa isteğe bağlı arşiv) olarak eklenir;
        // önceden aktarılmış bir ilanın Excel'de satış fiyatı yeni yazıldıysa ilan "Satıldı" yapılır.
        const toAdd = uniq.filter(p => p.isNew && p.publish), toSell = uniq.filter(p => !p.isNew && p.changedSale && p.sold);
        let items;
        if (toAdd.length || toSell.length) {
          items = await pub.commit({ message: `Excel'den aktarım: ${toAdd.length} yeni ilan`, mutate: l => {
            const ids = new Set(l.map(i => i.id)), sell = new Set(toSell.map(p => p.id));
            const fresh = toAdd.filter(p => !ids.has(p.id)).map(p => ({ id: p.id, ...p.item, photos: [], created_at: stamp }));
            return { data: [...fresh, ...l.map(i => sell.has(i.id) && i.status !== "satildi" ? { ...i, status: "satildi" } : i)] };
          } });
        } else items = await pub.read(await pub.head());
        return json({ ok: true, items, finance, stats });
      }
      return fail("Bilinmeyen işlem.");
    }
    return fail("Bulunamadı.", 404);
  } catch (e) {
    const auth = e.status === 401 || e.status === 403;
    const missing = e.status === 404 && /vintagent-ozel|PRIVATE/i.test(e.message);
    return fail(auth ? "GitHub anahtarı geçersiz, süresi dolmuş ya da bir depoya erişim izni yok. Cloudflare'deki GITHUB_TOKEN kontrol edilmeli."
      : missing ? "Gizli kayıt deposu (vintagent-ozel) bulunamadı ya da anahtarın ona erişimi yok." : e.message, auth || missing ? 502 : 500);
  }
}
