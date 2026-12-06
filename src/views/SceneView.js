import {
  Engine,
  Scene,
  ArcRotateCamera,
  Vector3,
  HemisphericLight,
  DirectionalLight,
  MeshBuilder,
  StandardMaterial,
  Color3,
  Texture,
  CubeTexture,
  DynamicTexture,
  PhotoDome,
  SceneLoader,
  PhysicsAggregate,
  PhysicsShapeType
} from '@babylonjs/core';
import '@babylonjs/loaders/glTF'; 

export class SceneView {
  constructor(canvasId, havokPlugin) {
    this.canvas = document.getElementById(canvasId);
    this.engine = new Engine(this.canvas, true);
    this.scene = new Scene(this.engine);

    this.scene.enablePhysics(new Vector3(0, -9.81, 0), havokPlugin);

    this._setupCameraAndLights();
    this._setupSkybox();
    this._setupSpaceAndNebula();
    this._buildEnvironment();
    this._loadEnvironmentModels();

    window.addEventListener('resize', () => this.engine.resize());
  }

  _setupCameraAndLights() {
    this.camera = new ArcRotateCamera(
      'camera',
      -Math.PI / 2,
      Math.PI / 3,
      15,
      new Vector3(0, 3, 0),
      this.scene
    );
    this.camera.attachControl(this.canvas, true);
    // Evita que la cámara traspase el suelo hacia abajo
    this.camera.upperBetaLimit = Math.PI / 2 - 0.05;

    // Luz ambiental 
    const hemiLight = new HemisphericLight('hemiLight', new Vector3(0, 1, 0), this.scene);
    hemiLight.intensity = 0.6;

    // Luz solar direccional
    const dirLight = new DirectionalLight('sunLight', new Vector3(-1, -2, -1), this.scene);
    dirLight.position = new Vector3(20, 40, 20);
    dirLight.intensity = 0.8;
  }

  _setupSkybox() {
  
    const skybox = MeshBuilder.CreateBox('skyBox', { size: 1000.0 }, this.scene);
    const skyboxMaterial = new StandardMaterial('skyBoxMat', this.scene);
    skyboxMaterial.backFaceCulling = false;
    skyboxMaterial.reflectionTexture = new CubeTexture(
      'https://playground.babylonjs.com/textures/skybox',
      this.scene
    );
    skyboxMaterial.reflectionTexture.coordinatesMode = Texture.SKYBOX_MODE;
    skyboxMaterial.diffuseColor = new Color3(0, 0, 0);
    skyboxMaterial.specularColor = new Color3(0, 0, 0);
    skybox.material = skyboxMaterial;

    /* Opcion si llegasemos a utilizar una imagen panorámica 360° (equirectangular) 
    new PhotoDome('cielo360', '/textures/cielo360.jpg', { resolution: 32, size: 1000 }, this.scene);
    */
  }

  _setupSpaceAndNebula() {
    // Fondo espacial improvisado: una caja enorme con estrellas simples que
    // envuelve al skybox principal y sigue a la camara para no salirse nunca.
    const starTexture = new DynamicTexture('textura_estrellas', { width: 512, height: 512 }, this.scene, false);
    const ctx = starTexture.getContext();
    ctx.fillStyle = '#03030a';
    ctx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 350; i++) {
      const x = Math.random() * 512;
      const y = Math.random() * 512;
      const r = Math.random() * 1.5 + 0.3;
      ctx.fillStyle = `rgba(255,255,255,${0.35 + Math.random() * 0.65})`;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    starTexture.update(false);

    const spaceMat = new StandardMaterial('matEspacio', this.scene);
    spaceMat.backFaceCulling = false;
    spaceMat.disableLighting = true;
    spaceMat.diffuseColor = new Color3(0, 0, 0);
    spaceMat.specularColor = new Color3(0, 0, 0);
    // OJO: el shader SUMA emissiveColor + emissiveTexture. Si emissiveColor es
    // blanco, todo se ve blanco. Debe ser negro para que solo se vea la textura.
    spaceMat.emissiveColor = new Color3(0, 0, 0);
    spaceMat.emissiveTexture = starTexture;

    const spaceBox = MeshBuilder.CreateBox('espacio_exterior', { size: 6000 }, this.scene);
    spaceBox.material = spaceMat;
    spaceBox.isPickable = false;
    spaceBox.infiniteDistance = true;

    // Neblina improvisada: se activa solo al cruzar el borde de la atmosfera (y ~ 500)
    this.scene.fogMode = Scene.FOGMODE_EXP2;
    this.scene.fogColor = new Color3(0.45, 0.6, 0.85);
    this.scene.fogDensity = 0;

    this.scene.onBeforeRenderObservable.add(() => {
      const camY = this.camera.position.y;
      const cercania = Math.max(0, 1 - Math.abs(camY - 520) / 160);
      this.scene.fogDensity = 0.00025 * cercania;
    });
  }

  _buildEnvironment() {
    // Suelo base amplio (200x200) bajo el nivel del terreno 3D para fusionarse con el horizonte
    const ground = MeshBuilder.CreateGround('suelo_plataforma', { width: 200, height: 200 }, this.scene);
    ground.position.y = -1.35;
    const groundMat = new StandardMaterial('matSuelo', this.scene);
    groundMat.diffuseColor = new Color3(0.28, 0.26, 0.24); // Tono tierra/concreto
    groundMat.specularColor = new Color3(0.05, 0.05, 0.05); // Evita brillos plásticos en el suelo
    ground.material = groundMat;

    new PhysicsAggregate(ground, PhysicsShapeType.BOX, { mass: 0, restitution: 0.2 }, this.scene);

    // Soporte físico invisible en Y=0. Es la única colisión de la base de despegue:
    // la plataforma .glb queda solo visual (ver _loadEnvironmentModels) y este cajón
    // sostiene cualquier diseño, incluso ocupando las 3 columnas de la matriz.
    const launchBase = MeshBuilder.CreateBox('soporte_despegue', { width: 3.2, depth: 3.2, height: 0.1 }, this.scene);
    launchBase.position.y = -0.05;
    launchBase.isVisible = false;
    new PhysicsAggregate(launchBase, PhysicsShapeType.BOX, { mass: 0, restitution: 0.1, friction: 0.6 }, this.scene);
  }

  /**
   * Método reutilizable para importar modelos .glb desde public/models/
   * @param {string} fileName - Nombre del archivo (ej. 'Plataforma de despegue.glb')
   * @param {Vector3} position - Coordenadas (x, y, z) en la escena
   * @param {number|Vector3} scale - Escala uniforme o vectorial (x, y, z) del modelo
   * @param {boolean} withCollision - Si true, el cohete chocará contra este objeto
   * @param {Color3|null} color - Color opcional para el material del modelo
   */
  async loadModel(fileName, position = Vector3.Zero(), scale = 1, withCollision = true, color = null) {
    try {
      const result = await SceneLoader.ImportMeshAsync('', import.meta.env.BASE_URL + 'models/', fileName, this.scene);
      const rootMesh = result.meshes[0]; // Nodo contenedor principal del .glb

      rootMesh.position = position;
      rootMesh.scaling = scale instanceof Vector3 ? scale : new Vector3(scale, scale, scale);

      result.meshes.forEach((mesh) => {
        if (mesh.getTotalVertices() > 0) {
          // Desactiva colores de vértice en negro exportados por Tinkercad para permitir iluminación real
          mesh.useVertexColors = false;

          if (color && mesh.material) {
            if ('albedoColor' in mesh.material) {
              mesh.material.albedoColor = color;
              mesh.material.metallic = 0;
              mesh.material.roughness = 1;
            } else if ('diffuseColor' in mesh.material) {
              mesh.material.diffuseColor = color;
            }
          }

          if (withCollision) {
            // Asigna colisión física exacta a cada sub-malla sólida del modelo
            new PhysicsAggregate(mesh, PhysicsShapeType.MESH, { mass: 0, friction: 0.6 }, this.scene);
          }
        }
      });

      return rootMesh;
    } catch (error) {
      console.warn(`Aviso: No se encontró '/models/${fileName}'. Colócalo en public/models/ para visualizarlo.`, error);
    }
  }

  async _loadEnvironmentModels() {
    await this.loadModel(
      'Terreno.glb',
      new Vector3(0, -1.35, 0),
      1,
      true,
      new Color3(0.18, 0.42, 0.12)
    );

    await this.loadModel(
      'Plataforma de despegue.glb',
      new Vector3(-0.672, -0.025, -1.436),
      new Vector3(0.028, 0.025, 0.025),
      false, // Solo visual: su colisión chocaba con los diseños que ocupan toda la matriz
      new Color3(0.65, 0.68, 0.72)
    );
  }

  setCameraTarget(targetMesh) {
    this.camera.setTarget(targetMesh);
  }

  resetCamera(targetMesh) {
    // Fijamos el objetivo sin dejar que Babylon recalcule la orbita desde la
    // posicion actual (la altura donde volo el cohete), y luego aplicamos los
    // angulos/radio iniciales para que la camara vuelva a su sitio.
    this.camera.setTarget(targetMesh, false, false, true);
    this.camera.alpha = -Math.PI / 2;
    this.camera.beta = Math.PI / 3;
    this.camera.radius = 15;
  }

  enableInspector() {
    import('@babylonjs/inspector')
      .then(() => this.scene.debugLayer.show())
      .catch((err) => console.warn('No se pudo cargar el inspector visual:', err));
  }

  startRenderLoop() {
    this.engine.runRenderLoop(() => {
      this.scene.render();
    });
  }
}