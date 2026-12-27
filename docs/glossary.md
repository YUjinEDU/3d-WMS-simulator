# Glossary: the words of the page

The page speaks English first and Korean second (`src/core/words/en.js`, `ko.js`; how it works: [design/languages.md](design/languages.md)).
This is the list of terms the English page uses, the word chosen and why, with the Korean word beside it. The Answer page of `src/ask/`
uses the same words (picker, packer, crew, try, pair, order, deadline). The same list is at the top of `en.js`.

```text
picker        피커    a person who walks the aisles and takes products for orders. Not "order picker" or "operator".
packer        포장 작업자   a person at a packing bench. Not "packager".
crew          작업조  the pickers and packers of one run, as one number.
try           시드    one run of a setting with its own random draws; the research word is "seed", used only for the Run seed and Stock seed inputs. (Korean here stays 시드; the answer page says 시도.)
pair          켤레    the unit of footwear; "unit" only where a unit is not a pair.
order         주문    what a customer sent; one or more lines.
pick line     피킹 라인  one product and size on an order: the thing a picker picks. "Line" alone where the context is clear.
short pick    부족    a line whose shelf holds less than the order asks. "Short", never "stockout".
wave          웨이브  a batch of orders released to the floor together, as in the dataset.
tote          박스/토트  the tub on a picker's trolley that holds the picked pairs of one order.
trolley       카트    what a picker pushes; one picker and one trolley move as one.
pick location 피킹 위치  where products are picked from, at the front of a rack. Reserve location: where cases wait to refill it.
replenishment 보충    moving cases from reserve to a pick location. The verb is "replenish".
reach truck   지게차  a forklift that lifts cases to rack levels. "Dock truck" is the one at the docks.
putaway       적치    storing received goods in reserve locations.
receiving     입고    goods arriving at the dock.
dispatch      출고    goods leaving; "shipping" in sentences, "dispatch" for the assignment of work to a picker.
assign        배정    giving a picker a pick list.
pick list     피킹 리스트  the lines given to one picker for one trip.
pick trip     피킹 이동  one walk through the aisles with a trolley.
aisle         통로    between two racks, 1.47 m wide, one trolley at a time. Corridor: the wide walkway across the aisles.
rack, level   랙, 단   a shelving unit and one of its heights.
storage method 배치 방식  where products are put: random, class-based, dedicated, hybrid (slotting).
packing bench 포장대  where a packer closes and labels an order. Take-away line: the belt that takes cartons away.
dock, yard    도크, 야드  the gates trucks back to, and the area they drive on.
scan          스캔    the picker confirms a pick with the handheld (PDA).
disruption    장애    something that stops work for a while: a closed aisle, a broken truck. Not "failure" or "incident".
finding       이상    a pattern the run log shows and a person should look at. It names no cause.
waiting       대기    a worker who stands still for a reason: "waiting for the aisle".
stock mismatch 재고 불일치  the shelf holds a different number than the system says.
replay        재현    running the same recorded run again. Recording: the file of a run.
shift, run    실행    one simulated day on screen; "run" in sentences, "simulation" for the program.
```

Rules for a new sentence: short, in the words above, the way a shift lead would say it; no word-for-word translation of the Korean; no research
word (arm, exposure, drift) where a person at a warehouse reads it; numbers and plurals through `t(key, {count})`, never by string joining.

## Stored sentences

Some sentences are made inside `src/core/sim`, `src/core/session/recording.js` and `scenario.js`, and are Korean. Those files are what the model
hash covers (`scripts/model_version.js`): a change in their text changes the hash and saved recordings no longer open. So the engine is
left as it is, and the screen turns the stored sentence into the page language with `shown(text)` (a reverse lookup over the `stored.*` keys of `ko.js`;
a text that is not in the table is shown unchanged). `stored(key)` gives the Korean text whatever the language is: the run log keeps the names of the
workers in Korean (`kind.*`), as it always did, and `shownName()` gives them back in the page language.

| key | the stored Korean text | in English on screen |
|---|---|---|
| `stored.rec.range.start` | 장애 시작 tick | Disruption start |
| `stored.rec.err.disruptionId` | 장애 번호 오류 | Wrong disruption number |
| `stored.rec.err.command` | 지원하지 않는 조작 {type} | Unsupported command {type} |
| `stored.rec.err.packFlow` | 포장 방식은 실행 중에 바꿀 수 없습니다. | The packing flow cannot be changed during a run. |
| `stored.rec.err.moveRule` | 이동 방식은 실행 중에 바꿀 수 없습니다. | The movement rule cannot be changed during a run. |
| `stored.rec.err.scanRule` | 스캔 방식은 실행 중에 바꿀 수 없습니다. | The scanning rule cannot be changed during a run. |
| `stored.rec.err.stockRule` | 재고 방식은 실행 중에 바꿀 수 없습니다. | The stock rule cannot be changed during a run. |
| `stored.rec.err.liftRule` | 지게차 보충 방식은 실행 중에 바꿀 수 없습니다. | The reach truck replenishment rule cannot be changed during a run. |
| `stored.rec.err.job` | 알 수 없는 작업 | Unknown job |
| `stored.rec.err.format` | 지원하지 않는 실행 파일 형식입니다. | Unsupported run file format. |
| `stored.rec.err.version` | 코드 또는 데이터 버전이 달라 재현할 수 없습니다. | This run file is from an older version of the simulator (its code or data differ), so it cannot be played here. |
| `stored.rec.err.commands` | 조작 이력 오류 | Error in the command history |
| `stored.rec.err.result` | 결과 시점이 없습니다. | The result has no end time. |
| `stored.rec.err.initial` | 초기 상태에서만 재현할 수 있습니다. | It can only be reproduced from the initial state. |
| `stored.scn.err.range` | {key} 허용 범위 {min} ~ {max}{int} | {key} must be between {min} and {max}{int} |
| `stored.scn.err.integer` |  (정수) |  (whole number) |
| `stored.scn.err.choice` | {key} 선택 오류 | {key} is not one of the allowed choices |
| `stored.scn.err.bool` | true 또는 false를 입력하세요. | Enter true or false. |
| `stored.scn.err.format` | 설정 형식 오류 | The settings are not in the right format |
| `stored.scn.err.setting` | 지원하지 않는 설정 {k} | Unsupported setting {k} |
| `stored.scn.err.initial` | 초기 설정이 없습니다. | There are no initial settings. |
| `stored.scn.err.item` | 알 수 없는 항목 {key} | Unknown item {key} |
| `stored.sim.range` | {name} 허용 범위 {min} ~ {max} (정수) | {name} must be a whole number between {min} and {max} |
| `stored.sim.format` | 장애 형식 오류 | The disruption is not in the right format |
| `stored.sim.kind` | 지원하지 않는 장애 종류 {kind} | Unsupported disruption kind {kind} |
| `stored.sim.field.start` | 시작 tick | Start time |
| `stored.sim.field.end` | 해제 tick | End time |
| `stored.sim.field.amount` | 수량 | Quantity |
| `stored.sim.target` | 장애 대상을 선택하세요. | Choose what the disruption hits. |
| `stored.sim.item` | 알 수 없는 장애 항목 {item} | Unknown disruption item {item} |
| `stored.sim.past` | 이미 지난 시점에는 장애를 넣을 수 없습니다. | A disruption cannot be put in the past. |
| `stored.sim.unknown` | 현재 운영 중인 대상이 아닙니다 · {target} | Not something in use now · {target} |
| `stored.sim.overlap` | 같은 대상에 겹치는 장애가 있습니다. | Another disruption already overlaps on the same target. |
| `stored.sim.release` | 해제할 수 있는 장애가 아닙니다 · {id} | This disruption cannot be released · {id} |
| `stored.sim.lift` | {truck} · {loc} · {sku} · {pairs}켤레 | {truck} · {loc} · {sku} · {pairs} pairs |
| `stored.rec.err.unitsPerBox` | 트롤리 칸당 개수는 실행 중에 바꿀 수 없습니다. | The number of pairs per trolley tote cannot be changed during a run. |
| `stored.rec.err.lineRule` | 피킹 단위 방식은 실행 중에 바꿀 수 없습니다. | The pick unit rule cannot be changed during a run. |
| `stored.rec.err.breakRule` | 휴식 방식은 실행 중에 바꿀 수 없습니다. | The break rule cannot be changed during a run. |

Names in the run log (`kind.*`): `피커` → Picker, `지게차` → Reach truck, `포장 작업자` → Packer, `출고 장비` → Outbound shuttle, `상하차 작업자` → Dock worker, `도크 지게차` → Dock truck.
