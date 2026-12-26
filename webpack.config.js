const { join } = require("path");
const { execFileSync } = require("child_process");
const webpack = require("webpack");
const CopyPlugin = require("copy-webpack-plugin");
const { STRATEGIES, FILES, splitFootwear } = require("./src/core/footwearLayout");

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
  // the page
  ["src/static/index.html", "index.html"],
  ["src/static/page.css", "page.css"],
  ["src/static/studio.css", "studio.css"],
  ["src/static/warehouse.jpg", "warehouse.jpg"],
  // the answer page (docs/design/screen.md); its makers, the command line's raw answers and the engine's Korean table stay out
  ["src/ask", "ask", { globOptions: { ignore: ["**/make/**", "**/answers/cli/**", "**/crew.ko.js"] } }],
  // the dataset: whole (the comparison worker reads it) and split for the page, see src/core/footwearLayout.js
  ["data/footwear.json", "footwear.json"],
  ["data/cad_layout.json", "cad_layout.json"],
  ["data/waves.json", "waves.json", { noErrorOnMissing: true }],
].map(([from, to, more]) => ({ from, to, ...more }));

const splitFiles = [
  { to: FILES.base, pick: (parts) => parts.base },
  ...STRATEGIES.map((name) => ({ to: FILES.strategy(name), pick: (parts) => parts.strategies[name] })),
].map(({ to, pick }) => ({ from: "data/footwear.json", to, transform: (content) => JSON.stringify(pick(splitFootwear(JSON.parse(content)))) }));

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

module.exports = (env = {}) => ({
  mode: "production",
  entry: { app: "./src/app.js", comparison: "./src/core/session/comparison.worker.js" },
  // clean: dist/ is what is served and packed; a chunk of an older build must not stay in it
  output: { filename: "[name].js", path: join(__dirname, env.package ? "dist-package" : "dist"), clean: true },
  plugins: [
    new webpack.DefinePlugin({ __BUILD_INFO__: JSON.stringify(buildInfo()) }),
    new CopyPlugin({ patterns: [...(env.package ? packagePatterns() : copied), ...splitFiles] }),
  ],
  watch: false,
  devtool: false,
});
