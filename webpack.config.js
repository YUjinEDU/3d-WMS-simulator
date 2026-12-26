const path = require('path');
const { execFileSync } = require("child_process");
const webpack = require("webpack");
const { STRATEGIES, FILES, splitFootwear } = require("./src/core/footwearLayout");
const CopyPlugin = require("copy-webpack-plugin");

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

module.exports = {
  mode: "production",
  entry: {app:"./src/app.js", comparison:"./src/core/session/comparison.worker.js"},
  output: {
    filename: '[name].js',
    path: path.resolve(__dirname, 'dist'),
  },
  plugins: [
    new webpack.DefinePlugin({ __BUILD_INFO__: JSON.stringify(buildInfo()) }),
    new CopyPlugin({
      patterns: [
        { from: "./node_modules/pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css", to: "type/pretendard.css" },
        { from: "./node_modules/pretendard/dist/web/variable/woff2-dynamic-subset", to: "type/woff2-dynamic-subset" },
        { from: "./node_modules/pretendard/dist/LICENSE.txt", to: "type/LICENSE.txt" },
        { from: "./src/static/studio.css", to: "studio.css" },
        { from: "./src/static/warehouse.jpg", to: "warehouse.jpg" },
        { from: "./data/footwear.json", to: "footwear.json" },
        // what the page fetches: the part every depot shares and one file per strategy (the strategies are 1.7 of the 1.9 MB)
        { from: "./data/footwear.json", to: FILES.base, transform: (content) => JSON.stringify(splitFootwear(JSON.parse(content)).base) },
        ...STRATEGIES.map((name) => ({ from: "./data/footwear.json", to: FILES.strategy(name),
          transform: (content) => JSON.stringify(splitFootwear(JSON.parse(content)).strategies[name]) })),
        { from: "./data/cad_layout.json", to: "cad_layout.json" },
        { from: "./data/waves.json", to: "waves.json", noErrorOnMissing: true },
        {
          from: "./src/static/index.html", to: "index.html"
        },
        {
          from: "./src/static/styles.css", to: "styles.css"
        },
      ]
    })
  ],
  watch: false,
  devtool: false
};
