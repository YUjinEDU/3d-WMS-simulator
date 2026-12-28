// The room form of the answer page (src/ask/room.js) in Node, without a browser (about a second):
//   words: the form's words (room.words.en.js / room.words.ko.js) have the same keys and arguments in both languages
//   limits: every range, step, guess and address check comes from roomCount's LIMITS; widened limits pass unchanged
//   address: ?room= and ?then= give the same rooms back; anything else in them is dropped and said, never shown
//   states: no file, one day, several days, no dates, too small, each ready change at a limit, the changed room refused, feet,
//           what people carry, in both languages: whole sentences only
//   counts: the places, the drawing and the line are the count's and the rooms tool's own (the same sentence as the command line)
//   view: built on a fake document; hostile product names and addresses end up nowhere; the people button only with its callback;
//         an older count that ends later never overwrites a newer one; "What if" closed sends, counts and writes no changed room
//   round: the line drawn for one round has the length of roomCount's tripLength on every trip and on random stops (packing
//          level with an aisle or between two, one aisle to twenty, entered from the back); its metres are the count's
// node scripts/test_ask_room.js
"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Room = require("../src/ask/room.js");
const { makeDoc } = require("./lib/fakeDom");
const EN = require("../src/ask/room.words.en.js"), KO = require("../src/ask/room.words.ko.js");
const { open } = require("../lab/lib/question");
const lab = { rc: require("../lab/lib/roomCount"), rooms: require("../lab/lib/rooms"), roomWords: require("../lab/lib/roomWords"), pace: require("../lab/lib/pace"), readTable: require("../lab/lib/orders").readTable,
  splitDays: require("../lab/lib/orderDay").splitDays, dayPlan: require("../lab/lib/orderDay").plan,
  ...require("../lab/lib/listForm"), ...require("../lab/lib/listPlace") }; // as src/ask/make/room_lab.js gives it to the page
const rc = lab.rc, L = rc.LIMITS;
let checks = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); checks++; };
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const HOSTILE = ['<img src=x onerror=alert(1)>', "<script>alert(2)</script>", '"><svg onload=alert(3)>'];
const FILES = {
  example: read("src/ask/examples/footwear-2023-01-12.csv"),           // one day, 260 products
  webshop: read("lab/samples/people/webshop.csv"),                     // two days
  candles: require("../src/ask/make/candles_csv").csv(),               // five days: people's normal day is not the rooms tool's first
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
  const narrow = { ...rc, LIMITS: Object.freeze({ aisles: [4, 12], bays: [3, 10], aisleWidthM: [1.2, 2.4], levels: [1, 6], productsPerShelf: [1, 40] }) }; // written here, so that the comparison does not move with the count's own
  for (const r of [rc, wide, narrow]) for (const n of [0, 1, 20, 58, 260, 855, 2654, 4985, 20000, 200000]) {
    const g = Room.guess(r, n), places = g.aisles * 2 * g.bays * g.levels * g.perShelf;
    ok(inside(g, r.LIMITS), `guess for ${n} products outside the limits: ${JSON.stringify(g)}`);
    const most = r.LIMITS.aisles[1] * 2 * r.LIMITS.bays[1] * r.LIMITS.levels[1] * r.LIMITS.productsPerShelf[1];
    if (n) ok(places >= Math.min(n, most), `guess for ${n} products holds only ${places}`);
  }
  // Widened limits: the steps, the typed values and the address take them as they come (30 m aisles, 20 aisles).
  const s = { aisles: 19, bays: 24, widthM: 2.9, levels: 7, perShelf: 59 };
  ok(Room.stepped(wide, "aisles", s, 1).aisles === 20 && Room.stepped(wide, "aisles", { ...s, aisles: 20 }, 1).aisles === 20, "widened: aisles step to 20 and stop");
  ok(Room.readValue(wide, "length", "30", "m").bays === 25 && Room.readValue(narrow, "length", "30", "m") === null, "widened: a 30 m aisle is taken, and refused under narrower limits");
  ok(Room.decode(wide, "20-30-1.5-8-60-m") && !Room.decode(narrow, "20-30-1.5-8-60-m"), "widened: the address takes 20 aisles of 30 m");
  // Each end of today's limits, through the steps.
  for (const [k, lo, hi] of [["aisles", L.aisles[0], L.aisles[1]], ["levels", L.levels[0], L.levels[1]], ["perShelf", L.productsPerShelf[0], L.productsPerShelf[1]]]) {
    ok(Room.stepped(rc, k, { ...s, [k]: lo }, -1)[k] === lo && Room.stepped(rc, k, { ...s, [k]: hi }, 1)[k] === hi, `${k}: steps stop at ${lo} and ${hi}`);
  }
  ok(Room.stepped(rc, "length", { ...s, bays: L.bays[1] }, 1).bays === L.bays[1] && Room.stepped(rc, "width", { ...s, widthM: L.aisleWidthM[0] }, -1).widthM === L.aisleWidthM[0], "length and width steps stop at the limits");
  ok(Room.readValue(rc, "length", "40", "ft").bays === 10 && Room.readValue(rc, "length", "12,0", "m").bays === 10 && Room.readValue(rc, "aisles", "8.5", "m") === null && Room.readValue(rc, "aisles", "1e1", "m") === null, "typed values: feet, a comma, no fractions of an aisle, no exponents");
}

// ---------- address ----------
{
  const st = { unit: "ft", now: { aisles: 8, bays: 10, widthM: 1.5, levels: 4, perShelf: 6, carry: 24, pace: 72.5, packing: "left" }, where: "fronts", change: { aisles: 9, bays: 9 } };
  const q = Room.searchWith(rc, "?lang=ko&room=old&x=1", st);
  ok(q === "?lang=ko&x=1&room=8-12-1.5-4-6-ft-f-c24-p72.5-tl&then=9-10.8-1.5-4-6-u-tl", `address: ${q}`);
  const back = Room.startState(rc, q, 100);
  assert.deepEqual([back.unit, back.now, back.where, back.change], [st.unit, st.now, st.where, st.change], "address: the same rooms back"); checks++;
  for (const bad of [...HOSTILE, "8-12-1.5-4-6-m-u-c0", "99-12-1.5-4-6", "8-12.5-1.5-4-6", "8-12-9-4-6", "8-12-1.5-4-6-m-z", "%E0%A4%A", "8-12-1.5-4-6-m-u-c1000", "8-12-1.5-4-6-m-u-p0", "8-12-1.5-4-6-m-u-p1001", "8-12-1.5-4-6-m-u-p7.25", "8-12-1.5-4-6-m-u-p-c4", "8-12-1.5-4-6-m-u-tm", "8-12-1.5-4-6-m-u-tl-p5"]) {
    const s2 = Room.startState(rc, `?room=${encodeURIComponent(bad)}&then=${encodeURIComponent(bad)}`, 260);
    ok(s2.note && s2.guessed && JSON.stringify(s2).indexOf("<") < 0 && !s2.change.aisles, `address ${bad}: not dropped and said`);
  }
  ok(Room.startState(rc, "?room=%E0%A4%A", 260).note, "address: a broken escape is dropped");
  // the room behind the #, never in the query a host is sent; ?room= of an older link is taken out of it
  const a = Room.addressWith(rc, { pathname: "/w/", search: "?lang=ko&room=old&then=old&x=1", hash: "#ask-step-room" }, st);
  ok(a === "/w/?lang=ko&x=1#" + Room.searchWith(rc, "", st).slice(1) && /#room=8-12-1\.5-4-6-ft-f-c24-p72\.5/.test(a), `address behind the #: ${a}`);
  ok(Room.addressWith(rc, { pathname: "/", search: "?room=old", hash: "" }, st).startsWith("/#room="), "address: an older link's query goes whole");
}

// ---------- the fake page ----------
function page(name, { lang = "en", search = "", people = false, open = true, locale = "en-GB", whatIf = false, more = {} } = {}) {
  const doc = makeDoc(), slot = doc.createElement("div"), queue = [], replaced = [], rooms = [], asked = [], before = doc.createElement("p");
  doc.body.appendChild(slot);
  // search: the query of an older link, or (from #) the address as the form writes it, the room behind the #
  const location = search.startsWith("#") ? { pathname: "/", search: "", hash: search } : { pathname: "/", search, hash: "" };
  const history = { state: null, replaceState: (s, t, url) => { replaced.push(url); const at = url.indexOf("#"), q = url.slice(0, at < 0 ? url.length : at); location.search = q.slice(q.indexOf("?") < 0 ? q.length : q.indexOf("?")); location.hash = at < 0 ? "" : url.slice(at); } };
  const api = Room.mount(slot, name ? { text: FILES[name] } : null, { lab, words: lang === "en" ? EN : KO, lang, document: doc, address: true, location, history,
    schedule: (f) => { queue.push(f); return () => {}; }, onRoom: (r) => rooms.push(r), locale, whatIf, ...more, ...(people && { onPeople: (r, which) => asked.push(which ? { ...r, which } : r), beforePeople: before, afterThen: doc.createElement("p") }) });
  const run = () => { while (queue.length) queue.shift()(); };
  run();
  if (open && !api.open()) { doc.find((n) => (n.attributes.class || "") === "rm-whatif").fire("click"); run(); }
  const text = () => doc.findAll((n) => n.tagName === "#text").map((n) => n.data);
  const byClass = (c) => doc.findAll((n) => (n.attributes.class || "").split(" ").includes(c));
  const one = (c) => byClass(c)[0];
  const ready = () => byClass("rm-ready");
  const press = (node) => { node.fire("click"); run(); };
  const type = (id, v, final = true) => { const i = doc.byId(id); i.value = v; i.fire("input"); if (final) i.fire("change"); run(); };
  return { doc, slot, before, api, queue, run, replaced, rooms, asked, text, byClass, one, ready, press, type, location };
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
    ok(p.ready()[2].textContent === W.ready.closedUp && p.one("rm-shades").textContent === W.shades.scattered, `${lang} example: closed up offered, products in no order`);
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
    // "I don't know": best sellers assumed beside packing, said beside the drawing before anything is pressed; best sellers moved
    // there then move nothing, and the line says so and what it is worth from products in no order (the rooms tool's count of it).
    ok(p.one("rm-shades").textContent === W.shades.unknown && p.byClass("rm-face").some((n) => /rm-s4/.test(n.attributes.class)), `${lang} webshop, I don't know: the assumption not said beside the drawing, or not drawn`);
    p.press(p.ready()[2]);
    { const f = Room.readOrders(lab, { text: FILES.webshop }), st = p.api.state(), r = Room.lineOf(lab, lang, st, f), none = Room.lineOf(lab, lang, { ...st, where: "scattered" }, f);
      ok(r.kind === "assumed" && say(p) === Room.lineSaid(W, r) && say(p).startsWith(W.assumed.now + " ") && r.assumed.verdict === none.kind && none.text.includes(r.assumed.pct), `${lang} webshop, I don't know: best sellers moved said as "${say(p)}" (in no order: "${none.text}")`);
      wholeText(p, `${lang} webshop assumed`); }
    // and a shelf changed on top: counted from the assumed room, not said as nothing moving
    p.press(p.doc.find((n) => n.attributes["aria-label"] === `${W.colThen}: ${W.fields.aisles.more}`));
    { const st = p.api.state(), r = Room.lineOf(lab, lang, st, Room.readOrders(lab, { text: FILES.webshop }));
      ok(st.change.products === "beside-packing" && st.change.aisles && r.kind !== "assumed" && !say(p).startsWith(W.assumed.now) && say(p) === r.text, `${lang} webshop, I don't know: best sellers and an aisle more said as "${say(p)}"`); }
    p.press(p.one("rm-back"));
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
    ok(p.api.state().now.aisles === 4 && !/room=/.test(p.location.search) && /^#room=4-3\.6-/.test(p.location.hash), `${lang}: an older link's ?room= is read and written back behind the # (${p.location.search} ${p.location.hash})`);
    const fit = p.one("rm-fit").textContent;
    ok(fit.startsWith(W.fit.short("144", "260", "116")) && (fit.endsWith(W.fix.levels(1)) || fit.endsWith(W.fix.aisles(1)) || fit.includes(W.fix.length("").trim().slice(0, 6))), `${lang} too small: "${fit}"`);
    ok(/rm-short/.test(p.byClass("rm-figure")[0].attributes.class), `${lang} too small: the drawing is marked`);
    p.press(p.ready()[1]);
    ok(say(p).startsWith(w.refusedHolds(w, "now", { places: 144, products: 260, spare: -116 }, null, "m").slice(0, 20)), `${lang} too small: the rooms tool refuses the room as given: "${say(p)}"`);
    wholeText(p, `${lang} too small`);
  }
  // Too small, with the people button: it waits, says why, and the smallest change is a button that makes it; then it asks.
  {
    const p = page("example", { lang, search: "?room=4-3.6-1.5-1-6-m-u", people: true }), fix = p.one("rm-makeroom"), people = p.one("rm-people");
    ok(people.disabled && p.one("rm-people-short").textContent === W.peopleShort && !fix.hidden && Object.values(W.makeRoom).some((f) => fix.textContent.startsWith(f(1).slice(0, 4))), `${lang} too small: the people button waits, the change is offered ("${fix.textContent}")`);
    p.press(people);
    ok(!p.asked.length, `${lang} too small: the people button asks nothing while the products do not fit`);
    p.press(fix);
    ok(!p.one("rm-fit").attributes.class.includes("rm-bad") && !people.disabled && fix.hidden && p.one("rm-people-short").textContent === "", `${lang} too small: the change makes room ("${p.one("rm-fit").textContent}")`);
    p.press(people);
    ok(p.asked.length === 1, `${lang} too small: after the change the people button asks`);
  }
  // Shelves already at their most: the smallest change is longer aisles, also a button (the count names it aisleLengthM).
  {
    const p = page("example", { lang, search: `?room=1-${(2 * rc.PILOT.bayLen).toFixed(1)}-1.5-${L.levels[1]}-10-m-u`, people: true }), fix = p.one("rm-makeroom"), people = p.one("rm-people");
    const longer = W.makeRoom.length("@").split("@")[0];
    ok(people.disabled && !fix.hidden && fix.textContent.startsWith(longer), `${lang} too small, shelves at their most: longer aisles offered ("${fix.textContent}")`);
    p.press(fix);
    ok(!people.disabled && fix.hidden, `${lang} too small, shelves at their most: the longer aisles make room ("${p.one("rm-fit").textContent}")`);
  }
  // The changed room's people button: off until the change differs and holds the products, then it asks with "then".
  {
    const p = page("example", { lang, people: true }), then = p.one("rm-people-then");
    ok(then && then.disabled && then.textContent === W.peopleThen, `${lang} changed room's people: off before a change`);
    p.press(then); ok(!p.asked.length, `${lang} changed room's people: asks nothing before a change`);
    p.press(p.ready()[0]);
    ok(!then.disabled, `${lang} changed room's people: on once the change holds the products`);
    p.press(then);
    const a = p.asked.at(-1);
    ok(p.asked.length === 1 && a.which === "then" && a.then && a.then.aisles === p.api.payload().then.aisles, `${lang} changed room's people: asks with the changed room (${JSON.stringify(a && a.then)})`);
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
    for (const k of ["aisles", "width", "levels", "perShelf"]) {
      const plus = p.doc.byId(`rm-now-${k}`).parent.children[2], hint = p.doc.byId(`rm-now-${k}-hint`), before = p.api.state().now;
      ok(!plus.disabled && hint.textContent === "", `${lang} at the limits: ${k} + off, or its range said before anybody went there`);
      p.press(plus);
      const [lo, hi] = Room.limitsOf(rc)[k === "width" ? "widthM" : k].map((x) => (k === "width" ? lab.roomWords.words(lang).len(x, "m") : String(x)));
      ok(JSON.stringify(p.api.state().now) === JSON.stringify(before) && hint.textContent === W.fields[k].hint(lo, hi), `${lang} at the limits: ${k} + moved, or the range not said: "${hint.textContent}"`);
    }
    wholeText(p, `${lang} limits`);
  }
  // Feet: said in feet, kept in metres; 40 ft is counted as 10 shelf bays.
  {
    const p = page("example", { lang });
    p.press(p.doc.find((n) => n.attributes["data-unit"] === "ft"));
    p.type("rm-now-length", "40");
    ok(p.doc.byId("rm-now-length").value === "39.4" && p.api.state().now.bays === 10 && /-ft-/.test(p.location.hash), `${lang} feet: ${p.doc.byId("rm-now-length").value}, ${p.location.hash}`);
    ok(/ft/.test(p.one("rm-floor-line").textContent), `${lang} feet: the floor in feet`);
    p.type("rm-now-length", "4 0"); ok(p.doc.byId("rm-now-length").attributes["aria-invalid"] === "true" && p.api.state().now.bays === 10, `${lang} feet: a bad length is said and changes nothing`);
  }
  // What people carry: a choice and a number, in the address and the callback, the drawing's person carries it.
  {
    const p = page("example", { lang, people: true });
    ok(p.text().includes(W.carry.unanswered(rc.TOTE_UNITS)), `${lang} carry: not chosen is said`);
    ok(p.api.payload().guessed === true, `${lang} the form's first room is sent as a guess`);
    const cart = p.doc.byId("rm-carry-cart"); cart.checked = true; cart.fire("change"); p.run();
    ok(p.api.payload().room.carry === 24 && /-c24/.test(p.location.hash) && p.rooms.at(-1).room.carry === 24, `${lang} carry: cart in the room, the address and the callback`);
    ok(p.rooms.at(-1).guessed === false, `${lang} carry: chosen, the room is the visitor's and no longer a guess`);
    const carrier = p.doc.find((n) => n.attributes.class === "rm-carrier");
    ok(carrier && +carrier.attributes.height > 0.9, `${lang} carry: the person pushes a cart`);
    p.type("rm-carry-n", "12", false);
    ok(p.api.state().now.carry === 12 && p.doc.byId("rm-carry-other").checked, `${lang} carry: another number`);
    p.press(p.ready()[0]);
    { const f = Room.readOrders(lab, { text: FILES.example }), st = p.api.state(), basket = Room.lineOf(lab, lang, { ...st, now: { ...st.now, carry: null } }, f).text;
      ok(!p.text().includes(W.carry.notCounted("12")) && say(p) === Room.lineOf(lab, lang, st, f).text && say(p) !== basket, `${lang} carry: the walking is not counted with the 12 pieces chosen: "${say(p)}" / "${basket}"`); }
    // The people button: shown with its callback, the page's node (its deadline) just before it, and it gets the room.
    { const box = p.doc.find((n) => (n.children || []).includes(p.before)), at = box ? box.children.indexOf(p.before) : -1;
      ok(at >= 0 && box.children[at + 1] === p.one("rm-people"), `${lang} people: the page's node stands just before the button`); }
    p.press(p.one("rm-people"));
    ok(p.asked.length === 1 && p.asked[0].room.aisles === p.api.state().now.aisles && p.asked[0].room.carry === 12 && p.asked[0].then, `${lang} people: the room goes to the callback`);
    wholeText(p, `${lang} carry`);
  }
  // How fast people pick: empty is not said and the room's own is the placeholder; typed, it goes into the room, the address,
  // the callback and the changed room; far from shelf picking or beyond what the room can give it is asked back, never
  // refused; a wrong number is said and not sent; the drawing does not move with it. (The example room with a basket: the
  // count gives 41 to 153 lines an hour, its own 119, slow under about 66; with a cart 61 to 324.)
  {
    const p = page("example", { lang, people: true }), input = p.doc.byId("rm-pace"), ask = () => p.doc.byId("rm-pace-ask").textContent, n = lab.roomWords.words(lang).num;
    const svg = () => JSON.stringify(p.byClass("rm-drawing").map((d) => d.children.map((c) => c.attributes)));
    const m = p.api.model().pace, drawn = svg();
    ok(p.api.payload().room.pace === null && !/-p\d/.test(p.location.hash) && ask() === "", `${lang} pace: not said, yet sent or asked back`);
    ok(p.text().includes(W.pace.label) && p.text().includes(W.pace.help) && p.doc.find((n2) => n2.tagName === "label" && n2.attributes.for === "rm-pace"), `${lang} pace: the question, its help and its label`);
    ok(m.own > m.lo && m.own < m.hi && input.attributes.placeholder === W.pace.about(n(m.own)), `${lang} pace: the room's own as the placeholder: ${input.attributes.placeholder} (${m.lo} to ${m.hi})`);
    p.type("rm-pace", "80", false);
    ok(p.api.payload().room.pace === 80 && /-p80(&|$)/.test(p.location.hash) && p.rooms.at(-1).room.pace === 80 && p.rooms.at(-1).guessed === false && ask() === "", `${lang} pace: 80 in the room, the address and the callback, not asked back`);
    ok(svg() === drawn, `${lang} pace: the drawing changed with the pace`);
    ok(page("example", { lang, search: p.location.hash }).doc.byId("rm-pace").value === "80", `${lang} pace: not read back from the address`);
    p.type("rm-pace", "152", false); ok(ask() === W.pace.fastBasket(n(152)), `${lang} pace: above 150 with a basket not asked back: "${ask()}"`);
    p.type("rm-pace", "160", false); ok(ask() === W.pace.roomHigh(n(160), n(m.hi)) && p.api.payload().room.pace === 160, `${lang} pace: beyond the room not said, or not kept: "${ask()}"`);
    p.type("rm-pace", "50", false); ok(/^\d+$/.test(ask().match(/(\d+)/g)[1]) && ask() === W.pace.slowPick(n(50), ask().match(/(\d+)/g)[1]) && p.api.payload().room.pace === 50, `${lang} pace: 50 here (over 60 s a pick) not asked back as slow, or not kept: "${ask()}"`);
    p.type("rm-pace", "30", false); ok(ask() === W.pace.roomLow(n(30), n(m.lo)), `${lang} pace: under the room's least (two minutes a pick) not said: "${ask()}"`);
    ok(p.doc.byId("rm-pace-lines").textContent === W.pace.lines(n(1574), n(208)), `${lang} pace: what a line is in this file not said: "${p.doc.byId("rm-pace-lines").textContent}"`);
    p.type("rm-pace", "7,5x", false);
    ok(input.attributes["aria-invalid"] === "true" && ask() === W.pace.bad && p.api.payload().room.pace === null && !/-p\d/.test(p.location.hash), `${lang} pace: a wrong number not said, or sent`);
    p.type("rm-pace", "", false); ok(input.attributes["aria-invalid"] === "false" && ask() === "" && p.api.payload().room.pace === null, `${lang} pace: emptied, still said`);
    const cart = p.doc.byId("rm-carry-cart"); cart.checked = true; cart.fire("change"); p.run();
    ok(input.attributes.placeholder === W.pace.about(n(p.api.model().pace.own)) && p.api.model().pace.own > m.own, `${lang} pace: the placeholder does not follow what people carry`);
    p.type("rm-pace", "200", false); ok(ask() === "", `${lang} pace: 200 with a cart asked back`);
    p.type("rm-pace", "310", false); ok(ask() === W.pace.fastCart(n(310)), `${lang} pace: above 300 with a cart not asked back: "${ask()}"`);
    p.type("rm-pace", "150", false); ok(ask() === "", `${lang} pace: 150 with a cart asked back: "${ask()}"`);
    // The changed room has the same people; the rooms tool's line counts their seconds a pick, and refuses a pace beyond the room in words.
    p.press(p.ready()[0]);
    const f = Room.readOrders(lab, { text: FILES.example }), st = p.api.state(), line = Room.lineOf(lab, lang, st, f);
    ok(p.api.payload().then.pace === 150 && line.kind !== "refused" && say(p) === line.text, `${lang} pace: not in the changed room, or the line not the rooms tool's with it: "${say(p)}"`);
    // People for the changed room keep the seconds a pick of the room now (roomNow), as roomstep.js people() sends the room.
    const tp = p.api.payload().then, as = ({ carry, pace, ...r }) => ({ ...r, ...(carry && { carry }), ...(pace && { pace }) });
    const pick = (room) => { const q = open({ text: FILES.example, encoding: null }, { room }, null); return q.forDay(q.asks.at(-1)).room.data.pace; };
    const inNow = pick(as({ ...tp.roomNow, carry: tp.carry, pace: tp.pace })), inThen = pick(as(tp));
    ok(tp.roomNow && tp.roomNow.aisles === st.now.aisles && inThen.roomNow && inThen.pickSec === inNow.pickSec && inThen.perHour === 150, `${lang} pace: people fit the pick again in the changed room (${inThen.pickSec} s against ${inNow.pickSec} s in the room now)`);
    for (const [pace, carry] of [[900, 24], [30, null]]) {
      const far = Room.lineOf(lab, lang, { ...st, now: { ...st.now, pace, carry } }, f);
      ok(far.kind === "refused" && !broken(far.text) && !/pace=|--now|--then/.test(far.text) && (lang === "en" ? new RegExp(`\\b${pace}\\b`).test(far.text) : hangul(far.text)), `${lang} pace: ${pace} not refused in the page's words: "${far.text}"`);
    }
    p.press(p.one("rm-people"));
    ok(p.asked.at(-1).room.pace === 150, `${lang} pace: not sent with the people button`);
    // The placeholder and the bounds are the people count's own (question.js on the same room, file and carrier, on its first day
    // answered: the day it counts a pace on), "I don't know" included; the form and people take and refuse the same paces.
    for (const [file, where] of [["example", "unknown"], ["webshop", "unknown"], ["webshop", "scattered"], ["candles", "unknown"], ["candles", "scattered"]]) for (const carry of [null, 24]) {
      const fl = Room.readOrders(lab, { text: FILES[file] }), s0 = Room.startState(rc, "", fl.products, "m");
      s0.now.carry = carry; s0.where = where;
      const mm = Room.modelOf(lab, W, lang, s0, fl).pace, q = open({ text: FILES[file], encoding: null }, { room: { ...Room.formOfRoom(rc, s0.now), ...(carry && { carry }), ...(where !== "unknown" && { products: where }) } }, null);
      const pp = q.forDay(q.asks[0]).room.data.pace;
      ok(q.asks[0] === null ? fl.days === 1 : fl.paceDay === q.asks[0].day, `${lang} pace ${file}: the form counts its pace on ${fl.paceDay}, people on ${q.asks[0] && q.asks[0].day}`); // null: one day
      ok(Math.abs(mm.own - pp.own) <= 0.5 && Math.abs(mm.lo - pp.lo) <= 1 && Math.abs(mm.hi - pp.hi) <= 1, `${lang} pace ${file} ${where} ${carry}: the form ${mm.own}/${mm.lo}/${mm.hi}, people ${pp.own}/${pp.lo}/${pp.hi}`);
      if (lang === "en") for (const [pace, takes] of [[mm.hi, true], [mm.hi + 1, false], [mm.lo, true], [mm.lo - 1, false]]) {
        const s1 = { ...s0, now: { ...s0.now, pace } }, form = Room.modelOf(lab, W, lang, s1, fl).pace.ask, room = { ...Room.formOfRoom(rc, s1.now), ...(carry && { carry }), pace, ...(where !== "unknown" && { products: where }) };
        let people = true; try { const q1 = open({ text: FILES[file], encoding: null }, { room }, null); q1.forDay(q1.asks[0]); } catch (e) { if (!/pace|lines an hour/i.test(String(e.message))) throw e; people = false; }
        // why answers the last day only, but counts the pace on people's first day first (q.paceDay), so it takes the same paces
        let why = true; try { const q2 = open({ text: FILES[file], encoding: null }, { room }, null); q2.paceDay(); q2.forDay(q2.asks.at(-1)); } catch (e) { if (!/pace|lines an hour/i.test(String(e.message))) throw e; why = false; }
        const formTakes = form !== W.pace.roomHigh(String(pace), String(mm.hi)) && form !== W.pace.roomLow(String(pace), String(mm.lo));
        // and the rooms tool's line in "What if" (rooms.js compare on the same day, placed as people place it)
        const line = file === "example" ? null : Room.lineOf(lab, lang, { ...s1, change: { widthM: Math.round((s1.now.widthM + 0.1) * 10) / 10 } }, fl), lineTakes = line ? line.kind !== "refused" : takes;
        // best sellers moved alone with "I don't know": said as assumed with any pace the field takes (worth counted from no order)
        if (where === "unknown" && takes && file !== "example") { const a = Room.lineOf(lab, lang, { ...s1, change: { products: "beside-packing" } }, fl); ok(a.kind === "assumed", `pace ${file} ${carry} ${pace}: best sellers moved said as "${a.text}"`); }
        ok(formTakes === takes && people === takes && why === takes && lineTakes === takes, `pace ${file} ${where} ${carry} ${pace}: the form ${formTakes ? "takes" : "refuses"} it, people ${people ? "take" : "refuse"} it, why ${why ? "takes" : "refuses"} it, the line: "${line && line.text}"`);
      }
    }
    wholeText(p, `${lang} pace`);
  }
  // Where the packing table stands: three choices; the room, the address, people and the drawing follow; in "What if" a moved
  // table is a change of its own (the products on the same shelves), and a shelf changed after it drops it (one at a time).
  {
    const p = page("example", { lang, people: true }), table = () => p.byClass("rm-table").filter((n) => n.tagName === "rect")[0];
    const mid = +table().attributes.x;
    ok(p.doc.byId("rm-table-middle").checked && p.api.payload().room.packing === undefined && !/-t[lr]/.test(p.location.hash), `${lang} table: not in the middle at first`);
    const left = p.doc.byId("rm-table-left"); left.checked = true; left.fire("change"); p.run();
    ok(p.api.payload().room.packing === "left" && /-tl(&|$)/.test(p.location.hash) && +table().attributes.x < mid && p.one("rm-round").textContent !== "", `${lang} table: left not in the room, the address or the drawing (${table().attributes.x} against ${mid})`);
    ok(page("example", { lang, search: p.location.hash }).doc.byId("rm-table-left").checked, `${lang} table: not read back from the address`);
    p.press(p.one("rm-people")); ok(p.asked.at(-1).room.packing === "left", `${lang} table: not sent with the people button`);
    const mid2 = p.doc.byId("rm-table-middle"); mid2.checked = true; mid2.fire("change"); p.run();
    const r = p.ready()[3];
    ok(r.textContent === W.ready.tableEnd && !r.disabled, `${lang} table: no ready change that moves it`);
    p.press(r);
    const f = Room.readOrders(lab, { text: FILES.example }), st = p.api.state(), both = Room.countBoth(lab, st, f), line = Room.lineOf(lab, lang, st, f);
    const ids = (c) => { const pl = rc.placesOf(c.room, c.geometry); return JSON.stringify([...c.slotOf].map(([k, sl]) => [k, pl.locs[Math.floor(sl / c.room.productsPerShelf)].id]).sort()); };
    ok(st.change.packing === "left" && /then=[^&]*-tl/.test(p.location.hash) && p.one("rm-products-then").textContent === W.tableThen.left, `${lang} table moved: not the change, or not said`);
    ok(both.then.count.ok && ids(both.then.count) === ids(both.now.count) && both.then.count.walking.metres !== both.now.count.walking.metres, `${lang} table moved: the products did not stay on their shelves, or the walk did not move`);
    ok(line.kind !== "refused" && say(p) === line.text, `${lang} table moved: the line not the rooms tool's: "${say(p)}"`);
    const tp = p.api.payload().then;
    ok(tp.packing === "left" && tp.roomNow && tp.roomNow.packing === undefined, `${lang} table moved: people not told where it stood (roomNow ${JSON.stringify(tp.roomNow)}), so they would place the products again`);
    p.press(p.doc.find((n) => n.attributes["aria-label"] === `${W.colThen}: ${W.fields.aisles.more}`));
    ok(p.api.state().change.packing === undefined && p.api.state().change.aisles !== undefined && p.ready()[3].attributes["aria-pressed"] === "false", `${lang} table: a shelf changed after the table moved did not drop it`);
    const lst = Room.readyOf(rc, { ...st, now: { ...st.now, packing: "right" }, change: {} }, f)[3];
    ok(lst.id === "tableMiddle" && lst.change.packing === "middle", `${lang} table at an end: the ready change is not back to the middle`);
    wholeText(p, `${lang} table`);
  }
  // Without a file the room has no pace of its own: no placeholder, and only the plain questions back.
  {
    const p = page(null, { lang }), ask = () => p.doc.byId("rm-pace-ask").textContent;
    ok(p.doc.byId("rm-pace").attributes.placeholder === undefined, `${lang} pace: a placeholder without a file`);
    p.type("rm-pace", "10", false); ok(ask() === W.pace.slow(lab.roomWords.words(lang).num(10)), `${lang} pace: under 15 not asked back: "${ask()}"`);
  }
}

// ---------- the visitor's list of where products stand ----------
// Read (setList), it fills the room and is sent as payload.list while it is used (placed on the room now), with the changed
// room too (people carry its products from the room now, then.roomNow); the count places every product on the shelf people
// place it on (lab/lib/listPlace.js); removed or not fitting, nothing of it is sent.
{
  const LIST = read("lab/samples/people/webshop_places.csv"), W = EN;
  const p = page("webshop", { lang: "en", people: true }), more = (k) => p.press(p.doc.find((n) => n.attributes["aria-label"] === `${W.colThen}: ${W.fields[k].more}`));
  const asked = p.api.setList(LIST);
  ok(asked && !asked.ok && asked.parts && !p.api.payload().list && p.api.payload().guessed === true, "list: the parts question not asked, or the list sent before it is answered");
  const parts = asked.parts.guess, f = p.api.setList(LIST, { parts }), st = p.api.state(), pay = p.api.payload();
  ok(f.ok && st.now.aisles === 2 && st.now.bays === 4 && st.now.levels === 4 && st.now.perShelf === 2, `list: the room not filled from it: ${JSON.stringify(st.now)}`);
  ok(pay.list && pay.list.text === LIST && pay.list.parts === parts && pay.guessed === false && !/list|places/.test(p.location.search + p.location.hash), `list: not sent as read (${JSON.stringify(pay.list && { ...pay.list, text: pay.list.text.length })}), or in the address`);
  const fl = Room.readOrders(lab, { text: FILES.webshop }), lw = lab.listWhere(LIST, fl.items, { parts }), both = Room.countBoth(lab, st, fl, lw);
  const q = open({ text: FILES.webshop, encoding: null, where: { text: LIST } }, { room: (({ carry, pace, ...r }) => r)(pay.room), parts }, null), day = q.forDay(q.asks.at(-1));
  const people = new Map(q.base("day.csv", day, { packers: 2 }).layout.placement.map(([id, x]) => [x, id])), pl = rc.placesOf(both.now.count.room, both.now.count.geometry);
  const counted = new Map([...both.now.count.slotOf].map(([x, k]) => [x, pl.locs[Math.floor(k / both.now.count.room.productsPerShelf)].id]));
  ok(both.list && people.size > 0 && JSON.stringify([...counted].sort()) === JSON.stringify([...people].sort()), `list: the form's count does not put the products where people put them (${counted.size} and ${people.size})`);
  ok(day.room.data.where, "list: people did not use it");
  ok(p.api.model().now.shades === W.shades.list, `list: the drawing's note says "${p.api.model().now.shades}"`);
  more("length"); ok(p.api.payload().list && p.api.payload().then.roomNow.aisleLengthM === 4.8, "list: a longer aisle, the list or the room now not sent with it");
  const line = Room.lineOf(lab, "en", p.api.state(), fl, lw), plain = Room.lineOf(lab, "en", p.api.state(), fl);
  ok(line.kind !== "refused" && line.text !== plain.text && p.one("rm-line").textContent === line.text, `list: the rooms tool's line not counted with it: "${line.text}" (without: "${plain.text}")`);
  more("aisles"); ok(p.api.payload().list && p.api.payload().then.roomNow.aisles === 2, "list: a third aisle, the list no longer sent with the room now it describes");
  // The page's half (src/ask/roomstep.js, as page.js runs it) with this very payload, kept as page.js keeps it (setRoom): what
  // it asks people with for each room, and people taking the changed room with the list (placed on its roomNow).
  {
    const vm = require("node:vm"), win = { document: { addEventListener() {} }, location: { hash: "" } };
    win.window = win; vm.createContext(win); vm.runInContext(read("src/ask/roomstep.js"), win, { filename: "roomstep.js" });
    const pay2 = p.api.payload(), kept = { ...pay2, where: p.api.state().where }, step = win.AskRoomStep({ W: () => ({}), room: () => kept, lang: () => "en" });
    const now = step.options(), then = step.people("then");
    ok(now.room.aisles === pay2.room.aisles && JSON.stringify(now.where) === JSON.stringify(pay2.list) && JSON.stringify(step.list("then")) === JSON.stringify(pay2.list),
      `roomstep: the room now and the list for both rooms, as the form sends them (${JSON.stringify({ aisles: now.room.aisles, list: !!now.where })})`);
    ok(then.aisles === pay2.then.aisles && JSON.stringify(then.roomNow) === JSON.stringify(pay2.then.roomNow), `roomstep: the changed room with its roomNow as the form sends it (${JSON.stringify(then.roomNow)})`);
    const qt = open({ text: FILES.webshop, encoding: null, where: { text: pay2.list.text } }, { room: then, parts: pay2.list.parts }, null), dt = qt.forDay(qt.asks.at(-1));
    ok(dt.room && dt.room.data.where && dt.room.data.form.aisles === pay2.then.aisles, `roomstep: people take the changed room with the list (${dt.room && dt.room.data.form.aisles} aisles)`);
  }
  p.api.setList(null); ok(!p.api.payload().list, "list: removed, still sent");
  const big = page("webshop", { lang: "en" }); big.api.setList(LIST, { parts });
  big.press(big.doc.find((n) => n.attributes["aria-label"] === W.fields.aisles.more));
  ok(!big.api.payload().list, "list: sent with a room of more aisles than it has (people would refuse it)");
}

// ---------- the changed room the form counts is the one people play ----------
// Each ready change (one aisle more, wider, best sellers, closed up, the table moved) and a change of shelves, on the example
// (one day: products in no order) and on webshop.csv with its list: the room as roomstep.js people() sends it (then, with
// roomNow, carry and pace only when said, products where they stand, the list as where), every product on the shelf the form
// counts it on (countBoth), and the seconds a pick those of the room now.
{
  const LIST = read("lab/samples/people/webshop_places.csv"), parts = "aisle=1 bay=2 shelf=3";
  const sent = (pay, which, now) => { const room = which === "then" && pay.then, { carry, pace, ...r } = room || pay.room, where = (room && pay.thenWhere) || now || "unknown";
    return { ...r, ...(carry && { carry }), ...(pace && { pace }), ...(where !== "unknown" && { products: where }) }; };
  const placed = (file, room, list) => { const q = open({ text: FILES[file], encoding: null, ...(list && { where: { text: list.text } }) }, { room, ...(list && { parts: list.parts }) }, null), day = q.forDay(q.asks.at(-1));
    return { map: new Map(q.base("day.csv", day, { packers: 2 }).layout.placement.map(([id, x]) => [x, id])), pace: day.room.data.pace }; };
  const ids = (c) => { const pl = rc.placesOf(c.room, c.geometry); return new Map([...c.slotOf].map(([x, k]) => [x, pl.locs[Math.floor(k / c.room.productsPerShelf)].id])); };
  // "I don't know" on a file of several days: best sellers beside packing in the form as in people (the webshop with no where said).
  for (const [file, withList, where] of [["example", false], ["webshop", false], ["webshop", false, "scattered"], ["webshop", false, "beside-packing"], ["webshop", true]]) for (const press of [0, 1, 2, 3, "levels"]) {
    const p = page(file, { lang: "en", more: { readFile: async (f) => f.content } });
    if (withList) p.api.setList(LIST, { parts });
    if (where) { const r = p.doc.byId(`rm-where-${where}`); r.checked = true; r.fire("change"); p.run(); }
    p.type("rm-pace", "60", false);
    if (press === "levels") p.press(p.doc.find((n) => n.attributes["aria-label"] === `${EN.colThen}: ${EN.fields.levels.more}`));
    else { const r = p.ready()[press]; if (!r || r.disabled) continue; p.press(r); }
    const pay = p.api.payload(), st = p.api.state(), fl = Room.readOrders(lab, { text: FILES[file] });
    if (!pay.then) continue;
    const both = Room.countBoth(lab, st, fl, withList ? lab.listWhere(LIST, fl.items, { parts }) : null), form = ids(both.then.count);
    const people = placed(file, sent(pay, "then", where), pay.list), now = placed(file, sent(pay, "now", where), pay.list), same = [...form].filter(([x, id]) => people.map.get(x) === id).length;
    ok(both.then.count.ok && same === form.size && same === people.map.size, `${file} ${where || ""} ${press}: ${same} of ${form.size} products where the form counts them (${JSON.stringify(st.change)})`);
    ok(people.pace.pickSec === now.pace.pickSec && people.pace.roomNow, `${file} ${press}: ${people.pace.pickSec} s a pick in the changed room, ${now.pace.pickSec} s in the room now`);
  }
}

// ---------- "What if" closed, the unit, the carry field, the limits sentence ----------
for (const [W, lang] of [[EN, "en"], [KO, "ko"]]) {
  const p = page("example", { lang, open: false }), hidden = (n) => n.hidden === true;
  ok(!p.api.open() && !/then=/.test(p.location.hash) && p.api.payload().then === null && p.one("rm-line").textContent === "" && hidden(p.byClass("rm-figure")[1]) && hidden(p.one("rm-cols")), `${lang} closed: a changed room shown, sent or written`);
  ok(p.byClass("rm-hint").every((n) => n.textContent === "" || ["rm-carry-n-hint", "rm-pace-help", "rm-pace-lines", "rm-list-help"].includes(n.attributes.id)), `${lang}: a range said before anybody went beyond it`);
  ok(p.one("rm-cannot").textContent === W.cannot && !/\d/.test(W.cannot), `${lang}: the limits sentence holds numbers`);
  const toggle = p.one("rm-whatif");
  p.press(toggle);
  ok(p.api.open() && toggle.attributes["aria-expanded"] === "true" && !hidden(p.byClass("rm-figure")[1]) && p.one("rm-line").textContent === W.changeSomething, `${lang} open: the second room not shown`);
  p.press(p.ready()[0]);
  ok(/then=/.test(p.location.hash) && p.api.payload().then, `${lang} open: the change not in the address or the callback`);
  p.press(toggle); const queued = p.queue.length;
  ok(!p.api.open() && !/then=/.test(p.location.hash) && p.api.payload().then === null && p.rooms.at(-1).then === null && queued === 0 && p.one("rm-line").textContent === "", `${lang} closed again: the changed room still sent or counted`);
  p.press(toggle);
  ok(p.ready()[0].attributes["aria-pressed"] === "true" && /then=/.test(p.location.hash), `${lang} open again: the change was not kept`);
  // The address with a changed room opens it.
  ok(page("example", { lang, open: false, search: p.location.hash }).api.open(), `${lang}: an address with then= did not open "What if"`);
  // The page's "Try a change": the form opens with "What if" open, or opens it when the form is there already.
  { const w = page("example", { lang, open: false, whatIf: true }), c = page("example", { lang, open: false }), wasOpen = c.api.open(); c.api.whatIf();
    ok(w.api.open() && !wasOpen && c.api.open() && c.one("rm-whatif").attributes["aria-expanded"] === "true", `${lang}: "Try a change" does not open "What if"`); }
  // "Another number": its field only once it is chosen, and the sentence about a piece once.
  const q = page("example", { lang, open: false }), box = q.one("rm-carry-other");
  ok(hidden(box), `${lang} carry: the field for another number shown before it is chosen`);
  const other = q.doc.byId("rm-carry-other"); other.checked = true; other.fire("change"); q.run();
  ok(!hidden(box) && q.text().filter((t) => t.includes(W.carry.otherHint)).length === 1, `${lang} carry: the field not shown, or the piece said twice`);
  // The unit: feet from the browser in the United States, metres elsewhere and in Korean; the address decides over both.
  ok(page(null, { lang, open: false, locale: "en-US" }).api.state().unit === (lang === "ko" ? "m" : "ft") && page(null, { lang, open: false, locale: "de-DE" }).api.state().unit === "m", `${lang} unit: not guessed from the browser`);
  ok(page(null, { lang, open: false, locale: "en-US", search: "?room=6-9.6-1.5-4-6-m-u" }).api.state().unit === "m", `${lang} unit: the address does not decide`);
}
for (const [loc, unit] of [["en-US", "ft"], ["en-GB", "m"], ["es-419", "m"], ["my-MM", "ft"], ["en-Latn-US", "ft"], ["en-LR", "ft"], ["", "m"], [null, "m"], ["en-USA", "m"], ["usa", "m"]]) ok(Room.unitOf(loc, "en") === unit, `unit of ${loc}`);

// ---------- the words in the drawing, narrowest room to widest ----------
// "Packing" is written only inside the walls (its width from its letters, measured on the screen by scripts/e2e/room.js), and
// the scale bar stands in the margin left of packing: 1 m, or 5 ft (3 ft where 5 does not fit) with its words, never beyond
// the drawing's edge. The narrowest rooms of the range are one aisle of 1.2 and of 1.5 m (2.2 and 2.5 m, 7.2 and 8.2 ft, wide).
for (const [W, lang] of [[EN, "en"], [KO, "ko"]]) for (const unit of ["m", "ft"]) {
  const em = [...W.key.packing].reduce((n, c) => n + (c.charCodeAt(0) > 0x2e80 ? 1 : c === " " ? 0.3 : 0.58), 0), kept = [];
  for (const r of [[L.aisles[0], L.bays[0], L.aisleWidthM[0]], [1, 10, 1.5], [2, 8, 1.5], [6, 8, 1.5], [L.aisles[1], L.bays[1], L.aisleWidthM[1]]]) {
    const st = { unit, now: { aisles: r[0], bays: r[1], widthM: r[2], levels: 4, perShelf: 6, carry: null, pace: null }, where: "unknown", change: {} };
    const d = Room.modelOf(lab, W, lang, st, null).now.drawing, fs = d.font, x0 = d.walls.x + d.wall / 2, x1 = d.walls.x + d.walls.w - d.wall / 2, l = d.label, b = d.bar;
    ok(!l || (l.anchor === "end" ? l.x - em * fs >= x0 && l.x <= x1 : l.x >= x0 && l.x + em * fs <= x1) && l.y - fs >= d.strip.y, `${lang} ${unit} ${r.join("x")}: "${W.key.packing}" beyond the walls`);
    kept.push(!!l);
    ok(b.x + b.len <= x0 - d.wall && b.x - 0.05 >= 0 && b.len === (unit === "ft" ? b.ft * 0.3048 : 1) && (unit === "m" || [3, 5].includes(b.ft)), `${lang} ${unit} ${r.join("x")}: the bar ${b.x} + ${b.len} (${b.ft} ft) not in the margin left of the walls at ${x0}`);
  }
  ok(!kept[0] && kept[2] && kept[3] && kept[4], `${lang} ${unit}: "${W.key.packing}" left out or kept where it should not be: ${kept}`);
}

// ---------- the day chosen in the answer ----------
// A file of several days, one day chosen under the answer: the drawing, the round and the pace are of that day, the pace the
// one people count on it; the form is not built again, so the room, the open "What if" and the list stay; no day: as before.
{
  for (const name of ["candles", "webshop"]) {
    const p = page(name, { search: "?room=4-6-1.4-4-6-m-f" }), first = JSON.stringify(p.api.model()), kept = JSON.stringify(p.api.state()), days = Room.readOrders(lab, { text: FILES[name] }).inputs.days.map((d) => d.day), seen = new Set();
    ok(days.length > 1, `day ${name}: a file of one day tests nothing`);
    for (const day of days) {
      p.api.setDay(day); p.run();
      const f = Room.readOrders(lab, { text: FILES[name], day }), st = p.api.state(), m = p.api.model(), q = open({ text: FILES[name], encoding: null }, { day, room: { ...Room.formOfRoom(rc, st.now), products: "fronts" } }, null), of = q.forDay(q.asks[0]);
      ok(f.day.day === day && f.paceDay === day && q.asks[0].day === day, `day ${name} ${day}: the form draws ${f.day.day} and counts its pace on ${f.paceDay}, people on ${q.asks[0].day}`);
      ok(Math.abs(m.pace.own - of.room.data.pace.own) <= 0.5, `day ${name} ${day}: the form's pace ${m.pace.own}, people's ${of.room.data.pace.own}`);
      const c = rc.countRoom(Room.formOfRoom(rc, st.now), rc.prepareDay(f.inputs, day), { rule: "fronts" }), r = Room.roundOf(lab, c, { ...f, byCarry: undefined }, rc.TOTE_UNITS), w = lab.roomWords.words("en");
      ok(m.now.round === EN.round(r.orders, w.num(r.orders), w.len(r.metres, "m")) && p.one("rm-round").textContent === m.now.round, `day ${name} ${day}: the round is "${m.now.round}", not that day's`);
      ok(JSON.stringify(m) === JSON.stringify(Room.modelOf(lab, EN, "en", st, f)), `day ${name} ${day}: not what a form opened on that day shows`);
      ok(JSON.stringify(st) === kept && p.api.open(), `day ${name} ${day}: the room or the open "What if" changed`);
      seen.add(JSON.stringify(m.now.drawing));
    }
    ok(seen.size === days.length, `day ${name}: ${seen.size} drawings for ${days.length} days`);
    for (const none of [undefined, "", "1999-01-01"]) { p.api.setDay(days.at(-1)); p.api.setDay(none); p.run(); ok(JSON.stringify(p.api.model()) === first, `day ${name}: ${JSON.stringify(none)} is not the form as it opens`); }
  }
  const p = page("webshop"); p.api.setList(read("lab/samples/people/webshop_places.csv"), { parts: "aisle=1 bay=2 shelf=3" });
  const before = JSON.stringify(p.api.payload()); ok(p.api.payload().list, "day: no list to keep");
  p.api.setDay(Room.readOrders(lab, { text: FILES.webshop }).inputs.days.at(-1).day); p.run();
  ok(JSON.stringify(p.api.payload()) === before, "day: the visitor's list went with the day");
  for (const name of ["example", "undated"]) { const one = page(name), m = JSON.stringify(one.api.model()); one.api.setDay("2023-01-12"); one.run(); ok(JSON.stringify(one.api.model()) === m, `day ${name}: a file of one day changed`); }
}

// ---------- one round ----------
{
  // On every trip of the example and of two days, in rooms of each size: the drawn way is as long as the count's.
  for (const name of ["example", "webshop", "orders"]) {
    const f = Room.readOrders(lab, { text: FILES[name] });
    for (const room of [{ aisles: 4, aisleLengthM: 3.6, aisleWidthM: 1.2, levels: 6, productsPerShelf: 40 }, { aisles: 7, aisleLengthM: 9.6, aisleWidthM: 1.5, levels: 4, productsPerShelf: 6 }, { aisles: 12, aisleLengthM: 12, aisleWidthM: 2.4, levels: 6, productsPerShelf: 40 }]) {
      const c = rc.countRoom(room, f.day, { rule: "scattered", seed: 1 });
      if (!c.ok) continue;
      for (const carry of [4, 8, 24]) {
        const r = Room.roundOf(lab, c, f, carry);
        ok(r && r.metres > c.geometry.legsM, `${name}: no round with ${carry}`);
        const day = rc.prepareDay(f.inputs, f.day.day, { toteUnits: carry });
        for (let i = 0; i < day.trips.length; i += Math.max(1, day.trips.length >> 7)) {
          const way = Room.roundOf(lab, c, f, carry, i);
          if (!way) continue;
          const stops = new Map(), pl = rc.placesOf(c.room, c.geometry);
          for (const [k] of day.trips[i]) for (const l of day.orders[k].lines) { const loc = pl.locs[Math.floor(c.slotOf.get(l.sku) / room.productsPerShelf)], x = stops.get(loc.aisle); if (!x) stops.set(loc.aisle, [loc.x, loc.x]); else { x[0] = Math.min(x[0], loc.x); x[1] = Math.max(x[1], loc.x); } }
          ok(Math.abs(way.metres - c.geometry.legsM - rc.tripLength(stops, c.geometry)) < 1e-6, `${name} trip ${i}: drawn ${way.metres} m, counted ${rc.tripLength(stops, c.geometry) + c.geometry.legsM} m`);
        }
        ok(JSON.stringify(Room.roundOf(lab, c, f, carry)) === JSON.stringify(r), `${name}: the round is not the same twice`);
      }
    }
  }
  // Random stops: packing level with an aisle or between two (an even number, packing in the middle), 1 to 20 aisles, entered from the back.
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  let fromBack = 0;
  for (let n = 0; n < 3000; n++) {
    const aisles = 1 + Math.floor(rnd() * 20), g = rc.geometryOf({ aisles, bays: 1 + Math.floor(rnd() * 25), aisleWidthM: 1.2, levels: 1, productsPerShelf: 1, packingAt: rnd() < 0.5 ? "middle" : undefined });
    const stops = new Map();
    for (let k = 1 + Math.floor(rnd() * aisles); k > 0; k--) { const a = Math.floor(rnd() * aisles), x0 = g.rackX0 + rnd() * (g.rackX1 - g.rackX0), x1 = g.rackX0 + rnd() * (g.rackX1 - g.rackX0); stops.set(a, [Math.min(x0, x1), Math.max(x0, x1)]); }
    const way = Room.tripPath(stops, g), want = rc.tripLength(stops, g);
    if (way.points.some(([, x]) => x === g.backX)) fromBack++;
    ok(Math.abs(way.length - want) < 1e-6 && way.points[0][1] === g.frontX && way.points.at(-1)[1] === g.frontX, `random stops ${n} (${aisles} aisles, packing row ${g.ioRow}): drawn ${way.length}, counted ${want}`);
    ok(way.points.every((p, i) => !i || p[0] === way.points[i - 1][0] || p[1] === way.points[i - 1][1]), `random stops ${n}: a leg that is not along an aisle or a cross aisle`);
  }
  ok(fromBack > 300, `random stops: only ${fromBack} ways go by the back`);
  // The sentence and the drawing: the round's own metres, the same trip in the changed room, none when the room is too small.
  for (const [W, lang] of [[EN, "en"], [KO, "ko"]]) {
    const p = page("example", { lang }), m = p.api.model(), w = lab.roomWords.words(lang), st = p.api.state(), f = Room.readOrders(lab, { text: FILES.example });
    const c = rc.countRoom(Room.formOfRoom(rc, st.now), f.day, { rule: "scattered", seed: 1 }), r = Room.roundOf(lab, c, f, rc.TOTE_UNITS);
    ok(m.now.round === W.round(r.orders, w.num(r.orders), w.len(r.metres, "m")) && p.one("rm-round").textContent === m.now.round, `${lang} round: "${m.now.round}"`);
    ok(m.now.drawing.route.length === r.points.length + 2 && m.now.drawing.stops.length > 0, `${lang} round: not drawn`);
    p.press(p.ready()[1]);
    const m2 = p.api.model(), c2 = rc.countRoom(Room.formOfRoom(rc, { ...st.now, ...p.api.state().change }), f.day, { rule: "scattered", seed: 1 }, { slotOf: c.slotOf });
    ok(m2.then.round === W.roundThen(w.len(Room.roundOf(lab, c2, f, rc.TOTE_UNITS, r.trip).metres, "m")), `${lang} round: the changed room walks another trip: "${m2.then.round}"`);
    const small = page("example", { lang, search: "?room=4-3.6-1.5-1-6-m-u" }).api.model();
    ok(small.now.round === "" && small.now.drawing.route === null, `${lang} round: drawn in a room that does not hold the products`);
    ok(page(null, { lang }).api.model().now.drawing.route === null, `${lang} round: drawn without a file`);
  }
  // Every order larger than what one person carries: no round, and said.
  const big = "order,sku,qty\n" + Array.from({ length: 30 }, (_, i) => `o${i},p${i % 9},9`).join("\n") + "\n";
  const pb = (() => { FILES.big = big; return page("big"); })();
  ok(pb.api.model().now.round === EN.roundNone && pb.api.model().now.drawing.route === null, `round: every order cut, yet "${pb.api.model().now.round}"`);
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
    ok(!/[<>"]/.test(p.location.hash), `hostile: the address written back holds only the room: ${p.location.hash}`);
  }
  {
    // Two changes, their counts run in the wrong order: the line is the later change's.
    const doc = makeDoc(), slot = doc.createElement("div"), queue = [];
    doc.body.appendChild(slot);
    const api = Room.mount(slot, { text: FILES.example }, { lab, words: EN, lang: "en", document: doc, schedule: (f) => { queue.push(f); return () => {}; } });
    doc.find((n) => n.attributes.class === "rm-whatif").fire("click");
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
  // 52,000 until 2026-12-27; 68,000 since the drawing became a room (walls, racks, measures, one round of the file) and the form three steps;
  // 69,000 for the button that makes room for the file's products and the people button that waits for it; 70,000 (2026-12-27)
  // for "Try a change" (whatIf) and the changed room's people button; 74,000 (2026-12-27) for the question how fast people pick; 76,000
  // (2026-12-27) for "Packing" written only inside the walls, the bar in feet and the notes under the drawing; 77,000
  // (2026-12-27) for a slow pace counted and said, and what one line of the file is, beside the question; 79,000 (2026-12-27)
  // for where the packing table stands (three choices, a ready change, the products kept on their shelves when it moves); 81,000
  // (2026-12-27) for the visitor's list of where products stand counted in both rooms and the line; 82,000 (2026-12-27) for its
  // field; 83,000 (2026-12-27) for "I don't know" said beside the drawing as assumed, and what best sellers moved are worth without it; 84,000 (2026-12-27) for the pace counted on people's first day and the room behind the # of the address (addressWith, never sent to the host); 85,000 (2026-12-28) for the day chosen in the answer (setDay). The list's questions are in roomlist.js, loaded when a list is chosen, under 6,000 bytes.
  ok(bytes[0] + bytes[1] < 85000, `room.js and room.css are ${bytes[0] + bytes[1]} bytes, more than 85,000`);
  const listBytes = Buffer.byteLength(read("src/ask/roomlist.js").replace(/\r\n/g, "\n"));
  ok(listBytes < 6000, `roomlist.js is ${listBytes} bytes, more than 6,000`);
  console.log(`room.js ${bytes[0]} and room.css ${bytes[1]} bytes; a key press ${times[15].toFixed(1)} ms (median of 30, the example)`);
  listUi().then(() => console.log(`test_ask_room: ${checks} checks passed`), (e) => { console.error(e); process.exitCode = 1; });
}

// The list's field and questions (src/ask/roomlist.js, loaded when a list is chosen; here required, and the file read by the
// readFile option instead of AskEngine.text): the reader's guess of the parts shown checked and changeable, a column asked,
// what the list says about the room, why it is not used, removed, a file that cannot be read; both languages.
async function listUi() {
  const LIST = read("lab/samples/people/webshop_places.csv"), flush = () => new Promise((r) => setTimeout(r, 0)), items = Room.readOrders(lab, { text: FILES.webshop }).items;
  globalThis.AskRoomList = require("../src/ask/roomlist.js");
  const choose = async (p, file) => { const input = p.doc.byId("rm-list-file"); input.files = [file]; input.fire("change"); await flush(); await flush(); p.run(); };
  for (const [W, lang] of [[EN, "en"], [KO, "ko"]]) {
    const p = page("webshop", { lang, more: { readFile: async (f) => f.content } }), input = p.doc.byId("rm-list-file");
    ok(input && input.attributes.type === "file" && p.text().includes(W.list.label) && !p.doc.byId("rm-list-aisle-0"), `${lang} list: no field, or questions before a list`);
    ok(!page(null, { lang }).doc.byId("rm-list-file"), `${lang} list: a field without an order file`);
    await choose(p, { name: "places.csv", content: LIST });
    const parts = p.api.payload().list && p.api.payload().list.parts, lf = lab.listForm(LIST, items, { parts });
    ok(parts && p.text().includes(W.list.named("places.csv")) && p.doc.byId("rm-list-aisle-0").checked && p.doc.byId("rm-list-bay-1").checked && p.doc.byId("rm-list-level-2").checked,
      `${lang} list: not read with the reader's guess of the parts (${parts}), or the guess not shown checked`);
    ok(lf.ok && p.text().includes(lf.room.words[lang]) && p.text().includes(lf.read.words[lang]) && !p.byClass("rm-list-no").length, `${lang} list: what it says about the room and one code not shown`);
    wholeText(p, `${lang} list read`);
    const swap = p.doc.byId("rm-list-bay-2"); swap.checked = true; swap.fire("change"); p.run();
    const swapped = p.api.payload().list;
    ok(!swapped || swapped.parts !== parts, `${lang} list: another part chosen for the bay, the list read the same (${swapped && swapped.parts})`);
    const back = p.doc.byId("rm-list-bay-1"); back.checked = true; back.fire("change"); p.run();
    ok(p.api.payload().list && p.api.payload().list.parts === parts, `${lang} list: the bay chosen back, not read as at first`);
    p.press(p.doc.find((n) => n.attributes["aria-label"] === W.fields.aisles.more));
    ok(!p.api.payload().list && p.text().includes(W.list.notUsed(2, 3)) && p.doc.byId("rm-list-aisle-0"), `${lang} list: a room of 3 aisles, the list's 2: not said why it is not used`);
    p.press(p.one("rm-list-remove"));
    ok(!p.api.payload().list && !p.doc.byId("rm-list-aisle-0") && !p.text().includes(W.list.named("places.csv")) && input.value === "", `${lang} list: removed, still there`);
    const cols = page("webshop", { lang, more: { readFile: async (f) => f.content } });
    await choose(cols, { name: "two.csv", content: "article,slot a,slot b\n" + LIST.trim().split(/\r?\n/).slice(1).map((l) => { const [x, y] = l.split(","); return `${x},${y},${y.replace("A-", "C-").replace("B-", "D-")}`; }).join("\n") });
    ok(cols.doc.byId("rm-list-place-0") && cols.text().includes(W.list.column.place) && !cols.api.payload().list, `${lang} list: two place columns, none asked`);
    const second = cols.doc.byId("rm-list-place-1"); second.checked = true; second.fire("change"); cols.run();
    const used = cols.api.payload().list;
    ok(used && used.columns && used.columns.place === "slot b" && cols.api.state().now.aisles === 2, `${lang} list: the place column chosen, not read with it (${JSON.stringify(used && used.columns)})`);
    const bad = page("webshop", { lang, more: { readFile: async (f) => { if (!f.content) throw Error("bad bytes"); return f.content; } } });
    await choose(bad, { name: "places.csv", content: LIST });
    ok(bad.api.payload().list, `${lang} list: the first list not used`);
    await choose(bad, { name: "x.csv" });
    ok(bad.text().includes(W.list.unread("bad bytes")) && !bad.api.payload().list && bad.one("rm-list-remove"), `${lang} list: a file that cannot be read, not said, or the list before it still sent`);
    // two files chosen one after the other, the first read last: the second is the room's
    let release; const slow = page("webshop", { lang, more: { readFile: (f) => (f.name === "late.csv" ? new Promise((r) => { release = () => r(f.content); }) : Promise.resolve(f.content)) } });
    const input2 = slow.doc.byId("rm-list-file");
    input2.files = [{ name: "late.csv", content: LIST }]; input2.fire("change"); await flush();
    await choose(slow, { name: "two.csv", content: "article,slot a,slot b\nTEA-001,A-01-1,C-01-1" });
    release(); await flush(); await flush(); slow.run();
    ok(slow.text().includes(W.list.named("two.csv")) && !slow.text().includes(W.list.named("late.csv")) && !slow.api.payload().list, `${lang} list: a file read late took the place of the one chosen after it`);
  }
}
