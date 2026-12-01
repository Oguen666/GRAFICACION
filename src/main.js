import { HavokPlugin } from '@babylonjs/core';
import HavokPhysics from '@babylonjs/havok';
import { SceneView } from './views/SceneView.js';
import { UIView } from './views/UIView.js';
import { RocketModel } from './models/RocketModel.js';
import { SimuladorController } from './controllers/SimuladorController.js';

async function main() {
  const havokInstance = await HavokPhysics();
  const havokPlugin = new HavokPlugin(true, havokInstance);

  // Instanciar capas MVC
  const sceneView = new SceneView('renderCanvas', havokPlugin);
  const rocketModel = new RocketModel(sceneView.scene);
  const uiView = new UIView();

  new SimuladorController(sceneView, rocketModel, uiView);

  // Configuración final y arranque
  sceneView.setCameraTarget(rocketModel.body);
  sceneView.enableInspector();
  sceneView.startRenderLoop();
}

main();