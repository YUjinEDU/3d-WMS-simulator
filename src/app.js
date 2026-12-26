import Page from "./core/Page";

// The build this page came from (stamped by webpack.config.js), shown in a corner so a screenshot names its bundle.
function stampBuild() {
  const build = typeof __BUILD_INFO__ !== "undefined" ? __BUILD_INFO__ : null;
  const stamp = document.createElement("div");
  stamp.id = "BuildInfo";
  stamp.textContent = build ? `빌드 ${build.commit}${build.dirty ? "+" : ""}` : "빌드 정보 없음";
  if (build) stamp.title = `${build.branch || ""} ${build.dirty ? "커밋하지 않은 변경 포함" : ""} · ${build.builtAt.slice(0, 16).replace("T", " ")} UTC`;
  document.body.append(stamp);
  window.__BUILD__ = build;
}

function boot() {
  stampBuild();
  new Page({ listScene: "SceneDepotSelection", simScene: "SceneSimulation", container: "SimulationContainer", depotInfo: "DepotInfo" }).start();
}
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
else boot();
