"use strict";
// Small CSV reader/writer: quotes, doubled quotes, BOM, and , ; or tab detected from the header line.
function parse(text) {
  if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
  const head = text.slice(0, (text.indexOf("\n") + 1 || text.length + 1) - 1);
  const sep = [",", ";", "\t"].sort((a, b) => head.split(b).length - head.split(a).length)[0];
  const rows = [];
  let row = [], cell = "", quoted = false, line = 1, start = 1;
  const endCell = () => { row.push(cell.trim()); cell = ""; };
  const endRow = () => { endCell(); if (row.some((c) => c !== "")) rows.push({ line: start, cells: row }); row = []; start = line; };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoted = false;
      else { if (c === "\n") line++; cell += c; }
    } else if (c === '"' && cell.trim() === "") { quoted = true; cell = ""; }
    else if (c === sep) endCell();
    else if (c === "\n") { line++; endRow(); }
    else if (c !== "\r") cell += c;
  }
  if (quoted) throw Error(`CSV: the quote opened in the row at line ${start} is never closed`);
  if (cell || row.length) endRow();
  if (!rows.length) throw Error("CSV: the file is empty");
  return { header: rows[0].cells, rows: rows.slice(1) };
}

// Which column holds what: the caller's own mapping first, then well-known names, the earliest in the list winning
// (case, space, _ and - ignored).
function pickColumns(header, fields, chosen = {}) {
  const plain = (s) => s.toLowerCase().replace(/[\s_-]/g, "");
  const out = {};
  for (const k of Object.keys(chosen)) if (!(k in fields)) throw Error(`columns: unknown field "${k}" (fields: ${Object.keys(fields).join(", ")})`);
  for (const [field, aliases] of Object.entries(fields)) {
    let at = -1;
    if (chosen[field] !== undefined) {
      at = header.indexOf(chosen[field]);
      if (at < 0) throw Error(`columns: "${chosen[field]}" is not in the header (${header.join(", ")})`);
    } else at = aliases.map((a) => header.findIndex((h) => plain(a) === plain(h))).find((i) => i >= 0) ?? -1;
    if (at >= 0) out[field] = at;
  }
  return out;
}

// Cells that a spreadsheet would run as a formula are written with a leading apostrophe.
function write(header, rows) {
  const cell = (v) => {
    let s = v === null || v === undefined ? "" : String(v);
    if (typeof v === "string" && /^[=+@\t\r]|^-(?![\d.])/.test(s)) s = "'" + s;
    return /[",;\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  return [header, ...rows].map((r) => r.map(cell).join(",")).join("\n") + "\n";
}

// Minutes on a shared clock from "2025-03-04 09:15[:30]", ISO, "09:15" or a plain number of minutes.
// A time zone ("Z", "+09:00", " +0900", " UTC") is accepted and dropped: the clock counts as written.
function minutes(text) {
  if (/^-?\d+(\.\d+)?$/.test(text)) return Number(text);
  let m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(text);
  if (m && +m[1] < 24 && +m[2] < 60 && +(m[3] || 0) < 60) return +m[1] * 60 + +m[2] + +(m[3] || 0) / 60;
  m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T ](\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(?: ?(?:Z|UTC|[+-]\d{2}:?\d{2}))?)?$/.exec(text);
  if (!m) return NaN;
  const [y, mo, d, h, mi, s] = m.slice(1).map((x) => Number(x || 0)), t = Date.UTC(y, mo - 1, d, h, mi, s), back = new Date(t);
  return back.getUTCMonth() === mo - 1 && back.getUTCDate() === d && h < 24 && mi < 60 && s < 60 ? t / 60000 : NaN;
}
module.exports = { parse, pickColumns, write, minutes };
