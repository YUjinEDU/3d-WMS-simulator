const { join, relative, resolve } = require("path");
const { execFileSync } = require("child_process");
const webpack = require("webpack");
const CopyPlugin = require("copy-webpack-plugin");
const { STRATEGIES, FILES, splitFootwear, firstDay } = require("./src/core/footwearLayout");

// Stamped into the bundle and shown in the page footer (src/app.js), so a screenshot says which build it is.
function buildInfo() {
  const git = (...args) => {
    try { return execFileSync("git", args, { cwd: __dirname, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(); }
    catch (e) { return ""; }
  };
  return {
    commit: git("rev-parse", "--short", "HEAD") || "unknown",
    ...require("./scripts/model_version"),
    branch: git("rev-parse", "--abbrev-ref", "HEAD") || "",
    dirty: git("status", "--porcelain", "--", "src", "data", "webpack.config.js") !== "",
    builtAt: new Date().toISOString(),
  };
}

// Where the build is written: dist/ (dist-package/ for the npm package); WMS_OUT_DIR is for scripts/test_static_site.js, which builds the page as pages.yml does into a folder of its own
const outDir = (env) => (process.env.WMS_OUT_DIR ? resolve(process.env.WMS_OUT_DIR) : join(__dirname, env.package ? "dist-package" : "dist"));

// What a link to the page shows, and the page for a missing address (scripts/lib/pagesMeta.js): relative, or absolute when PAGES_BASE_URL says where the site will be
const pagesMeta = require("./scripts/lib/pagesMeta");
const publicSite = pagesMeta.siteFrom(process.env.PAGES_BASE_URL);
const stampPage = (dir, prepare = (c) => c) => (content) => pagesMeta.stamp(prepare(content.toString("utf8")), dir, publicSite);

// src/ask/index.html is written for ask/: the same page at the root says the same addresses from there ("ask.css" -> "ask/ask.css", "../type/x.css" ->
// "type/x.css"). Only href and src are read; an address that is not relative, or a page with none to change, is an error.
function askFrontDoor(content) {
  const posix = require("path").posix;
  let changed = 0;
  const html = content.toString("utf8").replace(/\b(href|src)=("([^"]*)"|'([^']*)')/g, (m, attr, quoted, a, b) => {
    const ref = a ?? b;
    if (/^([a-z]+:|\/|#|data:)/i.test(ref)) throw Error(`src/ask/index.html: ${attr}="${ref}" is not a relative address`);
    changed++;
    return `${attr}="${posix.normalize(posix.join("ask", ref))}"`;
  });
  if (!changed) throw Error("src/ask/index.html: no address to move to the root");
  return html;
}

// Files copied next to the bundles. Names are relative to dist/, so the folder works at the root of a host and under a sub-path.
const copied = [
  // the font and its licence
  ["node_modules/pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css", "type/pretendard.css"],
  ["node_modules/pretendard/dist/web/variable/woff2-dynamic-subset", "type/woff2-dynamic-subset"],
  ["node_modules/pretendard/dist/LICENSE.txt", "type/LICENSE.txt"],
  // licence texts that travel with the files (three.js is inside app.js, which carries no banner)
  ["node_modules/three/LICENSE", "licenses/three.txt"],
  ["LICENSE", "LICENSE.txt"],
  ["NOTICE.md", "NOTICE.md"],
  // the 3D page, in 3d/ (it carries <base href="../">: its scripts, styles and data stay where they are, at the root); ask/ forwards to the root
  ["src/static/index.html", "3d/index.html", { transform: stampPage("3d/") }],
  ["src/static/og.jpg", "og.jpg"],
  ["src/static/favicon.svg", "favicon.svg"],
  ["src/static/apple-touch-icon.png", "apple-touch-icon.png"],
  ["src/static/404.html", "404.html", { transform: (content) => pagesMeta.notFound(content.toString("utf8"), publicSite) }],
  ["src/static/ask-forward.html", "ask/index.html"],
  ["src/static/page.css", "page.css"],
  ["src/static/studio.css", "studio.css"],
  ["src/static/warehouse.jpg", "warehouse.jpg"],
  // the answer page, the front door (docs/design/screen.md, docs/design/static-site.md): its files stay in ask/; its index.html is built
  // into the root's with every address taken from ask/ to the root (askFrontDoor), and ask/index.html is a page that forwards to the root.
  // Its makers, the command line's raw answers and the engine's Korean table stay out
  ["src/ask/index.html", "index.html", { transform: stampPage("", askFrontDoor) }],
  ["src/ask", "ask", { globOptions: { ignore: ["**/index.html", "**/make/**", "**/answers/cli/**", "**/crew.ko.js", "**/engine/**"] } }],
  // the dataset: whole (the comparison worker reads it) and split for the page, see src/core/footwearLayout.js
  ["data/footwear.json", "footwear.json"],
  ["data/cad_layout.json", "cad_layout.json"],
  ["data/waves.json", "waves.json", { noErrorOnMissing: true }],
].map(([from, to, more]) => ({ from, to, ...more }));

const splitFiles = [
  { to: FILES.base, pick: (parts) => parts.base },
  ...STRATEGIES.map((name) => ({ to: FILES.strategy(name), pick: (parts) => parts.strategies[name] })),
].map(({ to, pick }) => ({ from: "data/footwear.json", to, transform: (content) => JSON.stringify(pick(splitFootwear(JSON.parse(content)))) }));
// the welcome plays one day: waves.json cut to its first day (21 kB, not 2.4 MB), see firstDay()
splitFiles.push({ from: "data/waves.json", to: FILES.wavesFirst, noErrorOnMissing: true, transform: (content) => JSON.stringify(firstDay(JSON.parse(content))) });

// `--env package` builds dist-package/, the web part of the npm package (docs/design/package.md): the same page, without the three
// whole data files (the server of the package sends them from data/, which the package holds anyway) and with the fonts the page can
// ask for instead of all 92 (scripts/lib/fontSubset.js). The static-site build (dist/) is not touched by this.
const DATA_COPIES = new Set(["footwear.json", "cad_layout.json", "waves.json"]);
function packagePatterns() {
  const { needed } = require("./scripts/lib/fontSubset");
  const fonts = needed();
  return [
    ...copied.filter((p) => !DATA_COPIES.has(p.to) && !p.to.startsWith("type/woff2-dynamic-subset") && p.to !== "type/pretendard.css"),
    ...fonts.files.map((file) => ({ from: `node_modules/pretendard/dist/web/variable/${file}`, to: `type/${file}` })),
    { from: "node_modules/pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css", to: "type/pretendard.css", transform: () => fonts.css },
  ];
}

const site = (env) => ({
  name: "site",
  mode: "production",
  // words.js writes the tag of the language file of the visit (words-en.js or words-ko.js) before app.js: one table per visit, not both inside app.js and comparison.js
  entry: { app: "./src/app.js", comparison: "./src/core/session/comparison.worker.js", words: "./src/core/words/loader.js", "words-en": "./src/core/words/file.en.js", "words-ko": "./src/core/words/file.ko.js" },
  // clean: dist/ is what is served and packed; a chunk of an older build must not stay in it
  output: { filename: "[name].js", path: outDir(env), clean: true },
  plugins: [
    new webpack.DefinePlugin({ __BUILD_INFO__: JSON.stringify(buildInfo()) }),
    // the page reads its tables from the language file of the visit, not from inside the bundle (src/core/words/tables.browser.js)
    new webpack.NormalModuleReplacementPlugin(/tables(\.js)?$/, (r) => { if (resolve(r.context, r.request).replace(/\\/g, "/").replace(/\.js$/, "") === join(__dirname, "src/core/words/tables").replace(/\\/g, "/")) r.request = join(__dirname, "src/core/words/tables.browser.js"); }),
    new CopyPlugin({ patterns: [...(env.package ? packagePatterns() : copied), ...splitFiles] }),
  ],
  watch: false,
  devtool: false,
});

// The answer page's engine (docs/design/screen.md, "The engine on the page"): the lab's own files for a browser, built into ask/
// after the site (whose clean would remove them otherwise). The seam is this list: what is bound to Node gets a second form
// from src/ask/engine/node/, the process pool lab/lib/trials.js becomes src/ask/engine/trials.js (Web Workers), and the
// engine's versions and the data's hashes are stamped in, so a trial here has the name it has on the command line.
const ASK_DATA = ["footwear.json", "cad_layout.json", "waves.json"];
function askEngine(env) {
  const { createHash } = require("crypto");
  const shim = (name) => join(__dirname, "src/ask/engine/node", name + ".js");
  const dataSha = Object.fromEntries(ASK_DATA.map((n) => [n, createHash("sha256").update(require("fs").readFileSync(join(__dirname, "data", n))).digest("hex")]));
  return {
    name: "ask",
    dependencies: ["site"],
    mode: "production",
    // roomlab: the room form's count (src/ask/room.js loads it), the lab's pure room files and the order reader only
    entry: { engine: "./src/ask/engine/index.js", trial: "./src/ask/engine/trial.worker.js", roomlab: "./src/ask/make/room_lab.js" },
    output: { filename: "[name].js", path: join(outDir(env), "ask"), clean: false, globalObject: "self" },
    plugins: [
      new webpack.NormalModuleReplacementPlugin(/^node:(fs|path|crypto|zlib|vm)$/, (r) => { r.request = shim(r.request.slice(5)); }),
      new webpack.NormalModuleReplacementPlugin(/trials(\.js)?$/, (r) => { if (/^lab[\\/]lib[\\/]trials(\.js)?$/.test(relative(__dirname, resolve(r.context, r.request)))) r.request = join(__dirname, "src/ask/engine/trials.js"); }),
      // The words of the page (src/core/words) are two tables, a language choice and a reverse lookup; the engine says what it says on the command line,
      // in Korean (its records hold those sentences), so it gets the Korean-only file with the same calls (docs/design/languages.md)
      new webpack.NormalModuleReplacementPlugin(/words(\/index(\.js)?)?$/, (r) => { if (resolve(r.context, r.request).replace(/\\/g, "/").replace(/\/index\.js$/, "") === join(__dirname, "src/core/words").replace(/\\/g, "/")) r.request = join(__dirname, "src/core/words/korean.js"); }),
      // sim_clone.js's own check (require.main === module) reads the data files; the page gives them to the engine instead
      new webpack.IgnorePlugin({ resourceRegExp: /^\.\.\/\.\.\/data\/.*\.json$/, contextRegExp: /scripts[\\/]research$/ }),
      new webpack.ProvidePlugin({ process: shim("process") }),
      new webpack.DefinePlugin({ __LAB_VERSIONS__: JSON.stringify(require("./lab/lib/engine").versions()), __DATA_SHA__: JSON.stringify(dataSha) }),
    ],
    node: { global: false, __filename: "mock", __dirname: "mock" },
    // engine.js versions() reloads scripts/model_version by a name it computes; the page never calls it (its versions are stamped)
    ignoreWarnings: [{ module: /lab[\\/]lib[\\/]engine\.js$/, message: /Critical dependency/ }],
    // Class and function names kept: scripts/research/sim_clone.js digests a state by its constructors' names, and a trial's
    // record holds that digest (scripts/test_ask_engine.js compares it with the command line's)
    optimization: { minimizeOptions: { javascript: { keep_classnames: true, keep_fnames: true, compress: { passes: 2, keep_classnames: true, keep_fnames: true }, mangle: { keep_classnames: true, keep_fnames: true } } } },
    performance: { hints: false },
    watch: false,
    devtool: false,
  };
}

module.exports = (env = {}) => [site(env), askEngine(env)];
