"use strict";
// words-en.js: the English table, and the Korean sentences the engine stores (stored.*), which shown() turns into English.
(self.__wmsWords = self.__wmsWords || {}).en = require("./en");
self.__wmsWords.ko = require("!!../../../scripts/lib/storedOnlyLoader.js!./ko.js");
