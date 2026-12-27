"use strict";
// The sentences of `people --room` and `why --room` (docs/design/two-rooms.md, "people in the visitor's own room"): what was
// given about the room, what was assumed, what is not in it, what people carry, where the products stand. They take the
// place of crewWords' "the warehouse is not yours" sentence and of its trolley sentences; the crowding sentences about
// 1.47 m aisles do not apply (people pass each other freely here). Pure: data in (ctx.room, built by question.js), sentences
// out, so the page can word the same answer again in another language.
//   const said = roomSentences(ctx.room, "en");   // [sentence, ...] for the "Assumed:" list, in this order
const roomWords = require("./roomWords");
const { ORDERS_A_TRIP } = require("./roomCount");

const num = (n) => n.toLocaleString("en-US");
const sec = (x) => (Math.round(x * 10) / 10).toFixed(1);
const nOf = (n, one, many) => `${num(n)} ${n === 1 ? one : many}`;
const CART = 8; // more than this on one trip is a cart, not a tote (what-to-ask.md)

const EN = {
  yours: "This is your room as you gave it, and what is not known about it is assumed: shelf bays of 1.2 m, and people who pass each other freely in the aisles (nobody waits for room, and company in an aisle costs nothing). Not in it: stock and refilling, your building's walls and doors, sorting orders on a cart. Read the times as your room's on these guesses, and the differences between crews as firmer than the times.",
  carry: (n, given) => given
    ? `People carry ${num(n)} shoe ${n === 1 ? "box" : "boxes"} on a trip, as you said.${n > CART ? " Somebody with a cart passes others here as freely as somebody with a tote, so this is the best case for a cart." : ""}`
    : `People carry a tote of ${n} shoe boxes on a trip, a guess. What people carry moves the crew more than the shape of the room (on a busy test day 5 pickers with a tote of 4, 3 with a cart of 24): say carry= the shoe boxes one person takes on a trip.`,
  // pace: question.js paceIn (the lines an hour given, or the engine's own here; lab/lib/pace.js, docs/design/pace.md).
  pace: (p) => p.given
    ? (p.roomNow
      // The answer is for a changed room (then=, the page's "What if"): the pick is the room now's, the lines an hour follow here.
      ? `One person picks ${num(p.perHour)} order lines in an hour of picking in the room now, as you said: that is ${sec(p.pickSec)} s a pick at the shelf. The same people pick as fast in this room, where its walk makes that about ${Math.round(p.on)} lines an hour.`
      : `One person picks ${num(p.perHour)} order lines in an hour of picking, as you said: here, with what people carry, that is ${sec(p.pickSec)} s a pick at the shelf; the rest of each line is the walk and the start and end of its trip.${p.on !== undefined && Math.abs(p.on - p.perHour) >= 1 ? ` On this day the same people make about ${Math.round(p.on)} an hour.` : ""}`)
      + `${p.slow ? " That is slow for each product taken from a shelf (in shelf picking it is under a minute): count the lines of the hours of picking only, not of breaks or other work." : ""} Any waiting in your hour is in that pick too, so the crew errs on the side of one too many.`
    : `One person picks about ${Math.round(p.own)} order lines an hour here, a guess: the simulation's own pace (15 s a pick at waist height). If your people pick more lines an hour, the crew comes out smaller; if fewer, larger. Say pace= the order lines one person picks in an hour of picking (from shelves usually 50 to 100).`,
  trips: (lines, min, n, cap) => `A pick trip ends when ${lines} units or ${min} min of orders have come in, when ${n === 1 ? "the one shoe box" : `the ${n} shoe boxes`} a person carries are full, or at ${cap} orders, whichever is first; a larger order goes out over several trips.`,
  places: {
    "beside-packing": (given) => `Products stand by the sales of the file's other days, the best sellers in the aisles beside packing${given ? ", as you said" : " (assumed; say products=fronts or products=scattered if yours stand otherwise)"}.`,
    fronts: () => "Products stand by the sales of the file's other days, the best sellers at the front of every aisle, as you said.",
    scattered: (given, seed) => `Products stand in no order (one map, seed ${seed})${given ? ", as you said" : ""}.`,
    oneDay: (seed) => `The file has one day, so its best sellers cannot be told from other days: products stand in no order (one map, seed ${seed}). Say products=beside-packing with a file of several days.`,
    "closed-up": () => "The products of the room now stand closed up towards packing, on the nearest places in their order along the walk, as you said.",
  },
  // A changed room (roomNow, then=): the table moved, the products did not (roomCount carryInto keeps their shelves).
  tableFrom: (from) => ` They stand where they stood with the packing table ${{ left: "at the left end of the front wall", middle: "in the middle of the front wall", right: "at the right end of the front wall" }[from]}: only the table moved.`,
  // A changed room with the visitor's list: the list's room is not this one, so its products went over in their order along the walk.
  listGone: (g) => ` Your list describes a room of ${g.list} aisle${g.list === 1 ? "" : "s"}, not this one of ${g.room}: its products go over into it in their order along the walk from packing, as the rooms tool carries them.`,
  products: (file, kept) => kept ? `${num(kept)} products stand in the room: the file's ${num(file)}, and the others you keep in between.` : `The room holds the file's ${nOf(file, "product", "products")} and no others (say --products if you keep more).`,
  slow: (s) => `If people lose 6 s whenever somebody else is in their aisle, ${s.late ? `${nOf(s.was, "picker", "pickers")} ${s.was === 1 ? "misses" : "miss"} the deadline` : `a picker more than ${s.was} saves ${s.saves} min, more than the ${s.little} min below which one more saves little`}: then ${nOf(s.pickers, "picker", "pickers")} rather than ${s.was}.`,
  error: {
    perShoeBoxRoom: "With a room, say what one person carries on a trip as carry= in the room (the shoe boxes), not perShoeBox.",
    productsNeedRoom: "products (how many products you keep) goes with a room: give room as well.",
    whereNeedsRoom: "Your list of where products stand goes with a room: give room as well (its aisles and shelves can come from the list).",
    thenNeedsRoom: "then (only what changes in the room) goes with a room: give room as well, the room as it is now.",
  },
};

const KO = {
  yours: "여러분이 준 방이고, 모르는 것은 가정했습니다: 선반 칸 1.2 m, 통로에서 사람들은 서로 자유롭게 지나칩니다(자리를 기다리지 않고, 통로에 다른 사람이 있어도 시간이 들지 않습니다). 들어 있지 않은 것: 재고와 보충, 건물의 벽과 문, 카트 위에서 주문을 나누는 일. 시각은 이 가정 아래 여러분 방의 시각으로, 인원끼리의 차이는 시각보다 단단한 것으로 읽으세요.",
  carry: (n, given) => given
    ? `한 번에 신발 상자 ${num(n)}개를 나릅니다(말씀하신 대로).${n > CART ? " 여기서는 카트를 든 사람도 토트를 든 사람처럼 자유롭게 지나치므로, 카트에 가장 좋은 경우입니다." : ""}`
    : `한 번에 신발 상자 ${n}개짜리 토트를 나른다고 짐작했습니다. 무엇을 나르는지가 방 모양보다 인원을 더 크게 바꿉니다(바쁜 시험 날에 토트 4개로 피커 5명, 카트 24개로 3명): carry= 로 한 사람이 한 번에 나르는 신발 상자 수를 알려 주세요.`,
  pace: (p) => p.given
    ? (p.roomNow
      ? `지금 방에서 한 사람이 피킹하는 한 시간에 주문 ${num(p.perHour)}줄을 집습니다(말씀하신 대로): 선반에서 한 번 집는 데 ${sec(p.pickSec)}초입니다. 같은 사람들이 이 방에서도 그만큼 빨리 집으므로, 이 방의 걷기로는 한 시간에 약 ${Math.round(p.on)}줄입니다.`
      : `한 사람이 피킹하는 한 시간에 주문 ${num(p.perHour)}줄을 집습니다(말씀하신 대로): 이 방에서 이만큼 나르면 선반에서 한 번 집는 데 ${sec(p.pickSec)}초이고, 줄마다 나머지는 걷기와 그 피킹의 출발과 내려놓기입니다.${p.on !== undefined && Math.abs(p.on - p.perHour) >= 1 ? ` 이 날에는 같은 사람들이 한 시간에 약 ${Math.round(p.on)}줄을 집습니다.` : ""}`)
      + `${p.slow ? " 선반에서 상품 하나를 집는 데는 느린 시간입니다(선반 피킹에서는 1분 안쪽입니다): 쉬는 시간이나 다른 일이 아니라 피킹한 시간의 줄 수만 세어 주세요." : ""} 여러분의 한 시간에 들어 있는 기다림도 이 시간에 들어가므로, 인원은 모자라기보다 한 명 남는 쪽으로 틀립니다.`
    : `이 방에서 한 사람이 한 시간에 주문 약 ${Math.round(p.own)}줄을 집는다고 짐작했습니다: 시뮬레이션의 기본 속도(허리 높이에서 한 번 집는 데 15초)입니다. 실제로 더 많이 집으면 인원이 줄고, 적게 집으면 늘어납니다: pace= 로 한 사람이 피킹하는 한 시간에 집는 주문 줄 수를 알려 주세요(선반에서는 보통 50~100).`,
  trips: (lines, min, n, cap) => `피킹 한 번은 주문이 ${lines}개 또는 ${min}분어치 들어오거나, 한 사람이 나르는 신발 상자 ${n}개가 차거나, 주문 ${cap}건이 되면 끝납니다(먼저 오는 쪽). 더 큰 주문은 여러 번에 나갑니다.`,
  places: {
    "beside-packing": (given) => `상품은 파일의 다른 날 판매량 순으로, 잘 팔리는 것이 포장 옆 통로에 있습니다${given ? "(말씀하신 대로)" : "(가정; 다르면 products=fronts 또는 products=scattered)"}.`,
    fronts: () => "상품은 파일의 다른 날 판매량 순으로, 잘 팔리는 것이 모든 통로 앞쪽에 있습니다(말씀하신 대로).",
    scattered: (given, seed) => `상품은 순서 없이 놓여 있습니다(지도 하나, 시드 ${seed})${given ? "(말씀하신 대로)" : ""}.`,
    oneDay: (seed) => `파일이 하루뿐이라 다른 날로 잘 팔리는 상품을 알 수 없어, 상품을 순서 없이 놓았습니다(지도 하나, 시드 ${seed}). 여러 날의 파일이면 products=beside-packing 을 쓸 수 있습니다.`,
    "closed-up": () => "지금 방의 상품을 포장 쪽으로 모아, 걷는 순서대로 가장 가까운 자리에 두었습니다(말씀하신 대로).",
  },
  tableFrom: (from) => ` 상품은 포장대가 앞벽 ${{ left: "왼쪽 끝", middle: "가운데", right: "오른쪽 끝" }[from]}에 있을 때의 자리에 그대로 있고, 포장대만 옮겼습니다.`,
  listGone: (g) => ` 목록은 통로 ${g.list}개의 방을 적은 것이라 통로 ${g.room}개인 이 방과 다릅니다: 목록의 상품은 포장에서 걷는 순서대로 이 방으로 옮겨 놓았습니다(rooms 도구가 옮기는 대로).`,
  products: (file, kept) => kept ? `방에 상품 ${num(kept)}가지가 있습니다: 파일의 ${num(file)}가지와, 그 사이에 두는 나머지.` : `방에는 파일의 상품 ${num(file)}가지만 있습니다(더 두면 --products).`,
  slow: (s) => `통로에 다른 사람이 있을 때마다 6초씩 잃는다면 ${s.late ? `피커 ${s.was}명으로는 마감을 넘기므로` : `피커를 ${s.was}명보다 한 명 늘리면 ${s.saves}분 줄어 '조금'의 기준 ${s.little}분보다 많으므로`}, 피커 ${s.was}명이 아니라 ${s.pickers}명입니다.`,
  error: {
    perShoeBoxRoom: "방이 있으면 한 사람이 한 번에 나르는 양은 perShoeBox 가 아니라 방의 carry= (신발 상자 수)로 알려 주세요.",
    productsNeedRoom: "products(두는 상품 가짓수)는 방과 함께 씁니다: room 도 주세요.",
    thenNeedsRoom: "then(방에서 바뀌는 것만)은 방과 함께 씁니다: 지금의 방을 room 으로도 주세요.",
    whereNeedsRoom: "상품 위치 목록은 방과 함께 씁니다: room 도 주세요(통로 수와 선반 단수는 목록에서 가져올 수 있습니다).",
  },
};

// The answer page's form (src/ask, answerWords.js { page: true }): the same sentences where they name no option to type
// (carry=, products=, --products) and no seed; the page's "Your warehouse" form has a field for what can be said there.
EN.page = {
  carry: (n, given) => given ? EN.carry(n, given)
    : `People carry a tote of ${n} shoe boxes on a trip, a guess. What people carry moves the crew more than the shape of the room (on a busy test day 5 pickers with a tote of 4, 3 with a cart of 24): choose what one person carries under "Your warehouse".`,
  pace: (p) => p.given ? EN.pace(p)
    : `One person picks about ${Math.round(p.own)} order lines an hour here, a guess: the simulation's own pace (15 s a pick at waist height). If your people pick more lines an hour, the crew comes out smaller; if fewer, larger. Type under "Your warehouse" how many order lines one person picks in an hour.`,
  places: {
    "beside-packing": (given) => `Products stand by the sales of the file's other days, the best sellers in the aisles beside packing${given ? ", as you said" : " (assumed; say otherwise under \"Your warehouse\" if yours stand elsewhere)"}.`,
    scattered: (given) => `Products stand in no order (one map)${given ? ", as you said" : ""}.`,
    oneDay: () => "The file has one day, so its best sellers cannot be told from other days: products stand in no order (one map). A file of several days can place the best sellers.",
  },
  products: (file, kept) => kept ? EN.products(file, kept) : `The room holds the file's ${nOf(file, "product", "products")} and no others.`,
  // the count's numbers when it gave them (roomCount.js "the room holds P products and the file has N")
  tooSmall: (file, places) => `${file ? `Your file has ${nOf(file, "product", "products")} and this room has ${num(places)} places for them. ` : "This room does not hold every product of your file. "}Under "Your warehouse" the form has a button for the smallest change that makes room.`,
};
KO.page = {
  carry: (n, given) => given ? KO.carry(n, given)
    : `한 번에 신발 상자 ${n}개짜리 토트를 나른다고 짐작했습니다. 무엇을 나르는지가 방 모양보다 인원을 더 크게 바꿉니다(바쁜 시험 날에 토트 4개로 피커 5명, 카트 24개로 3명): "우리 창고"에서 한 사람이 한 번에 나르는 것을 골라 주세요.`,
  pace: (p) => p.given ? KO.pace(p)
    : `이 방에서 한 사람이 한 시간에 주문 약 ${Math.round(p.own)}줄을 집는다고 짐작했습니다: 시뮬레이션의 기본 속도(허리 높이에서 한 번 집는 데 15초)입니다. 실제로 더 많이 집으면 인원이 줄고, 적게 집으면 늘어납니다: "우리 창고"에 한 사람이 한 시간에 집는 주문 줄 수를 적어 주세요.`,
  places: {
    "beside-packing": (given) => `상품은 파일의 다른 날 판매량 순으로, 잘 팔리는 것이 포장 옆 통로에 있습니다${given ? "(말씀하신 대로)" : "(가정; 다르면 \"우리 창고\"에서 알려 주세요)"}.`,
    scattered: (given) => `상품은 순서 없이 놓여 있습니다(지도 하나)${given ? "(말씀하신 대로)" : ""}.`,
    oneDay: () => "파일이 하루뿐이라 다른 날로 잘 팔리는 상품을 알 수 없어, 상품을 순서 없이 놓았습니다(지도 하나). 여러 날의 파일이면 잘 팔리는 상품을 앞에 둘 수 있습니다.",
  },
  products: (file, kept) => kept ? KO.products(file, kept) : `방에는 파일의 상품 ${num(file)}가지만 있습니다.`,
  tooSmall: (file, places) => `${file ? `파일의 상품은 ${num(file)}가지인데 이 방의 자리는 ${num(places)}개입니다. ` : "이 방에는 파일의 상품이 다 들어가지 않습니다. "}"우리 창고" 양식에 자리를 만드는 가장 작은 변경의 단추가 있습니다.`,
};

const LANGS = { en: EN, ko: { ...EN, ...KO, places: { ...EN.places, ...KO.places }, error: { ...EN.error, ...KO.error }, page: { ...EN.page, ...KO.page, places: { ...EN.page.places, ...KO.page.places } } } };
const words = (lang = "en", { page = false } = {}) => { const w = LANGS[lang] || EN; return page ? { ...w, ...w.page, places: { ...w.places, ...w.page.places } } : w; };

const notesOf = (r, rw, unit = r.unit) => r.notes.map((n) => rw.note[n.code]?.(rw, n, unit)).filter(Boolean);
/** The room's sentences for the "Assumed:" list, from ctx.room (question.js roomData). */
// unit: the lengths said in that unit instead of the room's own (the page's form, where the visitor chose feet; the data stays in metres).
function roomSentences(r, lang = "en", { page = false, unit = null } = {}) {
  const w = words(lang, { page }), rw = roomWords.words(lang, { page }), cap = r.orderCap ?? ORDERS_A_TRIP;
  const rule = () => (r.places.oneDay ? w.places.oneDay(r.places.seed) : r.places.rule === "scattered" ? w.places.scattered(r.places.given, r.places.seed) : w.places[r.places.rule](r.places.given));
  // With a list: what it says; and when a changed room places the products by a rule of its own, that rule too.
  const said = r.where ? whereSaid(r.where, rw, r.form.perShelf) + (r.places.rule !== "given" ? " " + rule() : "") : rule();
  const pl = said + (r.places.tableFrom ? w.tableFrom(r.places.tableFrom) : "") + (r.places.listGone ? w.listGone(r.places.listGone) : "");
  const u = unit || r.unit;
  return [rw.room(rw, r.form, u), ...notesOf(r, rw, u), w.yours, w.carry(r.carry, r.carryGiven), ...(r.pace ? [w.pace(r.pace)] : []),
    w.trips(r.linesPerWave, r.waveWindowMin, r.carry, cap) + (r.byOrders > 0 ? " " + rw.cartOrders(rw, cap) : ""), pl, w.products(r.products, r.kept), ...(busy(r) ? [rw.mostTrips(rw, r.mostTrips.aisle, r.mostTrips.share)] : []), ...(r.slow ? [w.slow(r.slow)] : [])];
}
// The shop's own list (question.js whereData), in the rooms tool's words: where it puts the products, what was moved, what has
// no place, how the codes and bays were read. One entry of the list of assumptions.
function whereSaid(x, rw, perShelf) {
  return [rw.listPlaced(rw, x), ...(x.moved ? [rw.listMoved(rw, x.moved, perShelf)] : []), ...(x.several ? [rw.listSeveral(rw, x.several)] : []),
    ...(x.notFollowing ? [rw.listNotFollowing(rw, x)] : []), ...(x.how === "labels" && x.example ? [rw.listLabels(rw, x.example)] : []),
    x.wayGiven ? rw.listWay(rw, x.way) : rw.listWaysWalk(rw, x)].join(" ");
}
// More than half of the trips go into one aisle (roomCount occupancy.mostTrips): said, since people pass freely here.
const busy = (r) => !!r.mostTrips && r.mostTrips.share > 0.5;

/**
 * The answer's assumptions with the room's sentences in the place of `replace` (crewWords' "the warehouse is not yours", for
 * people), or right after `after` (the stock sentence, for why, which says no layout with a room). One place for the tool and
 * for the page's answer worded again (answerWords.js). open: the page's open flags beside them (the room's: what it guessed).
 */
function withRoom(assumptions, room, lang = "en", { replace = null, after = null, open = null, page = false, unit = null } = {}) {
  const said = roomSentences(room, lang, { page, unit }), r = replace === null ? -1 : assumptions.indexOf(replace), a = after === null ? -1 : assumptions.indexOf(after);
  if (r < 0 && a < 0) throw Error("withRoom: neither the sentence to replace nor the one to follow is among the assumptions");
  const i = r >= 0 ? r : a + 1, drop = r >= 0 ? 1 : 0;
  const out = { assumptions: [...assumptions.slice(0, i), ...said, ...assumptions.slice(i + drop)] };
  if (open) out.open = [...open.slice(0, i), ...roomOpen(room, lang, { page }), ...open.slice(i + drop)];
  return out;
}
// Open on the page: the sentences of what was guessed (people passing freely, what people carry, how fast they pick, where products stand).
function roomOpen(r, lang = "en", { page = false } = {}) {
  return [false, ...notesOf(r, roomWords.words(lang, { page })).map(() => false), true, !r.carryGiven, ...(r.pace ? [!r.pace.given] : []), false, !r.places.given || r.places.oneDay, false, ...(busy(r) ? [false] : []), ...(r.slow ? [true] : [])];
}

/** A refusal of this block's own (null: not one of them; roomWords.js words the room's). */
const errorWords = (e, lang = "en") => {
  if (e.code === "buildingFit") { const rw = roomWords.words(lang), v = e.values; return rw.refusedBuilding(rw, "now", v.fit, v.fit.change, v.unit); } // the rooms tool's own sentence
  return words(lang).error[e.code] ?? null;
};

// How one of the visitor's codes was read and where it stands in the room (ctx.room.where.read, question.js): the first thing
// under the answer (people's and why's listRead), because a list read wrongly gives a confident wrong room. null: no list.
const listRead = (r, lang = "en", { page = false } = {}) => { const x = r?.where?.read, rw = roomWords.words(lang, { page }); return x ? rw.listRead(rw, x) : null; };

module.exports = { roomSentences, withRoom, roomOpen, words, errorWords, listRead, CART };
