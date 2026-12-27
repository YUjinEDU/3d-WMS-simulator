// The room form of the answer page (src/ask/room.js) in Node, without a browser (about a second):
//   words: the form's words (room.words.en.js / room.words.ko.js) have the same keys and arguments in both languages
//   limits: every range, step, guess and address check comes from roomCount's LIMITS; widened limits pass unchanged
//   address: ?room= and ?then= give the same rooms back; anything else in them is dropped and said, never shown
//   states: no file, one day, several days, no dates, too small, each ready change at a limit, the changed room refused, feet,
//           what people carry, in both languages: whole sentences only
//   counts: the places, the drawing and the line are the count's and the rooms tool's own (the same sentence as the command line)
//   view: built on a fake document; hostile product names and addresses end up nowhere; the people button only with its callback;
//         an older count that ends later never overwrites a newer one
// node scripts/test_ask_room.js
"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Room = require("../src/ask/room.js");
const { makeDoc } = require("./lib/fakeDom");
const EN = require("../src/ask/room.words.en.js"), KO = require("../src/ask/room.words.ko.js");
const lab = { rc: require("../lab/lib/roomCount"), rooms: require("../lab/lib/rooms"), roomWords: require("../lab/lib/roomWords"), readTable: require("../lab/lib/orders").readTable };
const rc = lab.rc, L = rc.LIMITS;
let checks = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); checks++; };
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const HOSTILE = ['<img src=x onerror=alert(1)>', "<script>alert(2)</script>", '"><svg onload=alert(3)>'];
const FILES = {
  example: read("src/ask/examples/footwear-2023-01-12.csv"),           // one day, 260 products
  webshop: read("lab/samples/people/webshop.csv"),                     // two days
  orders: read("lab/samples/orders.csv"),
  undated: "order,sku,qty\n" + Array.from({ length: 40 }, (_, i) => `o${i % 13},p${i % 17},${1 + (i % 3)}`).join("\n") + "\n",
  hostile: "order,product,qty,time\n" + Array.from({ length: 48 }, (_, i) => `"${HOSTILE[i % 3]}${i % 9}",${JSON.stringify(HOSTILE[(i + 1) % 3] + (i % 13))},1,2026-12-2${1 + (i % 3)} 09:${String(10 + i).padStart(2, "0")}`).join("\n") + "\n",
};

// ---------- words ----------
{
  const walk = (a, b, at) => {
    ok(typeof a === typeof b, `room words ${at}: ${typeof a} in English, ${typeof b} in Korean`);
    if (typeof a === "function") ok(a.length === b.length, `room words ${at}: ${a.length} arguments in English, ${b.length} in Korean`);
    if (a && typeof a === "object") { assert.deepEqual(Object.keys(b).sort(), Object.keys(a).sort(), `room words ${at}: keys differ`); checks++; for (const k of Object.keys(a)) walk(a[k], b[k], `${at}.${k}`); }
  };
  walk(EN, KO, "room");
  const own = JSON.stringify([EN, KO], (k, v) => (typeof v === "function" ? String(v) : v));
  for (const bad of [/\bseed/i, /\bwave/i, /\btick/i, /\bslot/i, /--now|--then|products=/, /시드/, /웨이브/]) ok(!bad.test(own), `room words use ${bad}`);
  ok(!/[가-힣]/.test(JSON.stringify(EN, (k, v) => (typeof v === "function" ? String(v) : v))), "English room words hold Korean");
}

// ---------- limits ----------
{
  const lim = Room.limitsOf(rc);
  ok(lim.aisles === L.aisles && lim.bays === L.bays && lim.widthM === L.aisleWidthM && lim.levels === L.levels && lim.perShelf === L.productsPerShelf, "limits are roomCount's");
  const inside = (g, l) => g.aisles >= l.aisles[0] && g.aisles <= l.aisles[1] && g.bays >= l.bays[0] && g.bays <= l.bays[1] && g.levels >= l.levels[0] && g.levels <= l.levels[1] && g.perShelf >= l.productsPerShelf[0] && g.perShelf <= l.productsPerShelf[1];
  const wide = { ...rc, LIMITS: Object.freeze({ aisles: [1, 20], bays: [1, 25], aisleWidthM: [0.8, 3], levels: [1, 8], productsPerShelf: [1, 60] }) };
  for (const r of [rc, wide]) for (const n of [0, 1, 20, 58, 260, 855, 2654, 4985, 20000, 200000]) {
    const g = Room.guess(r, n), places = g.aisles * 2 * g.bays * g.levels * g.perShelf;
    ok(inside(g, r.LIMITS), `guess for ${n} products outside the limits: ${JSON.stringify(g)}`);
    const most = r.LIMITS.aisles[1] * 2 * r.LIMITS.bays[1] * r.LIMITS.levels[1] * r.LIMITS.productsPerShelf[1];
    if (n) ok(places >= Math.min(n, most), `guess for ${n} products holds only ${places}`);
  }
  // Widened limits: the steps, the typed values and the address take them as they come (30 m aisles, 20 aisles).
  const s = { aisles: 19, bays: 24, widthM: 2.9, levels: 7, perShelf: 59 };
  ok(Room.stepped(wide, "aisles", s, 1).aisles === 20 && Room.stepped(wide, "aisles", { ...s, aisles: 20 }, 1).aisles === 20, "widened: aisles step to 20 and stop");
  ok(Room.readValue(wide, "length", "30", "m").bays === 25 && Room.readValue(rc, "length", "30", "m") === null, "widened: a 30 m aisle is taken, and refused under today's limits");
  ok(Room.decode(wide, "20-30-1.5-8-60-m") && !Room.decode(rc, "20-30-1.5-8-60-m"), "widened: the address takes 20 aisles of 30 m");
  // Each end of today's limits, through the steps.
  for (const [k, lo, hi] of [["aisles", L.aisles[0], L.aisles[1]], ["levels", L.levels[0], L.levels[1]], ["perShelf", L.productsPerShelf[0], L.productsPerShelf[1]]]) {
    ok(Room.stepped(rc, k, { ...s, [k]: lo }, -1)[k] === lo && Room.stepped(rc, k, { ...s, [k]: hi }, 1)[k] === hi, `${k}: steps stop at ${lo} and ${hi}`);
  }
  ok(Room.stepped(rc, "length", { ...s, bays: L.bays[1] }, 1).bays === L.bays[1] && Room.stepped(rc, "width", { ...s, widthM: L.aisleWidthM[0] }, -1).widthM === L.aisleWidthM[0], "length and width steps stop at the limits");
  ok(Room.readValue(rc, "length", "40", "ft").bays === 10 && Room.readValue(rc, "length", "12,0", "m").bays === 10 && Room.readValue(rc, "aisles", "8.5", "m") === null && Room.readValue(rc, "aisles", "1e1", "m") === null, "typed values: feet, a comma, no fractions of an aisle, no exponents");
}

// ---------- address ----------
{
  const st = { unit: "ft", now: { aisles: 8, bays: 10, widthM: 1.5, levels: 4, perShelf: 6, carry: 24 }, where: "fronts", change: { aisles: 9, bays: 9 } };
  const q = Room.searchWith(rc, "?lang=ko&room=old&x=1", st);
  ok(q === "?lang=ko&x=1&room=8-12-1.5-4-6-ft-f-c24&then=9-10.8-1.5-4-6-u", `address: ${q}`);
  const back = Room.startState(rc, q, 100);
  assert.deepEqual([back.unit, back.now, back.where, back.change], [st.unit, st.now, st.where, st.change], "address: the same rooms back"); checks++;
  for (const bad of [...HOSTILE, "8-12-1.5-4-6-m-u-c0", "99-12-1.5-4-6", "8-12.5-1.5-4-6", "8-12-9-4-6", "8-12-1.5-4-6-m-z", "%E0%A4%A", "8-12-1.5-4-6-m-u-c1000"]) {
    const s2 = Room.startState(rc, `?room=${encodeURIComponent(bad)}&then=${encodeURIComponent(bad)}`, 260);
    ok(s2.note && s2.guessed && JSON.stringify(s2).indexOf("<") < 0 && !s2.change.aisles, `address ${bad}: not dropped and said`);
  }
  ok(Room.startState(rc, "?room=%E0%A4%A", 260).note, "address: a broken escape is dropped");
}

// ---------- the fake page ----------
function page(name, { lang = "en", search = "", people = false } = {}) {
  const doc = makeDoc(), slot = doc.createElement("div"), queue = [], replaced = [], rooms = [], asked = [];
  doc.body.appendChild(slot);
  const location = { search, hash: "" }, history = { state: null, replaceState: (s, t, url) => { replaced.push(url); location.search = url; } };
  const api = Room.mount(slot, name ? { text: FILES[name] } : null, { lab, words: lang === "en" ? EN : KO, lang, document: doc, address: true, location, history,
    schedule: (f) => { queue.push(f); return () => {}; }, onRoom: (r) => rooms.push(r), ...(people && { onPeople: (r) => asked.push(r) }) });
  const run = () => { while (queue.length) queue.shift()(); };
  run();
  const text = () => doc.findAll((n) => n.tagName === "#text").map((n) => n.data);
  const byClass = (c) => doc.findAll((n) => (n.attributes.class || "").split(" ").includes(c));
  const one = (c) => byClass(c)[0];
  const ready = () => byClass("rm-ready");
  const press = (node) => { node.fire("click"); run(); };
  const type = (id, v, final = true) => { const i = doc.byId(id); i.value = v; i.fire("input"); if (final) i.fire("change"); run(); };
  return { doc, slot, api, queue, run, replaced, rooms, asked, text, byClass, one, ready, press, type, location };
}
const broken = (s) => /undefined|NaN|\[object |function \(|=>|null/.test(s);
const wholeText = (p, label) => { for (const s of p.text()) ok(!broken(s), `${label}: broken text "${s.slice(0, 120)}"`); };

// ---------- states, both languages ----------
for (const [W, lang] of [[EN, "en"], [KO, "ko"]]) {
  const hangul = (s) => /[가-힣]/.test(s), say = (p) => p.one("rm-line").textContent;
  // No file: places only, no walking, the ready change that needs a file is off.
  {
    const p = page(null, { lang }), places = Room.guess(rc, 0);
    wholeText(p, `${lang} no file`);
    ok(p.one("rm-fit").textContent === W.fit.noFile(lab.roomWords.words(lang).num(places.aisles * 2 * places.bays * places.levels * places.perShelf)), `${lang} no file: places line`);
    ok(say(p) === W.noFileLine && p.ready()[2].disabled, `${lang} no file: no walking line, products change off`);
    ok(p.byClass("rm-face").every((n) => n.attributes.class === "rm-face") && p.byClass("rm-key").every((n) => n.hidden), `${lang} no file: no shades, no key`);
    ok(!p.one("rm-people"), `${lang}: no people button without its callback`);
  }
  // One day: the products in no order, the third ready change closes them up, the line is the rooms tool's.
  {
    const p = page("example", { lang });
    wholeText(p, `${lang} example`);
    ok(p.one("rm-where").hidden && p.text().includes(W.whereOneDay), `${lang} example: one day said, no question where best sellers stand`);
    ok(p.ready()[2].textContent === W.ready.closedUp, `${lang} example: closed up offered`);
    ok(say(p) === W.changeSomething, `${lang} example: asks for a change first`);
    for (const [i, b] of p.ready().entries()) {
      ok(!b.disabled, `${lang} example: ready ${i} off`);
      p.press(b);
      ok(b.attributes["aria-pressed"] === "true" && !/rm-busy/.test(p.one("rm-line").attributes.class), `${lang} example: ready ${i} not pressed or still counting`);
      ok(say(p) !== W.changeSomething && say(p) !== W.counting && say(p).startsWith(lab.roomWords.changeWords(lab.roomWords.words(lang), lab.rooms.changesOf(...[p.api.state()].map((x) => [{ room: Room.formOfRoom(rc, x.now) }, { room: Room.formOfRoom(rc, { ...x.now, ...x.change }), products: x.change.products || null }])[0]), "m").slice(0, 8)) && (lang === "en" || hangul(say(p))), `${lang} example: ready ${i} line "${say(p)}"`);
      wholeText(p, `${lang} example ready ${i}`);
    }
    p.press(p.one("rm-back"));
    ok(say(p) === W.changeSomething && p.one("rm-back").disabled, `${lang} example: back to the room as it is`);
  }
  // Several days: the question where best sellers stand; best sellers next to packing offered and counted.
  {
    const p = page("webshop", { lang });
    ok(!p.one("rm-where").hidden && p.ready()[2].textContent === W.ready.sellers, `${lang} webshop: the question and best sellers offered`);
    p.doc.byId("rm-where-beside-packing").checked = true; p.doc.byId("rm-where-beside-packing").fire("change"); p.run();
    ok(p.ready()[2].textContent === W.ready.closedUp, `${lang} webshop: best sellers there already, closed up offered instead`);
    ok(p.one("rm-shades").textContent === W.shades.sellers && p.byClass("rm-face").some((n) => /rm-s4/.test(n.attributes.class)) && p.byClass("rm-key").every((n) => !n.hidden), `${lang} webshop: drawn by best sellers, with the key`);
    p.press(p.ready()[0]); wholeText(p, `${lang} webshop`);
  }
  // No dates: one day.
  { const p = page("undated", { lang }); wholeText(p, `${lang} undated`); ok(p.text().includes(W.whereOneDay), `${lang} undated: one day`); }
  // Too small (from the address): the products that do not fit and the single change that holds them; the changed room refused.
  {
    const p = page("example", { lang, search: "?room=4-3.6-1.5-1-6-m-u" }), w = lab.roomWords.words(lang);
    const fit = p.one("rm-fit").textContent;
    ok(fit.startsWith(W.fit.short("144", "260", "116")) && (fit.endsWith(W.fix.levels(1)) || fit.endsWith(W.fix.aisles(1)) || fit.includes(W.fix.length("").trim().slice(0, 6))), `${lang} too small: "${fit}"`);
    ok(/rm-short/.test(p.byClass("rm-figure")[0].attributes.class), `${lang} too small: the drawing is marked`);
    p.press(p.ready()[1]);
    ok(say(p).startsWith(w.refusedHolds(w, "now", { places: 144, products: 260, spare: -116 }, null, "m").slice(0, 20)), `${lang} too small: the rooms tool refuses the room as given: "${say(p)}"`);
    wholeText(p, `${lang} too small`);
  }
  // The changed room refused: one shelf instead of two.
  {
    const p = page("example", { lang });
    const levels = p.api.state().now.levels;
    p.press(p.doc.byId("rm-then-levels").parent.children[0]); // its - button
    ok(p.api.state().change.levels === levels - 1 && /rm-refused/.test(p.one("rm-line").attributes.class), `${lang} changed room refused: "${say(p)}"`);
  }
  // At the limits: the ready changes that cannot be made are off, never "changes nothing".
  {
    const p = page("example", { lang, search: `?room=${L.aisles[1]}-${(L.bays[0] * rc.PILOT.bayLen).toFixed(1)}-${L.aisleWidthM[1]}-${L.levels[1]}-${L.productsPerShelf[1]}-m-u` });
    ok(p.ready()[0].disabled && p.ready()[1].disabled && !p.ready()[2].disabled, `${lang} at the limits: aisle and wider off`);
    for (const k of ["aisles", "width", "levels", "perShelf"]) ok(p.doc.byId(`rm-now-${k}`).parent.children[2 + (k === "width" ? 1 : 0)].disabled, `${lang} at the limits: ${k} + off`);
    wholeText(p, `${lang} limits`);
  }
  // Feet: said in feet, kept in metres; 40 ft is counted as 10 shelf bays.
  {
    const p = page("example", { lang });
    p.press(p.doc.find((n) => n.attributes["data-unit"] === "ft"));
    p.type("rm-now-length", "40");
    ok(p.doc.byId("rm-now-length").value === "39.4" && p.api.state().now.bays === 10 && /-ft-/.test(p.location.search), `${lang} feet: ${p.doc.byId("rm-now-length").value}, ${p.location.search}`);
    ok(/ft/.test(p.one("rm-floor-line").textContent), `${lang} feet: the floor in feet`);
    p.type("rm-now-length", "4 0"); ok(p.doc.byId("rm-now-length").attributes["aria-invalid"] === "true" && p.api.state().now.bays === 10, `${lang} feet: a bad length is said and changes nothing`);
  }
  // What people carry: a choice and a number, in the address and the callback, the drawing's person carries it.
  {
    const p = page("example", { lang, people: true });
    ok(p.text().includes(W.carry.unanswered(rc.TOTE_UNITS)), `${lang} carry: not chosen is said`);
    const cart = p.doc.byId("rm-carry-cart"); cart.checked = true; cart.fire("change"); p.run();
    ok(p.api.payload().room.carry === 24 && /-c24/.test(p.location.search) && p.rooms.at(-1).room.carry === 24, `${lang} carry: cart in the room, the address and the callback`);
    const carrier = p.doc.find((n) => n.attributes.class === "rm-carrier");
    ok(carrier && +carrier.attributes.height > 0.9, `${lang} carry: the person pushes a cart`);
    p.type("rm-carry-n", "12", false);
    ok(p.api.state().now.carry === 12 && p.doc.byId("rm-carry-other").checked, `${lang} carry: another number`);
    p.press(p.ready()[0]);
    ok(p.text().includes(W.carry.notCounted("12")), `${lang} carry: that the walking is not yet counted with what was chosen is not said`);
    // The people button: shown with its callback, and it gets the room.
    p.press(p.one("rm-people"));
    ok(p.asked.length === 1 && p.asked[0].room.aisles === p.api.state().now.aisles && p.asked[0].room.carry === 12 && p.asked[0].then, `${lang} people: the room goes to the callback`);
    wholeText(p, `${lang} carry`);
  }
}

// ---------- the counts are the count's ----------
{
  const p = page("orders");
  const m = p.api.model(), st = p.api.state(), f = Room.readOrders(lab, { text: FILES.orders });
  const c = rc.countRoom({ aisles: st.now.aisles, aisleLengthM: st.now.bays * 1.2, aisleWidthM: st.now.widthM, levels: st.now.levels, productsPerShelf: st.now.perShelf }, f.day, { rule: "scattered", seed: 1 });
  ok(m.now.places === c.fit.places && m.now.places === st.now.aisles * 2 * st.now.bays * st.now.levels * st.now.perShelf, "places are the count's");
  const g = rc.geometryOf(rc.normalizeRoom({ aisles: st.now.aisles, aisleLengthM: st.now.bays * 1.2, aisleWidthM: st.now.widthM, levels: st.now.levels }).room);
  ok(Math.abs(m.now.drawing.walls.w - g.widthM) < 1e-9 && Math.abs(m.now.drawing.walls.h - g.depthM) < 1e-9 && m.now.drawing.faces.length === st.now.aisles * 2 * st.now.bays, "the drawing is the count's floor");
  ok(m.now.drawing.W === m.then.drawing.W && m.now.drawing.D === m.then.drawing.D, "both drawings on one scale");
  const shaded = m.now.drawing.faces.filter((x) => x.v !== null).length, used = new Set([...c.slotOf.values()].map((s) => rc.placesOf(c.room, c.geometry).locs[Math.floor(s / st.now.perShelf)].id.split("-").slice(0, 3).join("-"))).size;
  ok(shaded === used, `shaded bays ${shaded}, bays with products ${used}`);
  // The line is the rooms tool's first line for the same two rooms (the same sentence the command line prints).
  p.press(p.ready()[0]);
  const t = Room.readyOf(rc, st, f)[0].change, tool = require("../lab/tools/rooms")[0];
  const room = (s) => `aisles=${s.aisles} length=${+(s.bays * 1.2).toFixed(1)} width=${s.widthM} shelves=${s.levels} per-shelf=${s.perShelf}`;
  return tool.run({ file: "lab/samples/orders.csv", now: room(st.now) + " products=scattered", then: `aisles=${t.aisles} length=${+(t.bays * 1.2).toFixed(1)}` }, { baseDir: path.join(__dirname, "..") }).then((out) => {
    ok(p.one("rm-line").textContent === out.answer, `the line "${p.one("rm-line").textContent}" is not the rooms tool's "${out.answer}"`);
    rest();
  });
}

function rest() {
  // ---------- view: hostile text, stale counts, timing, source ----------
  {
    const p = page("hostile", { search: `?room=${encodeURIComponent(HOSTILE[0])}` });
    for (const s of p.text()) ok(!/<img|<script|<svg/.test(s), `hostile: "${s.slice(0, 80)}" shown`);
    ok(p.text().includes(EN.addressNote), "hostile: the address that could not be read is said");
    ok(p.doc.log.attrs.every(([, k, v]) => !/<|>|onerror|onload/.test(v) || k === "d"), "hostile: an attribute holds hostile text");
    ok(!/[<>"]/.test(p.location.search), `hostile: the address written back holds only the room: ${p.location.search}`);
  }
  {
    // Two changes, their counts run in the wrong order: the line is the later change's.
    const doc = makeDoc(), slot = doc.createElement("div"), queue = [];
    doc.body.appendChild(slot);
    const api = Room.mount(slot, { text: FILES.example }, { lab, words: EN, lang: "en", document: doc, schedule: (f) => { queue.push(f); return () => {}; } });
    queue.length = 0;
    const bs = doc.findAll((n) => n.attributes.class === "rm-ready");
    bs[0].fire("click"); bs[1].fire("click");
    queue.reverse().forEach((f) => f());
    const line = doc.find((n) => /rm-line/.test(n.attributes.class || "")).textContent;
    ok(/wide instead of/.test(line), `stale: the older count overwrote the newer: "${line}"`);
    return api.settle().then(() => { ok(true, "settle"); timing(); });
  }
}

function timing() {
  // Every key press counts both rooms: on the example (1,574 rows) well under a frame.
  const f = Room.readOrders(lab, { text: FILES.example }), st = Room.startState(rc, "", f.products), times = [];
  st.change = { aisles: st.now.aisles + 1 };
  for (let i = 0; i < 30; i++) { const t = process.hrtime.bigint(); Room.countBoth(lab, st, f); Room.modelOf(lab, EN, "en", st, f); times.push(Number(process.hrtime.bigint() - t) / 1e6); }
  times.sort((a, b) => a - b);
  ok(times[15] < 16, `a key press takes ${times[15].toFixed(1)} ms (median), more than a frame`);
  // Source: no HTML from strings, no other host, no inline style.
  for (const file of ["src/ask/room.js", "src/ask/room.css", "src/ask/make/room_page.js", "src/ask/make/room.html"]) {
    const text = read(file).replace(/\/\/.*$/gm, "");
    ok(!/\binnerHTML\b|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function|style=/.test(text), `${file}: builds HTML from strings, runs strings or sets a style attribute`);
    ok(![...text.matchAll(/(https?:)?\/\/[a-z0-9.-]+\.[a-z]{2,}/gi)].some((m) => !/w3\.org\/2000\/svg/.test(m[0])), `${file}: another host`);
  }
  ok(/Content-Security-Policy" content="default-src 'self'; script-src 'self'; style-src 'self';/.test(read("src/ask/make/room.html")), "room.html: the page's CSP");
  const bytes = ["src/ask/room.js", "src/ask/room.css"].map((f) => Buffer.byteLength(read(f).replace(/\r\n/g, "\n")));
  // What the form adds to a visit when it is plugged in, before compression (roomlab.js, the count, comes on top: about 105 KB built).
  ok(bytes[0] + bytes[1] < 52000, `room.js and room.css are ${bytes[0] + bytes[1]} bytes, more than 52,000`);
  console.log(`room.js ${bytes[0]} and room.css ${bytes[1]} bytes; a key press ${times[15].toFixed(1)} ms (median of 30, the example)`);
  console.log(`test_ask_room: ${checks} checks passed`);
}
