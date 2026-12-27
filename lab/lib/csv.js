"use strict";
// Small CSV reader/writer: quotes, doubled quotes, BOM, and , ; or tab detected from the first lines.
function parse(text) {
  if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
  const sep = separator(text);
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
  return { header: rows[0].cells, rows: rows.slice(1), sep };
}

// The separator of the first of the first five lines that has one outside quotes (a notice line above the header has
// none); the most frequent on that line, "," on a tie.
function separator(text) {
  let at = 0;
  for (let n = 0; n < 5 && at < text.length; n++) {
    let end = text.indexOf("\n", at); if (end < 0) end = text.length;
    const count = { ",": 0, ";": 0, "\t": 0 };
    let quoted = false;
    for (let i = at; i < end; i++) { const c = text[i]; if (c === '"') quoted = !quoted; else if (!quoted && c in count) count[c]++; }
    if (count[","] || count[";"] || count["\t"]) return Object.keys(count).sort((x, y) => count[y] - count[x])[0];
    at = end + 1;
  }
  return ",";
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

// A whole-number-or-decimal cell as a number, or NaN. Only digits, one sign, and a decimal or thousands mark that the
// file's own separator makes clear: with ";" or tab the comma is the decimal mark ("1,5", "1.000,5" is 1000.5) and a dot
// followed by exactly three digits could be a thousands dot ("1.000"), so it is refused; with "," the dot is the decimal
// mark and a comma inside a cell cannot be told from a thousands mark ("1,000"), so that is refused.
function number(text, sep = ",") {
  const t = text.trim();
  if (/^[+-]?\d+$/.test(t)) return Number(t);
  if (/^[+-]?\d{1,3}([ \u00a0\u202f']\d{3})+$/.test(t)) return Number(t.replace(/[ \u00a0\u202f']/g, "")); // "1 000", "1'000": a space or an apostrophe is only ever a thousands mark
  if (sep === ",") return /^[+-]?\d+\.\d+$/.test(t) ? Number(t) : NaN;
  if (/^[+-]?\d{1,3}(\.\d{3})+,\d+$/.test(t) || /^[+-]?\d+,\d+$/.test(t)) return Number(t.replace(/\./g, "").replace(",", "."));
  if (/^[+-]?\d+\.\d+$/.test(t) && !/\.\d{3}$/.test(t)) return Number(t);
  return NaN;
}

// A date with the day and month first: "22/12/2026 09:10", "12/22/2026 09:10 AM", "22.12.2026".
const PART = /^(\d{1,2})([-/.])(\d{1,2})\2(\d{4}|\d{2})(?:[T ,]+(\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(?:\s*([AaPp])\.?[Mm]\.?)?)?$/;
const YEAR_FIRST = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T ](\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(?:\s*([AaPp])\.?[Mm]\.?)?(?: ?(?:Z|UTC|[+-]\d{2}:?\d{2}))?)?$/;
// Years written with two digits are read as 20yy (said in a warning when a file uses them). A letter before a year-first date ("D.2026-11-06") is dropped.
const fullYear = (y) => (y < 100 ? 2000 + y : y);
// Month names, as the languages of the word lists write them: every prefix of 3 or more letters that belongs to one month alone is a name of it
// (accents off), so "Sep", "Sept", "sep." and "září" all work and a prefix two months share (jui: juin, juillet) is no name.
const MONTH_NAMES = `january february march april may june july august september october november december
  januar februar marz april mai juni juli august september oktober november dezember
  janvier fevrier mars avril mai juin juillet aout septembre octobre novembre decembre
  enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre
  janeiro fevereiro marco abril maio junho julho agosto setembro outubro novembro dezembro
  gennaio febbraio marzo aprile maggio giugno luglio agosto settembre ottobre novembre dicembre
  januari februari maart april mei juni juli augustus september oktober november december
  januar februar marts april maj juni juli august september oktober november december
  januari februari mars april maj juni juli augusti september oktober november december
  styczen luty marzec kwiecien maj czerwiec lipiec sierpien wrzesien pazdziernik listopad grudzien
  stycznia lutego marca kwietnia maja czerwca lipca sierpnia wrzesnia pazdziernika listopada grudnia
  leden unor brezen duben kveten cerven cervenec srpen zari rijen listopad prosinec
  ledna unora brezna dubna kvetna cervna cervence srpna zari rijna listopadu prosince
  ocak subat mart nisan mayis haziran temmuz agustos eylul ekim kasim aralik
  januari februari maret april mei juni juli agustus september oktober november desember
  января февраля марта апреля мая июня июля августа сентября октября ноября декабря`.split("\n").map((l) => l.trim().split(/\s+/));
const MONTH_EXTRA = [["setiembre", 9], ["mars", 3], ["desember", 12], ["des", 12], ["mei", 5], ["sept", 9]]; // more ways of writing a month: Spanish, Norwegian and Danish, Indonesian
const MONTH = new Map();
{
  const fold = (s) => s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const claim = (w, m) => { if (MONTH.has(w) && MONTH.get(w) !== m) MONTH.set(w, null); else if (!MONTH.has(w)) MONTH.set(w, m); };
  const add = (name, m) => { const w = fold(name); claim(w, m); for (let n = 3; n < w.length; n++) claim(w.slice(0, n), m); };
  for (const list of MONTH_NAMES) { if (list.length !== 12) throw Error("month list of " + list.length); list.forEach((name, k) => add(name, k + 1)); }
  for (const [name, m] of MONTH_EXTRA) add(name, m);
  MONTH.fold = fold;
}
const monthOf = (token) => MONTH.get(MONTH.fold(token.replace(/\.$/, ""))) ?? null;
const CLOCK = "(?:[T ,]+(\\d{1,2}):(\\d{2})(?::(\\d{2})(?:\\.\\d+)?)?(?:\\s*([AaPp])\\.?[Mm]\\.?)?)?";
const DAY_MON_YEAR = new RegExp(`^(\\d{1,2})\\.?[\\s/-]*([^\\d\\s/.,-]{3,12}\\.?)[\\s/,-]*(\\d{4}|\\d{2})${CLOCK}$`, "u");
const MON_DAY_YEAR = new RegExp(`^([^\\d\\s/.,-]{3,12}\\.?)[\\s/-]*(\\d{1,2})(?:st|nd|rd|th)?[\\s,/-]+(\\d{4}|\\d{2})${CLOCK}$`, "u");
const YEAR_MON_DAY = new RegExp(`^(\\d{4})[\\s/-]*([^\\d\\s/.,-]{3,12}\\.?)[\\s/-]*(\\d{1,2})${CLOCK}$`, "u");
const EAST_ASIAN = /^(\d{4})\s*[년年]\s*(\d{1,2})\s*[월月]\s*(\d{1,2})\s*[일日]?(?:\s*(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/u;
// A date with a month name or in the East Asian way: { y, mo, d, h, mi, s, ap, short } or null. short: the year had two digits.
function namedDate(text) {
  let m;
  if ((m = EAST_ASIAN.exec(text))) return { y: +m[1], mo: +m[2], d: +m[3], h: +(m[4] || 0), mi: +(m[5] || 0), s: +(m[6] || 0), ap: undefined, short: false, clock: m[4] !== undefined };
  let day, mon, year, at;
  if ((m = DAY_MON_YEAR.exec(text))) { [day, mon, year] = [m[1], m[2], m[3]]; at = 4; }
  else if ((m = MON_DAY_YEAR.exec(text))) { [mon, day, year] = [m[1], m[2], m[3]]; at = 4; }
  else if ((m = YEAR_MON_DAY.exec(text))) { [year, mon, day] = [m[1], m[2], m[3]]; at = 4; }
  else return null;
  const mo = monthOf(mon);
  if (!mo) return null;
  return { y: fullYear(+year), mo, d: +day, h: +(m[at] || 0), mi: +(m[at + 1] || 0), s: +(m[at + 2] || 0), ap: m[at + 3], short: year.length === 2, clock: m[at] !== undefined };
}
// Minutes since the epoch of a calendar date and clock time, NaN when either is not real. ap: "a", "p" or undefined.
function stamp(y, mo, d, h, mi, s, ap) {
  if (ap) { if (h < 1 || h > 12) return NaN; h = (h % 12) + (/p/i.test(ap) ? 12 : 0); }
  const t = Date.UTC(y, mo - 1, d, h, mi, s), back = new Date(t);
  return back.getUTCMonth() === mo - 1 && back.getUTCDate() === d && h < 24 && mi < 60 && s < 60 ? t / 60000 : NaN;
}
// One time cell read once: { t, day, clock, kind }. t is minutes on a shared clock (NaN when it cannot be read); kind is "date"
// (a calendar date, with or without a clock time), "clock" ("09:15", "9:15 PM") or "minutes" (a plain number); day is "YYYY-MM-DD" for a
// date, else null; clock is the minutes since midnight when the cell has a clock time, else null (a date alone, or plain minutes).
// A 12-hour clock ("09:15 PM") is read as one. A time zone ("Z", "+09:00", " +0900", " UTC") is accepted and dropped: the clock counts
// as written. A date that starts with the day or the month ("22/12/2026", "12/22/2026") needs order "dmy" or "mdy" (see dateOrder).
const NOT = Object.freeze({ t: NaN, day: null, clock: null, kind: null });
function when(text, order) {
  if (/^-?\d+(\.\d+)?$/.test(text)) return { t: Number(text), day: null, clock: null, kind: "minutes" };
  let m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*([AaPp])\.?[Mm]\.?)?$/.exec(text);
  if (m) {
    let h = +m[1]; const mi = +m[2], s = +(m[3] || 0);
    if (m[4]) { if (h < 1 || h > 12) return NOT; h = (h % 12) + (/p/i.test(m[4]) ? 12 : 0); }
    if (!(h < 24 && mi < 60 && s < 60)) return NOT;
    const t = h * 60 + mi + s / 60;
    return { t, day: null, clock: t, kind: "clock" };
  }
  let y, mo, d, h, mi, s, ap, hasClock, short = false;
  const named = namedDate(text);
  if (named) { ({ y, mo, d, h, mi, s, ap, short } = named); hasClock = named.clock; }
  else {
    const plain = /^[A-Za-z]{1,2}[.:_ -]?(?=\d{4}[-/.]\d)/.exec(text), body = plain ? text.slice(plain[0].length) : text; // "D.2026-11-06": a letter before the date
    if ((m = YEAR_FIRST.exec(body))) { [y, mo, d, h, mi, s] = m.slice(1, 7).map((x) => Number(x || 0)); ap = m[7]; hasClock = m[4] !== undefined; }
    else if ((m = PART.exec(text)) && order) {
      const [a, , b, yy, hh, mm, ss] = [m[1], m[2], m[3], m[4], m[5], m[6], m[7]].map((x) => Number(x || 0));
      short = m[4].length === 2;
      [y, mo, d, h, mi, s, ap] = order === "mdy" ? [fullYear(yy), a, b, hh, mm, ss, m[8]] : [fullYear(yy), b, a, hh, mm, ss, m[8]];
      hasClock = m[5] !== undefined;
    } else return NOT;
  }
  const t = stamp(y, mo, d, h, mi, s, ap);
  if (Number.isNaN(t)) return NOT;
  const out = { t, day: `${String(y).padStart(4, "0")}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`, clock: hasClock ? t - Date.UTC(y, mo - 1, d) / 60000 : null, kind: "date" };
  if (short) out.short = true; // the year had two digits: said in a warning
  return out;
}
const minutes = (text, order) => when(text, order).t;
// The calendar day of a time cell as "YYYY-MM-DD", or null when it has none or is not a real date. order as for minutes().
const dayOf = (text, order) => when(text, order).day;

/**
 * Which of "dmy" and "mdy" a column of dates written "a/b/year" follows, decided from the whole column: a first number above
 * 12 is a day, a second number above 12 is a day; dots between the numbers are written day first; failing those, the
 * reading that keeps the dates in strictly fewer days. Else the answer is an error that says what to do.
 * forced: the caller's own "dmy" or "mdy". Returns { order, why } (order null when the column has no such dates) or { error }.
 */
function dateOrder(cells, forced) {
  let n = 0, first = 0, second = 0, dots = 0, example = "";
  const seen = new Set(), all = [];
  for (const c of cells) {
    if (seen.has(c)) continue;
    seen.add(c);
    const m = PART.exec(c);
    if (!m) continue;
    n++; example ||= c; all.push(m);
    if (+m[1] > 12) first++;
    if (+m[3] > 12) second++;
    if (m[2] === ".") dots++;
  }
  if (!n) return { order: null, why: null };
  if (forced) return { order: forced, why: `as you asked (dateOrder "${forced}")` };
  const dates = new Set(all.map((m) => `${m[1]}/${m[3]}/${m[4]}`)); // the dates themselves, whatever the clock times
  if (dates.size === 1 && !all.some((m) => +m[1] > 12 || +m[3] > 12)) { // one date in the whole column: day first or month first cannot change a crew, only the name of the day
    const one = all[0], month = /[ap]m/i.test(example) || one[2] === "/", MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
    const name = month ? `${+one[3]} ${MONTHS[+one[1] - 1]} ${fullYear(+one[4])}` : `${+one[1]} ${MONTHS[+one[3] - 1]} ${fullYear(+one[4])}`;
    return { order: month ? "mdy" : "dmy", why: `the file has one date (${example.replace(/ .*/, "")}), so it makes no difference to the answer which way it is read; it is read ${month ? "month" : "day"} first, as ${name}: give dateOrder "dmy" or "mdy" if the name of the day matters` };
  }
  const ex = (test) => all.find((m) => test(m))[0];
  if (first && second) return { error: `The dates have a number above 12 in the first place (${ex((m) => +m[1] > 12)}) and in the second (${ex((m) => +m[3] > 12)}), so the column mixes day-first and month-first dates. Make them one kind, or write them year first (2026-12-22).` };
  if (first) return { order: "dmy", why: `the first number goes above 12 (${ex((m) => +m[1] > 12)})` };
  if (second) return { order: "mdy", why: `the second number goes above 12 (${ex((m) => +m[3] > 12)})` };
  if (dots === n) return { order: "dmy", why: `the numbers are separated by dots, which are written day first (${example})` };
  const span = (order) => {
    const days = all.map((m) => Date.UTC(fullYear(+m[4]), (order === "mdy" ? +m[1] : +m[3]) - 1, order === "mdy" ? +m[3] : +m[1]) / 864e5);
    return Math.max(...days) - Math.min(...days);
  };
  const dmy = span("dmy"), mdy = span("mdy");
  if (dmy !== mdy) return { order: dmy < mdy ? "dmy" : "mdy", why: `no number goes above 12, but read ${dmy < mdy ? "day" : "month"} first the dates cover ${Math.min(dmy, mdy) + 1} days, the other way ${Math.max(dmy, mdy) + 1}` };
  return { error: `The dates (${example}) can be day first or month first, and nothing in the column decides it: no number goes above 12 and both readings cover the same ${dmy + 1} day(s). Write them year first (${/[ap]m/i.test(example) ? "2026-12-22 09:10" : "2026-12-22"}), or give orders.dateOrder: "dmy" or "mdy".` };
}

// Rows as CSV text exactly as given: a cell is quoted only when it needs it, and nothing is changed (write() above guards a
// spreadsheet against formulas, which would change a SKU such as "-5X").
function format(rows) {
  const cell = (v) => (/[",;\n\r]/.test(v) || v !== v.trim() ? '"' + v.replace(/"/g, '""') + '"' : v);
  return rows.map((r) => r.map(cell).join(",")).join("\n") + "\n";
}
module.exports = { parse, pickColumns, write, format, minutes, dayOf, when, number, dateOrder };
