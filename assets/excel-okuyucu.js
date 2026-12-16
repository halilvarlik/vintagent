// Vintagent: Excel (.xlsx) ve CSV okuyucu. Dış kütüphane kullanmaz, dosya bilgisayardan dışarı çıkmaz.
// VGExcel.read(file) → { sheets: [{ name, rows: [[hücre, ...], ...] }] }
// Tarih biçimli hücreler "YYYY-MM-DD" metni olarak döner.
window.VGExcel = (() => {
  const u16 = (b, o) => b[o] | (b[o + 1] << 8);
  const u32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;

  async function unzip(buf) {
    const b = new Uint8Array(buf);
    let e = -1;
    for (let i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) if (u32(b, i) === 0x06054b50) { e = i; break; }
    if (e < 0) throw new Error("Dosya okunamadı. Excel dosyası (.xlsx) ya da CSV olmalı.");
    const n = u16(b, e + 10); let p = u32(b, e + 16);
    const files = {};
    for (let k = 0; k < n; k++) {
      if (u32(b, p) !== 0x02014b50) break;
      const method = u16(b, p + 10), size = u32(b, p + 20), nl = u16(b, p + 28), xl = u16(b, p + 30), cl = u16(b, p + 32), off = u32(b, p + 42);
      const name = new TextDecoder().decode(b.subarray(p + 46, p + 46 + nl));
      files[name] = { method, size, off };
      p += 46 + nl + xl + cl;
    }
    return async name => {
      const f = files[name]; if (!f) return null;
      const start = f.off + 30 + u16(b, f.off + 26) + u16(b, f.off + 28);
      const raw = b.subarray(start, start + f.size);
      if (f.method === 0) return new TextDecoder().decode(raw);
      if (f.method !== 8) throw new Error("Desteklenmeyen sıkıştırma.");
      const s = new Blob([raw]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
      return new Response(s).text();
    };
  }

  const xml = s => new DOMParser().parseFromString(s, "application/xml");
  const tags = (n, t) => [...n.getElementsByTagNameNS("*", t)];
  const BUILTIN_DATE = new Set([14, 15, 16, 17, 22, 27, 28, 29, 30, 31, 34, 35, 36, 50, 51, 52, 53, 54, 55, 56, 57, 58]);
  const pad = n => String(n).padStart(2, "0");
  function serialToDate(v, d1904) {
    const ms = Math.round((v + (d1904 ? 1462 : 0) - 25569) * 864e5);
    const d = new Date(ms);
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  }
  const colIndex = ref => { let n = 0; for (const ch of ref.replace(/\d+$/, "")) n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1; };

  async function readXlsx(buf) {
    const get = await unzip(buf);
    const wb = xml(await get("xl/workbook.xml") || "");
    if (!tags(wb, "sheet").length) throw new Error("Dosyada sayfa bulunamadı.");
    const d1904 = tags(wb, "workbookPr").some(x => /^(1|true)$/.test(x.getAttribute("date1904") || ""));
    const rels = {};
    const relsXml = await get("xl/_rels/workbook.xml.rels");
    if (relsXml) for (const r of tags(xml(relsXml), "Relationship")) rels[r.getAttribute("Id")] = r.getAttribute("Target");
    const ss = [];
    const ssXml = await get("xl/sharedStrings.xml");
    if (ssXml) for (const si of tags(xml(ssXml), "si")) ss.push(tags(si, "t").filter(t => !t.parentNode || t.parentNode.localName !== "rPh").map(t => t.textContent).join(""));
    const dateStyle = [];
    const stXml = await get("xl/styles.xml");
    if (stXml) {
      const st = xml(stXml), custom = {};
      for (const f of tags(st, "numFmt")) custom[f.getAttribute("numFmtId")] = f.getAttribute("formatCode") || "";
      const xfs = tags(st, "cellXfs")[0];
      if (xfs) for (const x of [...xfs.children].filter(c => c.localName === "xf")) {
        const id = +x.getAttribute("numFmtId") || 0;
        const code = (custom[id] || "").replace(/"[^"]*"|\[[^\]]*\]|\\./g, "");
        dateStyle.push(BUILTIN_DATE.has(id) || (id >= 164 && /[dmy]/i.test(code) && !/^[#0.,%\s]*$/.test(code)));
      }
    }
    const sheets = [];
    for (const sh of tags(wb, "sheet")) {
      const rid = sh.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id") || sh.getAttribute("r:id");
      let target = rels[rid] || ""; if (!target) continue;
      target = target.startsWith("/") ? target.slice(1) : "xl/" + target.replace(/^\.\//, "");
      const sx = await get(target); if (!sx) continue;
      const rows = [];
      for (const row of tags(xml(sx), "row")) {
        const r = (+row.getAttribute("r") || rows.length + 1) - 1, out = [];
        let ci = 0;
        for (const c of [...row.children].filter(c => c.localName === "c")) {
          const ref = c.getAttribute("r"); if (ref) ci = colIndex(ref);
          const t = c.getAttribute("t"), s = +c.getAttribute("s") || 0;
          const v = tags(c, "v")[0]?.textContent;
          let val = null;
          if (t === "s") val = ss[+v] ?? "";
          else if (t === "inlineStr") val = tags(c, "t").map(x => x.textContent).join("");
          else if (t === "str" || t === "e") val = v ?? "";
          else if (t === "b") val = v === "1" ? "DOĞRU" : "YANLIŞ";
          else if (v != null && v !== "") { const num = Number(v); val = dateStyle[s] && num > 0 && num < 2958466 ? serialToDate(num, d1904) : num; }
          out[ci++] = val;
        }
        rows[r] = out;
      }
      sheets.push({ name: sh.getAttribute("name") || "Sayfa", rows: Array.from(rows, x => x || []) });
    }
    return { sheets };
  }

  function readCsv(buf) {
    let text;
    try { text = new TextDecoder("utf-8", { fatal: true }).decode(buf); } catch { text = new TextDecoder("windows-1254").decode(buf); }
    text = text.replace(/^﻿/, "");
    const first = text.split(/\r?\n/)[0] || "";
    const delim = [";", "\t", ","].map(d => [d, first.split(d).length]).sort((a, b) => b[1] - a[1])[0][0];
    const rows = []; let row = [], cell = "", q = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q) { if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; }
      else if (ch === '"') q = true;
      else if (ch === delim) { row.push(cell); cell = ""; }
      else if (ch === "\n" || ch === "\r") { if (ch === "\r" && text[i + 1] === "\n") i++; row.push(cell); rows.push(row); row = []; cell = ""; }
      else cell += ch;
    }
    if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
    return { sheets: [{ name: "CSV", rows }] };
  }

  async function read(file) {
    const buf = await file.arrayBuffer();
    const head = new Uint8Array(buf.slice(0, 4));
    if (head[0] === 0x50 && head[1] === 0x4b) return readXlsx(buf);
    if (head[0] === 0xd0 && head[1] === 0xcf) throw new Error("Bu eski Excel biçimi (.xls). Excel'de Dosya → Farklı Kaydet → \"Excel Çalışma Kitabı (.xlsx)\" seçip tekrar dene.");
    return readCsv(buf);
  }
  return { read };
})();
