"use strict";
// check_orders in words, for the command line: how the file was read, what is in it, what was left out, what is wrong and
// what to type next. The tool's answer (lab/tools/run.js) stays the data; the Python client and the MCP server get that
// and not this. The reader's own sentences (readingText, errors, warnings: orders.js, columns.js) are printed as given.
const { questionOf } = require("./columns");
const workdayWords = (d) => { const w = require("./crewWords").words("en"); return [w.workday(d), w.workdayDetail(d)].filter(Boolean).join(" "); };
const plural = (n, one, many = one + "s") => `${n} ${n === 1 ? one : many}`;
// An argument as it is typed in Command Prompt, PowerShell and bash alike: in double quotes unless it is plain.
const quote = (arg) => (/^[\w.\\/:=-]+$/.test(arg) ? arg : `"${arg}"`);

/** `--column order=Nr` for the columns given and each one the reader asks about (ask[].option, e.g. {"order": "Nr"}). */
function columnFlags(ask, given = {}) {
  const named = { ...given };
  for (const a of ask || []) if (a?.option && typeof a.option === "object") Object.assign(named, a.option);
  return Object.entries(named).map(([k, v]) => `--column ${quote(`${k}=${v}`)}`);
}

function readingOf(a) {
  if (typeof a.readingText === "string") return a.readingText;
  const read = (a.reading || []).map((r) => `${r.label} = "${r.column}"`);
  return read.length ? `Read so far: ${read.join(", ")}.` : "No column could be read yet.";
}

function checkText(a, { cmd, file, columns = {}, day, which }) {
  const out = [readingOf(a)], s = a.summary, days = a.days || { count: 0, list: [] };
  if (a.ok && s) {
    // The counts are of the day read: a file of several days says so before them.
    const counts = `${plural(s.rows, "row")}, ${plural(s.orders, "order")}, ${plural(s.skus, "product")}, ${plural(s.pairs, "unit")}`;
    out.push(days.count > 1 ? `${days.chosen?.day ?? days.busiest}, the day read (the file has ${days.count} days, ${days.list[0].day} to ${days.list.at(-1).day}): ${counts}.`
      : days.count === 1 ? `${days.list[0].day}: ${counts}.` : `${counts}; the file has no dates.`);
    if (a.workday) out.push(workdayWords(a.workday)); // the day of work as people and why use it (docs/design/workday.md)
    if (a.clock) out.push(`Orders arrive from ${a.clock.first} to ${a.clock.last}.`); // without one the reader's warnings say how orders arrive
    const left = a.leftOut || {}, said = (a.warnings || []).some((w) => /^Left out/.test(w));
    if (!said && (left.zeroRows || left.negativeRows)) out.push(`Left out: ${[left.zeroRows && `${plural(left.zeroRows, "row")} with quantity 0`, left.negativeRows && `${plural(left.negativeRows, "row")} with a negative quantity (${plural(left.negativeUnits, "unit")}, returns or cancellations)`].filter(Boolean).join(" and ")}.`);
  }
  if (days.count > 1) for (const n of days.notes || []) out.push(n);
  if (a.warnings?.length) out.push(`Warnings:\n${a.warnings.map((w) => `- ${w}`).join("\n")}`);
  const target = quote(file);
  // The next command reads the file as this one did: the columns and the day given are repeated, or it would stop at the same question.
  const kept = [...columnFlags([], columns), day && `--day ${day}`, which && `--which ${which}`].filter(Boolean).map((f) => " " + f).join("");
  if (a.ok) out.push(`The file can be used. Next: ${cmd} people ${target}${kept}`);
  else {
    const asked = (a.ask || []).some((x) => x?.field); // a question says what to type itself, once, in the line under the problems
    const more = a.errorCount > a.errors.length ? `\n- and ${a.errorCount - a.errors.length} more` : "";
    out.push(`This file cannot be used yet (${plural(a.errorCount ?? a.errors.length, "problem")}):\n${a.errors.map((e) => `- ${asked ? questionOf(e) : e}`).join("\n")}${more}`);
    // What to type next: the columns given and the ones the reader proposes, then the ones it found no column for.
    const flags = columnFlags(a.ask, columns).map((f) => " " + f).join("");
    const unnamed = (a.ask || []).filter((x) => !x?.option && x?.field).map((x) => `--column ${x.field}=... with the header of the ${x.label ?? x.field} column`);
    out.push(asked ? `Next, to say which column is which: ${cmd} check_orders ${target}${flags}${unnamed.length ? `${flags ? "\nand " : " "}${unnamed.join(", ")}` : ""}`
      : `Next: fix these rows in the file and check again: ${cmd} check_orders ${target}${flags}`);
  }
  return out.join("\n\n") + "\n";
}
module.exports = { checkText, columnFlags, quote };
