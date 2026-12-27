"use strict";
// An Excel workbook (.xlsx) as CSV text, with nothing but node:zlib. Reads the first sheet that has an order and a SKU
// column (the caller says what that means), turning shared and inline strings, numbers and dates into text. Dates come out
// as "YYYY-MM-DD HH:MM:SS" (or "YYYY-MM-DD" when the cell has no clock time) on the workbook's own calendar, 1900 or 1904,
// computed in UTC so the machine's time zone cannot move a time.
//
// Bad files: a part of the workbook that unpacks beyond LIMITS.part is refused (a zip can claim any size, so the inflate step
// stops at the bound whatever the file says), a workbook with a DOCTYPE or an entity declaration is refused (no entity is ever
// expanded, only the five XML ones and character numbers), and only the parts that are needed are unpacked: the workbook
// list, its relations, the styles, the shared strings and the sheets read. A password-protected workbook is not a zip at
// all (Office wraps it in an older container) and gets one sentence.
//
// The browser needs the same, with one change: only inflate() uses node:zlib, and there it becomes DecompressionStream("deflate-raw"),
// which is asynchronous, so toCsv would become async too. Nothing else here is Node-specific (bytes are a Uint8Array).
const zlib = require("node:zlib");

// part: unpacked bytes of one XML part (a 176 MB sheet of 540,000 rows converts in 6 s and about 0.7 GB peak memory); rows: all order sheets together.
const LIMITS = { part: 256 * 2 ** 20, entries: 500, rows: 2000000 };
const MB = (n) => Math.round(n / 2 ** 20);

/** The one step that needs zlib: raw deflate bytes to bytes, never above max (it throws a RangeError instead). */
function inflate(bytes, max) { return zlib.inflateRawSync(bytes, { maxOutputLength: max }); }

// A part of the workbook above the bound. size is the unpacked size when the directory says it (it can lie, then it is absent).
class TooBig extends Error {
  constructor(name, size) { super(`the part "${name}" of the workbook is ${size ? MB(size) + " MB" : "more than " + MB(LIMITS.part) + " MB"} unpacked; this tool reads up to ${MB(LIMITS.part)} MB of a part (save the order sheet as CSV UTF-8, or keep one day of it)`); this.part = name; this.size = size; }
}

/** { names, read(name, max) }: a zip's central directory, and one entry unpacked on request. */
function unzip(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length), n = bytes.length, utf8 = new TextDecoder("utf-8");
  let end = -1;
  for (let i = n - 22; i >= Math.max(0, n - 22 - 65535); i--) if (view.getUint32(i, true) === 0x06054b50) { end = i; break; }
  if (end < 0) throw Error("this is not a readable zip file (Excel .xlsx files are zip files): its directory is missing");
  const count = view.getUint16(end + 10, true), at = view.getUint32(end + 16, true);
  if (count === 0xFFFF || at === 0xFFFFFFFF) throw Error("this zip file uses the zip64 format, which this reader does not take; save the workbook again in Excel");
  if (count > LIMITS.entries) throw Error(`this zip file holds ${count} parts; an Excel workbook has a few dozen. It is refused`);
  const entries = new Map();
  let p = at;
  for (let i = 0; i < count; i++) {
    if (p + 46 > n || view.getUint32(p, true) !== 0x02014b50) throw Error("this zip file's directory is damaged");
    const flags = view.getUint16(p + 8, true), method = view.getUint16(p + 10, true), csize = view.getUint32(p + 20, true), usize = view.getUint32(p + 24, true);
    const nameLen = view.getUint16(p + 28, true), extra = view.getUint16(p + 30, true), comment = view.getUint16(p + 32, true), offset = view.getUint32(p + 42, true);
    const name = utf8.decode(bytes.subarray(p + 46, p + 46 + nameLen)).replace(/\\/g, "/").replace(/^\/+/, "");
    entries.set(name, { flags, method, csize, usize, offset });
    p += 46 + nameLen + extra + comment;
  }
  return {
    names: [...entries.keys()],
    read(name, max = LIMITS.part) {
      const e = entries.get(name);
      if (!e) return null;
      if (e.flags & 1) throw Error("this workbook is encrypted");
      if (e.usize > max) throw new TooBig(name, e.usize);
      if (e.offset + 30 > n || view.getUint32(e.offset, true) !== 0x04034b50) throw Error("this zip file is damaged: a part does not start where the directory says");
      const start = e.offset + 30 + view.getUint16(e.offset + 26, true) + view.getUint16(e.offset + 28, true);
      if (start + e.csize > n) throw Error("this zip file is cut short");
      const data = bytes.subarray(start, start + e.csize);
      if (e.method === 0) return data;
      if (e.method !== 8) throw Error(`this zip file compresses a part with method ${e.method}, which this reader does not take`);
      let out;
      try { out = inflate(data, max); } catch (err) { throw err instanceof RangeError || err.code === "ERR_BUFFER_TOO_LARGE" ? new TooBig(name) : Error("this zip file is damaged: a part does not unpack"); }
      if (out.length !== e.usize) throw Error("this zip file is damaged: a part unpacks to another size than its directory says");
      return out;
    },
  };
}

const ENTITY = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decode = (s) => (s.includes("&") || s.includes("_x") ? s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);|_x([0-9A-Fa-f]{4})_/g, (all, e, hex) => {
  if (hex) return String.fromCharCode(parseInt(hex, 16));
  if (e[0] !== "#") return ENTITY[e];
  const cp = e[1] === "x" ? parseInt(e.slice(2), 16) : Number(e.slice(1));
  return cp > 0 && cp <= 0x10FFFF && !(cp >= 0xD800 && cp <= 0xDFFF) ? String.fromCodePoint(cp) : "";
}) : s);
const attr = (tag, name) => { const m = new RegExp(`\\b${name}="([^"]*)"`).exec(tag); return m ? decode(m[1]) : undefined; };
// All text of an <si> or <is>: its <t> nodes, without the phonetic runs (<rPh>) that East Asian Excel adds.
const textOf = (xml) => decode([...xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, "").matchAll(/<t\b[^>]*?(?:\/>|>([\s\S]*?)<\/t>)/g)].map((m) => m[1] ?? "").join(""));

function part(zip, name, text = true, max = LIMITS.part) {
  const bytes = zip.read(name, max);
  if (!bytes) return null;
  if (!text) return bytes;
  const xml = new TextDecoder("utf-8").decode(bytes);
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw Error("this workbook has a document type or entity declaration in its XML, which a normal workbook never has; it is refused");
  return xml;
}

// Date cells: Excel's built-in date and time formats, and custom ones that name a day, month, year, hour or second outside
// quotes and brackets.
const BUILT_IN_DATES = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 45, 46, 47, 50, 51, 52, 53, 54, 55, 56, 57, 58]);
const isDateCode = (code) => /[dmyhs]/i.test(code.replace(/"[^"]*"/g, "").replace(/\[[^\]]*\]/g, "").replace(/\\./g, "").replace(/General/gi, ""));

const BASE_1900 = Date.UTC(1899, 11, 30) / 864e5, BASE_1900_EARLY = Date.UTC(1899, 11, 31) / 864e5, BASE_1904 = Date.UTC(1904, 0, 1) / 864e5;
/** A date serial as "YYYY-MM-DD HH:MM:SS", "YYYY-MM-DD" (no clock time) or "HH:MM:SS" (no date); the number itself if it is not a date. */
function serialText(serial, date1904) {
  if (!(serial >= 0 && serial < 2958466)) return String(serial);
  const secs = Math.round(serial * 86400), days = Math.floor(secs / 86400), rem = secs - days * 86400;
  const clock = new Date(rem * 1000).toISOString().slice(11, 19);
  if (!date1904 && days === 0) return clock;
  const day = new Date((date1904 ? BASE_1904 + days : (days < 60 ? BASE_1900_EARLY : BASE_1900) + days) * 864e5).toISOString().slice(0, 10);
  return rem === 0 ? day : `${day} ${clock}`;
}

// Does the text appear in the bytes written as UTF-16 little endian (how the older Office container names its streams)?
function hasUtf16(bytes, text) {
  const n = text.length * 2;
  outer: for (let i = 0; i + n <= bytes.length; i++) {
    for (let k = 0; k < text.length; k++) if (bytes[i + 2 * k] !== text.charCodeAt(k) || bytes[i + 2 * k + 1] !== 0) continue outer;
    return true;
  }
  return false;
}

const colIndex = (letters) => { let n = 0; for (const c of letters) n = n * 26 + c.charCodeAt(0) - 64; return n - 1; };

/** The rows of one sheet's XML as arrays of text, empty rows left out. */
function* sheetRows(xml, ctx) {
  let seen = 0;
  for (const row of xml.matchAll(/<row\b[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    if (row[1] === undefined) continue;
    if (++seen > LIMITS.rows) throw Error("the sheet has more rows than Excel allows");
    const cells = [];
    for (const c of row[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const tag = c[1], body = c[2] ?? "", ref = /\br="([A-Z]+)\d*"/.exec(tag), type = /\bt="(\w+)"/.exec(tag)?.[1], style = /\bs="(\d+)"/.exec(tag)?.[1];
      const v = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1];
      let text = "";
      if (type === "s") text = ctx.strings[Number(v)] ?? "";
      else if (type === "inlineStr") text = textOf(/<is>([\s\S]*?)<\/is>/.exec(body)?.[1] ?? "");
      else if (type === "str" || type === "d") text = decode(v ?? "");
      else if (type === "b") text = v === "1" ? "TRUE" : v === "0" ? "FALSE" : "";
      else if (type === "e" || v === undefined) text = "";
      else if (/^-?\d+$/.test(v)) text = ctx.dates[Number(style)] ? serialText(Number(v), ctx.date1904) : v;
      else { const num = Number(v); text = Number.isFinite(num) ? (ctx.dates[Number(style)] ? serialText(num, ctx.date1904) : String(num)) : decode(v); }
      const at = ref ? colIndex(ref[1]) : cells.length;
      while (cells.length < at) cells.push("");
      cells[at] = text;
    }
    if (cells.some((x) => x !== "")) yield cells;
  }
}

const quote = (s) => (/[",\n\r]/.test(s) || s !== s.trim() ? '"' + s.replace(/"/g, '""') + '"' : s);
const line = (cells) => cells.map(quote).join(",");

/**
 * bytes: the file. accept(cells): does this row work as a header? (the first sheet with such a row in its first five is read.)
 * Returns { text, sheet, read, sheets }: the CSV text, the first sheet read, all sheets read (later sheets with the same header row follow the first), all names.
 */
function toCsv(bytes, accept = () => true) {
  try { return convert(bytes, accept); } catch (e) {
    // A damaged file reads past its own end (RangeError) or finds a part missing (TypeError); say that, not the engine's words.
    if (e instanceof RangeError || e instanceof TypeError) throw Error("this workbook is damaged (a part is cut short or does not say what it should). Open it in Excel and save it again, or save it as CSV UTF-8");
    throw e;
  }
}
function convert(bytes, accept) {
  const head = bytes.subarray(0, 8);
  if (head[0] === 0xD0 && head[1] === 0xCF && head[2] === 0x11 && head[3] === 0xE0) {
    if (hasUtf16(bytes, "EncryptedPackage"))
      throw Error("this Excel workbook is password protected, so it cannot be read. Open it in Excel with the password, remove the password (File, Info, Protect Workbook), save it, and give that file; or save it as CSV UTF-8");
    throw Error("this is an old Excel file (.xls). Open it in Excel and save it as a workbook (.xlsx) or as CSV UTF-8, and give that file");
  }
  const zip = unzip(bytes), has = (n) => zip.names.includes(n);
  if (has("xl/workbook.bin")) throw Error("this is a binary Excel workbook (.xlsb); save it as .xlsx or CSV UTF-8 and give that file");
  if (!has("xl/workbook.xml")) throw Error("this zip file is not an Excel workbook (it has no xl/workbook.xml). Unzip it and give the order file inside, or save the workbook as CSV UTF-8");
  const wb = part(zip, "xl/workbook.xml"), rels = new Map();
  for (const m of (part(zip, "xl/_rels/workbook.xml.rels") ?? "").matchAll(/<Relationship\b[^>]*>/g)) rels.set(attr(m[0], "Id"), attr(m[0], "Target"));
  const sheets = [...wb.matchAll(/<sheet\b[^>]*>/g)].map((m) => {
    const target = rels.get(attr(m[0], "r:id")) ?? "";
    return { name: attr(m[0], "name") ?? "", path: target.startsWith("/") ? target.slice(1) : "xl/" + target.replace(/^\.\//, "") };
  }).filter((s) => s.path.startsWith("xl/") && !s.path.includes(".."));
  if (!sheets.length) throw Error("this workbook has no sheets");
  const ctx = { date1904: /<workbookPr\b[^>]*\bdate1904="(1|true)"/.test(wb), strings: [], dates: [] };
  const sst = part(zip, "xl/sharedStrings.xml");
  if (sst) for (const m of sst.matchAll(/<si\b[^>]*?(?:\/>|>([\s\S]*?)<\/si>)/g)) ctx.strings.push(textOf(m[1] ?? ""));
  const styles = part(zip, "xl/styles.xml");
  if (styles) {
    const custom = new Map([...styles.matchAll(/<numFmt\b[^>]*>/g)].map((m) => [Number(attr(m[0], "numFmtId")), attr(m[0], "formatCode") ?? ""]));
    const xfs = /<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/.exec(styles)?.[1] ?? "";
    for (const m of xfs.matchAll(/<xf\b[^>]*>/g)) {
      const id = Number(attr(m[0], "numFmtId") ?? 0);
      ctx.dates.push(custom.has(id) ? isDateCode(custom.get(id)) : BUILT_IN_DATES.has(id));
    }
  }
  // The first sheet with an order and a SKU column is read whole. A workbook often has one sheet per month or year with the same
  // columns (Online Retail II: a year each): every later sheet whose header row is the same is read after it, and the note says so.
  let tooBig = null, header = null;
  const lines = [], read = [], big = (sheet, size) => `the sheet "${sheet.name}" is ${size ? MB(size) + " MB" : "more than " + MB(LIMITS.part) + " MB"} unpacked; this tool reads up to ${MB(LIMITS.part)} MB of a sheet (about ${Math.round(LIMITS.part / 330 / 1000) * 1000} rows). Keep the rows of one period (filter the date column in Excel), save the workbook, and give that file`;
  for (const sheet of sheets) {
    let xml;
    try { xml = part(zip, sheet.path); } catch (e) { if (e instanceof TooBig) { if (header) throw Error(big(sheet, e.size)); tooBig ??= { sheet, size: e.size }; continue; } throw e; }
    if (xml === null) continue;
    const rows = sheetRows(xml, ctx), head = [];
    while (head.length < 5) { const r = rows.next(); if (r.done) break; head.push(r.value); }
    if (!header) {
      if (!head.some((cells) => accept(cells))) continue;
      header = line(head.find((cells) => accept(cells))).toLowerCase();
      for (const cells of head) lines.push(line(cells));
    } else {
      const at = head.findIndex((cells) => line(cells).toLowerCase() === header);
      if (at < 0) continue;
      for (const cells of head.slice(at + 1)) lines.push(line(cells));
    }
    read.push(sheet.name);
    for (const cells of rows) { lines.push(line(cells)); if (lines.length > LIMITS.rows) throw Error(`the workbook has more than ${LIMITS.rows} rows in its order sheets; keep one period of it and give that file`); }
  }
  if (read.length) return { text: lines.join("\n") + "\n", sheet: read[0], read, sheets: sheets.map((s) => s.name) };
  if (tooBig) throw Error(big(tooBig.sheet, tooBig.size));
  // No sheet looks like orders: hand the first sheet over so the order reader can say what is wrong with its header.
  const first = sheets.find((s) => zip.names.includes(s.path)) ?? sheets[0], xml = part(zip, first.path);
  const all = xml ? [...sheetRows(xml, ctx)].map(line) : [];
  if (!all.length) throw Error(`the sheet "${first.name}" is empty`);
  return { text: all.join("\n") + "\n", sheet: first.name, read: [first.name], sheets: sheets.map((s) => s.name) };
}

module.exports = { toCsv, unzip, inflate, serialText, LIMITS };
