"use strict";
// The Korean first line of each verdict (lab/test/test_rooms.js): Korean text stays in .ko.js files.
module.exports = {
  same: /거의 같습니다/,
  less: /걷는 거리가 .* 줄어/,
  more: /늘어/,
  unclear: /알 수 없습니다/,
  depends: /상품이 어디 있느냐에 달려 있습니다/,
  given: /상품은 지금 있는 그 자리에: /, // the first line with the shop's list (--where)
  notWorth: /옮길 만한 차이가 아닙니다\. .*마침 어디 있느냐에 따라 .*걷습니다\.$/,
};
