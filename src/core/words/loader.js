"use strict";
// words.js, the first script of the page: writes the tag of the language file of this visit (words-en.js or words-ko.js, in the folder of this
// file) so that it is read and run before the next script, with no flash of the other language. The choice is lang.js's, the one the words use.
document.write('<script src="' + new URL("words-" + require("./lang").detect() + ".js", document.currentScript.src).href + '"><\/script>');
