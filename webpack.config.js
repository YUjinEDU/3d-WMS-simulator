const path = require('path');
const { execFileSync } = require("child_process");
const webpack = require("webpack");
const CopyPlugin = require("copy-webpack-plugin");

// Stamped into the bundle and shown in the page footer (src/app.js), so a screenshot says which build it is.
function buildInfo() {
  const git = (...args) => {
    try { return execFileSync("git", args, { cwd: __dirname, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(); }
    catch (e) { return ""; }
  };
  return {
    commit: git("rev-parse", "--short", "HEAD") || "unknown",
    branch: git("rev-parse", "--abbrev-ref", "HEAD") || "",
    dirty: git("status", "--porcelain", "--", "src", "data", "webpack.config.js") !== "",
    builtAt: new Date().toISOString(),
  };
}

module.exports = {
  mode: "production",
  entry: "./src/app.js",
  output: {
    filename: 'app.js',
    path: path.resolve(__dirname, 'dist'),
  },
  plugins: [
    new webpack.DefinePlugin({ __BUILD_INFO__: JSON.stringify(buildInfo()) }),
    new CopyPlugin({
      patterns: [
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