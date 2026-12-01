export class SimuladorController {
  constructor(sceneView, rocketModel, uiView) {
    this.sceneView = sceneView;
    this.rocketModel = rocketModel;
    this.uiView = uiView;

    this._bindEvents();
    this._startSimulationLoop();
  }

  _bindEvents() {
    // Renderizar cuadrícula 5x3 en el menú y vincular clics de ensamblaje
    this.uiView.renderAssemblyGrid(
      this.rocketModel.getGridState(),
      (row, col, partType) => {
        if (this.rocketModel.isThrusting) return;
        this.rocketModel.setPartAt(row, col, partType);
        this.sceneView.setCameraTarget(this.rocketModel.body);
        this.uiView.renderAssemblyGrid(this.rocketModel.getGridState());
      }
    );

    this.uiView.bindLaunchEvents((isThrusting) => {
      this.rocketModel.setThrusting(isThrusting);
    });

    this.uiView.bindResetEvent(() => {
      this.rocketModel.reset();
      this.sceneView.resetCamera(this.rocketModel.body);
      this.uiView.renderAssemblyGrid(this.rocketModel.getGridState());
      this.uiView.updateTelemetry(this.rocketModel.getTelemetry());
    });
  }

  _startSimulationLoop() {
    this.sceneView.scene.onBeforeRenderObservable.add(() => {
      this.rocketModel.updatePhysics();

      const telemetry = this.rocketModel.getTelemetry();
      this.uiView.updateTelemetry(telemetry);
    });
  }
}
