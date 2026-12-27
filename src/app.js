import Page from "./core/Page";
import { t } from "./core/words";
import { applyDocument, switchButton } from "./core/words/dom";
import { peopleAddress } from "./core/people";

// The build this page came from (stamped by webpack.config.js), shown in a corner so a screenshot names its bundle.
function stampBuild() {
  const build = typeof __BUILD_INFO__ !== "undefined" ? __BUILD_INFO__ : null;
  const stamp = document.createElement("div");
  stamp.id = "BuildInfo";
  stamp.textContent = build ? t("app.build", { commit: build.commit, dirty: build.dirty ? "+" : "" }) : t("app.build.unknown");
  if (build) stamp.title = `${build.branch || ""} ${build.dirty ? t("app.build.dirty") : ""} · ${build.builtAt.slice(0, 16).replace("T", " ")} UTC`;
  document.body.append(stamp);
  window.__BUILD__ = build;
}

// A device with no WebGL cannot show the warehouse: it gets one sentence and the way to the people page, which needs none.
function hasWebGL() {
  try {
    const canvas = document.createElement("canvas"), gl = canvas.getContext("webgl2") || canvas.getContext("webgl");
    if (gl) { const lose = gl.getExtension("WEBGL_lose_context"); if (lose) lose.loseContext(); } // the probe is not kept: the scene makes its own
    return !!gl;
  } catch (e) { return false; }
}
function withoutWebGL() {
  const sentence = document.createElement("p"), link = document.createElement("a");
  sentence.id = "NoWebGL"; sentence.className = "no_webgl"; sentence.setAttribute("role", "status");
  link.href = peopleAddress(); link.textContent = t("nav.orders");
  sentence.append(t("page.nowebgl") + " ", link);
  document.body.replaceChildren(sentence);
}

function boot() {
  applyDocument();
  if (!hasWebGL()) return withoutWebGL();
  document.querySelector(".studio_home .wm_header .home_ask").href = peopleAddress();
  document.querySelector(".studio_home .wm_header").append(switchButton());
  stampBuild();
  new Page({ listScene: "SceneDepotSelection", simScene: "SceneSimulation", container: "SimulationContainer", depotInfo: "DepotInfo" }).start();
}
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
else boot();
