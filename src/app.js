import Manager from "./core/Manager";

document.addEventListener("DOMContentLoaded", () => {
  const app = new Manager({
    depotSelectionId: 'SceneDepotSelection',
    simulationSceneId: 'SceneSimulation',
    panelId: 'Panel',
    simulatorId: 'SimulationContainer',
    depotInfoId: 'DepotInfo',
    // On localhost use the bundled mock server (mock-server.js); otherwise the original Azure API.
    remoteUrl: ['localhost', '127.0.0.1'].includes(location.hostname)
      ? '/api'
      : 'https://hc-simulaiton.azurewebsites.net/api'
  })

  app.init();
});
