import Page from "./core/Page";
import { t } from "./core/words";
import { applyDocument, switchButton } from "./core/words/dom";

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

function boot() {
  applyDocument();
  document.querySelector(".studio_home .wm_header").append(switchButton());
  stampBuild();
  new Page({ listScene: "SceneDepotSelection", simScene: "SceneSimulation", container: "SimulationContainer", depotInfo: "DepotInfo" }).start();
}
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
else boot();
