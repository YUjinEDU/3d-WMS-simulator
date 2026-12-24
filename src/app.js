import Manager from "./core/Manager";

// Which build is this? (stamped by webpack.config.js; a stale dist/ then shows an old commit or time)
function showBuildInfo() {
  const b = typeof __BUILD_INFO__ !== "undefined" ? __BUILD_INFO__ : null;
  const el = document.createElement("div");
  el.id = "BuildInfo";
  el.textContent = b ? `빌드 ${b.commit}${b.dirty ? "+" : ""}` : "빌드 정보 없음";
  if (b) el.title = `${b.branch || ""} ${b.dirty ? "커밋하지 않은 변경 포함" : ""} · ${b.builtAt.slice(0, 16).replace("T", " ")} UTC`;
  document.body.appendChild(el);
  window.__BUILD__ = b;
}

document.addEventListener("DOMContentLoaded", () => {
  showBuildInfo();
  const app = new Manager({
    depotSelectionId: 'SceneDepotSelection',
    simulationSceneId: 'SceneSimulation',
    panelId: 'Panel',
    simulatorId: 'SimulationContainer',
    depotInfoId: 'DepotInfo',
    // Same-origin API served by mock-server.js, on any host (LAN IP, machine name, ::1).
    // The original Azure backend is offline; ?api=<url> points the app at another backend.
    remoteUrl: new URLSearchParams(location.search).get('api') || 'api'
  })

  app.init();
});
