// Lecture de fichiers Excel (.xlsx) et CSV sans dépendance.
// .xlsx = archive ZIP de fichiers XML : on lit le répertoire central, on décompresse
// (DecompressionStream « deflate-raw », intégré aux navigateurs) puis on lit les feuilles.
// Résultat : [{ name, rows: [[valeur, …], …] }] ; une valeur est un nombre, un texte, ou une
// date « AAAA-MM-JJ » quand la cellule a un format de date.

async function unzip(buf) {
  const dv = new DataView(buf), u8 = new Uint8Array(buf);
  let eocd = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 66000); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error("Ce fichier n'est pas un classeur Excel (.xlsx) valide.");
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const files = new Map(), dec = new TextDecoder();
  for (let n = 0; n < count; n++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
    const nlen = dv.getUint16(p + 28, true), xlen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true);
    const name = dec.decode(u8.subarray(p + 46, p + 46 + nlen));
    files.set(name, { method, csize, local });
    p += 46 + nlen + xlen + clen;
  }
  return async (name) => {
    const f = files.get(name);
    if (!f) return null;
    const start = f.local + 30 + dv.getUint16(f.local + 26, true) + dv.getUint16(f.local + 28, true);
    const data = u8.subarray(start, start + f.csize);
    if (f.method === 0) return dec.decode(data);
    if (f.method !== 8) throw new Error("Compression non gérée dans ce fichier.");
    const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
    return await new Response(stream).text();
  };
}

const xml = (s) => new DOMParser().parseFromString(s, "application/xml");
const byTag = (node, tag) => [...node.getElementsByTagNameNS("*", tag)];
const DATE_IDS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47]);

// Numéro de série Excel -> AAAA-MM-JJ (calcul en jours, sans fuseau horaire)
export function serialToYmd(n) {
  const ms = Math.round((n - 25569) * 86400000); // 25569 = 1970-01-01
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
}

function colIndex(ref) {
  let n = 0;
  for (const ch of ref.replace(/\d+/g, "")) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

export async function readXlsx(buf) {
  const get = await unzip(buf);
  const wb = await get("xl/workbook.xml");
  if (!wb) throw new Error("Classeur Excel illisible (workbook.xml absent).");
  const rels = xml((await get("xl/_rels/workbook.xml.rels")) ?? "<r/>");
  const target = new Map(byTag(rels, "Relationship").map((r) => [r.getAttribute("Id"), r.getAttribute("Target")]));
  const ssXml = await get("xl/sharedStrings.xml");
  const shared = ssXml ? byTag(xml(ssXml), "si").map((si) => byTag(si, "t").map((t) => t.textContent).join("")) : [];
  // Styles : quelles cellules sont des dates
  const stXml = await get("xl/styles.xml");
  const dateStyle = [];
  if (stXml) {
    const st = xml(stXml);
    const custom = new Map(byTag(st, "numFmt").map((f) => [+f.getAttribute("numFmtId"), f.getAttribute("formatCode") || ""]));
    const xfs = byTag(st, "cellXfs")[0];
    if (xfs) for (const xf of [...xfs.children]) {
      const id = +xf.getAttribute("numFmtId");
      const code = (custom.get(id) || "").replace(/"[^"]*"|\[[^\]]*\]/g, "");
      dateStyle.push(DATE_IDS.has(id) || (/[dy]/i.test(code) && !/0/.test(code.replace(/[dmyhs]/gi, ""))) );
    }
  }
  const out = [];
  for (const sh of byTag(xml(wb), "sheet")) {
    const rid = sh.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id") || sh.getAttribute("r:id");
    let path = target.get(rid) || "";
    path = path.startsWith("/") ? path.slice(1) : "xl/" + path.replace(/^\.\//, "");
    const sx = await get(path);
    if (!sx) continue;
    const rows = [];
    for (const r of byTag(xml(sx), "row")) {
      const ri = (+r.getAttribute("r") || rows.length + 1) - 1;
      const row = (rows[ri] = []);
      let ci = 0;
      for (const c of byTag(r, "c")) {
        const ref = c.getAttribute("r");
        if (ref) ci = colIndex(ref);
        const t = c.getAttribute("t"), s = +(c.getAttribute("s") || 0);
        const vEl = byTag(c, "v")[0];
        let v = vEl ? vEl.textContent : null;
        if (t === "s") v = shared[+v] ?? "";
        else if (t === "inlineStr") v = byTag(c, "t").map((x) => x.textContent).join("");
        else if (t === "b") v = v === "1";
        else if (t === "str" || t === "e") v = v ?? "";
        else if (v != null) { v = Number(v); if (dateStyle[s] && Number.isFinite(v)) v = serialToYmd(v); }
        row[ci++] = v;
      }
    }
    out.push({ name: sh.getAttribute("name"), rows: Array.from(rows, (r) => r ?? []) });
  }
  return out;
}

// CSV : séparateur détecté (; , ou tabulation), guillemets gérés
export function readCsv(text) {
  text = text.replace(/^﻿/, "");
  const first = text.split(/\r?\n/)[0] ?? "";
  const sep = [";", "\t", ","].map((c) => [c, first.split(c).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = [];
  let row = [], cur = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') q = false;
      else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === sep) { row.push(cur); cur = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cur); rows.push(row); row = []; cur = "";
    } else cur += ch;
  }
  if (cur !== "" || row.length) { row.push(cur); rows.push(row); }
  return [{ name: "CSV", rows }];
}

export async function readSpreadsheet(file) {
  if (/\.csv$|\.txt$/i.test(file.name)) return readCsv(await file.text());
  if (/\.xls$/i.test(file.name)) throw new Error("Ancien format .xls : ouvre-le dans Excel et enregistre-le en .xlsx (ou en CSV).");
  return readXlsx(await file.arrayBuffer());
}

// Valeurs saisies : « 1 234,56 € », « 12,5 % », nombres Excel…
export function toNum(v) {
  if (v == null || v === "") return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  let s = String(v).replace(/[\s  €$£%]/g, "").replace(/[A-Za-z]+$/, "");
  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) s = s.replace(/\./g, "");
  s = s.replace(",", ".");
  const n = Number(s);
  return s !== "" && Number.isFinite(n) ? n : null;
}
export function toDate(v) {
  if (v == null || v === "") return null;
  if (typeof v === "number") return v > 20000 && v < 80000 ? serialToYmd(v) : null;
  const s = String(v).trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/);
  if (m) { const y = m[3].length === 2 ? "20" + m[3] : m[3]; return `${y}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`; }
  return null;
}
export const toText = (v) => (v == null ? "" : String(v).trim());
