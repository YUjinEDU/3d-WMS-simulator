import Manager from "./core/Manager";

document.addEventListener("DOMContentLoaded", () => {
  const app = new Manager({
    depotSelectionId: 'SceneDepotSelection',
    simulationSceneId: 'SceneSimulation',
    panelId: 'Panel',
    simulatorId: 'SimulationContainer',
    depotInfoId: 'DepotInfo',
    // Same-origin API served by mock-server.js, on any host (LAN IP, machine name, ::1).
    // The original Azure backend is offline; ?api=<url> points the app at another backend.
    remoteUrl: new URLSearchParams(location.search).get('api') || '/api'
  })

  app.init();
});
