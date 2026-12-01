import {
  Vector3,
  Quaternion,
  Color3,
  Color4,
  MeshBuilder,
  StandardMaterial,
  TransformNode,
  PhysicsAggregate,
  PhysicsShapeType,
  LockConstraint,
  ParticleSystem,
  Texture
} from '@babylonjs/core';

export const PART_CATALOG = {
  CYLINDER: {
    id: 'CYLINDER',
    name: 'Cilindro',
    mass: 1.5,
    thrust: 0,
    desc: 'Tanque estructural (1.5 kg)'
  },
  NOSE: {
    id: 'NOSE',
    name: 'Punta',
    mass: 0.8,
    thrust: 0,
    desc: 'Cono aerodinámico (0.8 kg)'
  },
  ENGINE: {
    id: 'ENGINE',
    name: 'Motor',
    mass: 1.2,
    thrust: 140,
    desc: 'Propulsor vertical (1.2 kg | 140 N)'
  },
  FIN: {
    id: 'FIN',
    name: 'Alerón',
    mass: 0.4,
    thrust: 0,
    desc: 'Estabilizador aerodinámico (0.4 kg)'
  }
};

export class RocketModel {
  constructor(scene) {
    this.scene = scene;
    this.rows = 5; // 5 niveles de altura (0 = base, 4 = tope)
    this.cols = 3; // 0 = Izquierda, 1 = Centro, 2 = Derecha
    this.cellHeight = 1.05;
    this.colSpacing = 0.72;
    this.baseY = 0.45;

    this.isThrusting = false;
    this.fatigue = 0; // 0 a 100%
    this.isBroken = false;
    this.prevSpeed = 0;
    this.maxAltitudeReached = 0;

    // Matriz lógica de diseño [row][col] -> tipo de pieza o null
    this.grid = Array.from({ length: this.rows }, () => Array(this.cols).fill(null));

    // Nodos de ensamblaje 3D, piezas instanciadas y constraints de Havok
    this.slotNodes = [];
    this.parts = [];
    this.constraints = [];
    this.body = null; // Referencia a la malla raíz para seguimiento de cámara

    this._initMaterials();
    this._buildAssemblyGridNodes();
    this._initDefaultRocket();
  }

  _initMaterials() {
    this.matCylinder = new StandardMaterial('matCuerpo', this.scene);
    this.matCylinder.diffuseColor = new Color3(0.86, 0.87, 0.9);
    this.matCylinder.specularColor = new Color3(0.3, 0.3, 0.3);

    this.matBand = new StandardMaterial('matFranja', this.scene);
    this.matBand.diffuseColor = new Color3(0.18, 0.2, 0.25);

    this.matNose = new StandardMaterial('matPunta', this.scene);
    this.matNose.diffuseColor = new Color3(0.2, 0.22, 0.27);

    this.matEngine = new StandardMaterial('matMotor', this.scene);
    this.matEngine.diffuseColor = new Color3(0.14, 0.14, 0.16);

    this.matFin = new StandardMaterial('matAleron', this.scene);
    this.matFin.diffuseColor = new Color3(0.85, 0.24, 0.18);
  }

  _getSlotWorldPosition(row, col) {
    const x = (col - 1) * this.colSpacing;
    const y = this.baseY + row * this.cellHeight;
    return new Vector3(x, y, 0);
  }

  _buildAssemblyGridNodes() {
    this.gridRoot = new TransformNode('sistema_ensamblaje_nodos', this.scene);

    for (let r = 0; r < this.rows; r++) {
      this.slotNodes[r] = [];
      for (let c = 0; c < this.cols; c++) {
        const pos = this._getSlotWorldPosition(r, c);
        const node = new TransformNode(`nodo_r${r}_c${c}`, this.scene);
        node.position = pos.clone();
        node.parent = this.gridRoot;
        this.slotNodes[r][c] = node;
      }
    }
  }

  _initDefaultRocket() {
    this.grid = Array.from({ length: this.rows }, () => Array(this.cols).fill(null));
    this.grid[0][1] = 'ENGINE';
    this.grid[1][1] = 'CYLINDER';
    this.grid[1][0] = 'FIN';
    this.grid[1][2] = 'FIN';
    this.grid[2][1] = 'CYLINDER';
    this.grid[3][1] = 'NOSE';
    this.rebuildRocket();
  }

  /**
   * Coloca o elimina una pieza en la celda (row, col) de la cuadrícula
   */
  setPartAt(row, col, partType) {
    if (row < 0 || row >= this.rows || col < 0 || col >= this.cols) return false;

    if (!partType || partType === 'ERASE') {
      this.grid[row][col] = null;
    } else {
      this.grid[row][col] = partType;
    }

    this.rebuildRocket();
    return true;
  }

  getGridState() {
    return this.grid.map((row) => [...row]);
  }

  _clearSpawnedParts() {
    this.stopAllParticles();

    this.constraints.forEach((c) => {
      try {
        c.dispose();
      } catch (_) {}
    });
    this.constraints = [];

    this.parts.forEach((part) => {
      if (part.collisionObserver && part.aggregate?.body) {
        try {
          part.aggregate.body.getCollisionObservable().remove(part.collisionObserver);
        } catch (_) {}
      }
      if (part.particles) part.particles.dispose();
      if (part.aggregate) part.aggregate.dispose();
      if (part.mesh) part.mesh.dispose(false, false);
    });
    this.parts = [];
  }

  _createPartMesh(type, row, col) {
    const pos = this._getSlotWorldPosition(row, col);
    let mesh = null;
    let shapeType = PhysicsShapeType.CYLINDER;

    if (type === 'CYLINDER') {
      mesh = MeshBuilder.CreateCylinder(
        `pieza_cilindro_${row}_${col}`,
        { height: this.cellHeight, diameter: 0.92, tessellation: 20 },
        this.scene
      );
      mesh.material = this.matCylinder;

      const ring = MeshBuilder.CreateCylinder(
        `aro_${row}_${col}`,
        { height: 0.12, diameter: 0.96, tessellation: 20 },
        this.scene
      );
      ring.position.y = -this.cellHeight / 2 + 0.06;
      ring.material = this.matBand;
      ring.parent = mesh;

      if (col !== 1) {
        const strut = MeshBuilder.CreateBox(`union_lat_${row}_${col}`, { width: 0.35, height: 0.18, depth: 0.18 }, this.scene);
        strut.position.x = col === 0 ? 0.38 : -0.38;
        strut.material = this.matBand;
        strut.parent = mesh;
      }
    } else if (type === 'NOSE') {
      mesh = MeshBuilder.CreateCylinder(
        `pieza_punta_${row}_${col}`,
        { height: this.cellHeight, diameterTop: 0, diameterBottom: 0.92, tessellation: 20 },
        this.scene
      );
      mesh.material = this.matNose;
    } else if (type === 'ENGINE') {
      mesh = MeshBuilder.CreateCylinder(
        `pieza_motor_${row}_${col}`,
        { height: 0.85, diameterTop: 0.42, diameterBottom: 0.68, tessellation: 18 },
        this.scene
      );
      mesh.material = this.matEngine;

      const mount = MeshBuilder.CreateCylinder(
        `montura_motor_${row}_${col}`,
        { height: 0.25, diameter: 0.86, tessellation: 18 },
        this.scene
      );
      mount.position.y = 0.42;
      mount.material = this.matBand;
      mount.parent = mesh;

      if (col !== 1) {
        const strut = MeshBuilder.CreateBox(`brazo_motor_${row}_${col}`, { width: 0.45, height: 0.2, depth: 0.2 }, this.scene);
        strut.position.x = col === 0 ? 0.35 : -0.35;
        strut.position.y = 0.2;
        strut.material = this.matBand;
        strut.parent = mesh;
      }
    } else if (type === 'FIN') {
      mesh = MeshBuilder.CreateBox(
        `pieza_aleron_${row}_${col}`,
        { width: 0.52, height: 0.85, depth: 0.1 },
        this.scene
      );
      mesh.material = this.matFin;
      shapeType = PhysicsShapeType.BOX;

      const clamp = MeshBuilder.CreateBox(`soporte_aleron_${row}_${col}`, { width: 0.28, height: 0.6, depth: 0.16 }, this.scene);
      clamp.position.x = col === 0 ? 0.24 : -0.24;
      clamp.material = this.matBand;
      clamp.parent = mesh;
    }

    mesh.position = pos.clone();
    mesh.rotationQuaternion = Quaternion.Identity();
    return { mesh, shapeType };
  }

  _createThrustParticles(emitterMesh, localDirection) {
    const ps = new ParticleSystem('fuego_modular', 320, this.scene);
    ps.particleTexture = new Texture('https://playground.babylonjs.com/textures/flare.png', this.scene);
    ps.emitter = emitterMesh;
    ps.minEmitBox = new Vector3(-0.08, -0.35, -0.08);
    ps.maxEmitBox = new Vector3(0.08, -0.35, 0.08);

    ps.color1 = new Color4(1, 0.55, 0.12, 1.0);
    ps.color2 = new Color4(1, 0.15, 0.0, 1.0);
    ps.colorDead = new Color4(0.22, 0.22, 0.22, 0.0);

    ps.minSize = 0.18;
    ps.maxSize = 0.45;
    ps.minLifeTime = 0.1;
    ps.maxLifeTime = 0.28;
    ps.emitRate = 280;

    ps.direction1 = localDirection.add(new Vector3(-0.12, -0.1, -0.12));
    ps.direction2 = localDirection.add(new Vector3(0.12, 0.1, 0.12));
    ps.minEmitPower = 2.5;
    ps.maxEmitPower = 4.5;

    return ps;
  }

  /**
   * Ensambla físicamente todos los nodos activos usando PhysicsAggregate y LockConstraint de Havok
   */
  rebuildRocket() {
    this._clearSpawnedParts();
    this.isThrusting = false;
    this.fatigue = 0;
    this.isBroken = false;
    this.prevSpeed = 0;
    this.maxAltitudeReached = 0;

    const partMatrix = Array.from({ length: this.rows }, () => Array(this.cols).fill(null));
    const finCount = this._countPartsOfType('FIN');

    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        const type = this.grid[r][c];
        if (!type) continue;

        const spec = PART_CATALOG[type];
        const { mesh, shapeType } = this._createPartMesh(type, r, c);

        const aggregate = new PhysicsAggregate(
          mesh,
          shapeType,
          { mass: spec.mass, restitution: 0.05, friction: 0.5 },
          this.scene
        );

        // Evita que las piezas del cohete choquen entre sí mientras están ensambladas (grupo 2 solo choca con entorno grupo 1)
        if (aggregate.shape) {
          aggregate.shape.filterMembershipMask = 2;
          aggregate.shape.filterCollideMask = 1;
        }

        // Damping lineal bajo para que despegue con la misma facilidad que el modelo original
        aggregate.body.setLinearDamping(0.01);
        aggregate.body.setAngularDamping(0.3 + finCount * 0.35);

        // Activar detección de impactos contra la plataforma o el terreno
        aggregate.body.setCollisionCallbackEnabled(true);
        const collisionObserver = aggregate.body.getCollisionObservable().add((collisionEvent) => {
          this._onPartCollision(partObj, collisionEvent);
        });

        let particles = null;
        const thrustLocalDir = new Vector3(0, 1, 0);

        if (type === 'ENGINE') {
          particles = this._createThrustParticles(mesh, new Vector3(0, -1, 0));
        }

        const partObj = {
          row: r,
          col: c,
          type,
          spec,
          mesh,
          aggregate,
          particles,
          thrustLocalDir,
          collisionObserver
        };

        this.parts.push(partObj);
        partMatrix[r][c] = partObj;
      }
    }

    // Si el usuario borró todas las piezas, colocamos un cilindro base mínimo
    if (this.parts.length === 0) {
      this.grid[0][1] = 'CYLINDER';
      return this.rebuildRocket();
    }

    // Determinar pieza núcleo en la columna central para cámara y telemetría
    const centerParts = this.parts.filter((p) => p.col === 1);
    const rootPart = centerParts.length > 0 ? centerParts[0] : this.parts[0];
    this.body = rootPart.mesh;
    this.rootPart = rootPart;

    // Soldar todas las piezas con LockConstraint de Havok
    this._linkPartsWithHavokConstraints(partMatrix, rootPart);
  }

  _onPartCollision(part, collisionEvent) {
    if (this.isBroken || !this.rootPart || !this.rootPart.aggregate) return;

    const vel = part.aggregate.body.getLinearVelocity().length();
    const angVel = part.aggregate.body.getAngularVelocity().length();
    const currentAlt = this._getCurrentAltitude();

    // Ignorar el contacto suave inicial mientras está apoyado en reposo sobre la plataforma
    if (this.maxAltitudeReached < 0.35 && currentAlt < 0.25 && vel < 2.2 && angVel < 0.8) {
      return;
    }

    // Fragilidad alta ante impactos: cualquier choque contra las torres o caída al terreno incrementa la fatiga
    const impactSeverity = vel + angVel * 1.2;
    if (impactSeverity > 1.8) {
      const damage = (impactSeverity - 1.5) * 42;
      this.fatigue = Math.min(100, this.fatigue + damage);
      if (this.fatigue >= 100) {
        this.triggerStructuralFailure();
      }
    }
  }

  _createLockBetween(partA, partB) {
    const posA = partA.mesh.position;
    const posB = partB.mesh.position;
    const midPoint = posA.add(posB).scale(0.5);

    const pivotA = midPoint.subtract(posA);
    const pivotB = midPoint.subtract(posB);

    const lock = new LockConstraint(
      pivotA,
      pivotB,
      new Vector3(0, 1, 0),
      new Vector3(0, 1, 0),
      this.scene
    );
    partA.aggregate.body.addConstraint(partB.aggregate.body, lock);
    lock.isCollisionsEnabled = false;
    this.constraints.push(lock);
  }

  _linkPartsWithHavokConstraints(partMatrix, rootPart) {
    const linkedPairs = new Set();
    const pairKey = (a, b) => {
      const idA = `${a.row}_${a.col}`;
      const idB = `${b.row}_${b.col}`;
      return idA < idB ? `${idA}|${idB}` : `${idB}|${idA}`;
    };

    const connect = (a, b) => {
      if (!a || !b || a === b) return;
      const key = pairKey(a, b);
      if (linkedPairs.has(key)) return;
      linkedPairs.add(key);
      this._createLockBetween(a, b);
    };

    // 1. Unir cada nodo con sus vecinos ortogonales inmediatos (arriba y laterales)
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        const current = partMatrix[r][c];
        if (!current) continue;

        if (r + 1 < this.rows && partMatrix[r + 1][c]) {
          connect(current, partMatrix[r + 1][c]);
        }
        if (c + 1 < this.cols && partMatrix[r][c + 1]) {
          connect(current, partMatrix[r][c + 1]);
        }
        if (c !== 1 && partMatrix[r][1]) {
          connect(current, partMatrix[r][1]);
        }
      }
    }

    // 2. Refuerzo estructural con el nodo raíz para garantizar rigidez total durante el ascenso
    this.parts.forEach((part) => {
      if (part !== rootPart) {
        connect(rootPart, part);
      }
    });
  }

  _countPartsOfType(type) {
    let count = 0;
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        if (this.grid[r][c] === type) count++;
      }
    }
    return count;
  }

  _getCurrentAltitude() {
    if (!this.rootPart) return 0;
    return Math.max(0, this.rootPart.mesh.position.y - this.rootPart.row * this.cellHeight - this.baseY);
  }

  stopAllParticles() {
    this.parts.forEach((p) => {
      if (p.particles) p.particles.stop();
    });
  }

  setThrusting(active) {
    if (this.isBroken && active) return;
    this.isThrusting = active;

    if (!active) {
      this.stopAllParticles();
    }
  }

  /**
   * Libera todos los LockConstraint de Havok cuando la fatiga por impacto llega al 100%
   */
  triggerStructuralFailure() {
    if (this.isBroken) return;
    this.isBroken = true;
    this.fatigue = 100;
    this.isThrusting = false;
    this.stopAllParticles();

    // Eliminar todas las restricciones físicas para que cada pieza se desprenda libremente
    this.constraints.forEach((c) => {
      try {
        c.dispose();
      } catch (_) {}
    });
    this.constraints = [];

    // Permitir que las piezas sueltas colisionen también entre sí y aplicar impulso de ruptura
    const centerPos = this.rootPart ? this.rootPart.mesh.getAbsolutePosition() : Vector3.Zero();
    this.parts.forEach((part, idx) => {
      if (!part.aggregate || !part.aggregate.body) return;
      if (part.aggregate.shape) {
        part.aggregate.shape.filterCollideMask = 3;
      }

      const partPos = part.mesh.getAbsolutePosition();
      let dir = partPos.subtract(centerPos);
      if (dir.lengthSquared() < 0.01) {
        dir = new Vector3((idx % 2 === 0 ? 1 : -1) * 0.6, 0.5, (idx % 3 - 1) * 0.6);
      }
      dir.normalize();
      part.aggregate.body.applyImpulse(dir.scale(9), partPos);
      part.aggregate.body.applyAngularImpulse(new Vector3(dir.z * 3, dir.x * 2, -dir.x * 4));
    });
  }

  updatePhysics() {
    if (!this.rootPart || !this.rootPart.aggregate) return;

    const dt = Math.min(0.05, this.scene.getEngine().getDeltaTime() / 1000 || 1 / 60);
    const rootBody = this.rootPart.aggregate.body;
    const currentAlt = this._getCurrentAltitude();
    if (currentAlt > this.maxAltitudeReached) {
      this.maxAltitudeReached = currentAlt;
    }

    // 1. Aplicar fuerzas vectoriales en cada motor activo
    if (this.isThrusting && !this.isBroken) {
      let activeEngines = 0;
      this.parts.forEach((part) => {
        if (part.type === 'ENGINE') {
          activeEngines++;
          const worldDir = part.mesh.getDirection(part.thrustLocalDir).normalize();
          const force = worldDir.scale(part.spec.thrust);
          const worldPos = part.mesh.getAbsolutePosition();

          part.aggregate.body.applyForce(force, worldPos);
          if (part.particles && !part.particles.isStarted()) {
            part.particles.start();
          }
        }
      });

      if (activeEngines === 0) {
        this.isThrusting = false;
      }
    }

    // 2. Telemetría de Fatiga Estructural centrada en IMPACTOS (desaceleración brusca) y giros extremos
    if (!this.isBroken) {
      const linVel = rootBody.getLinearVelocity();
      const angVel = rootBody.getAngularVelocity();
      const speed = linVel.length();
      const angularSpeed = angVel.length();

      // Solo mide DESACELERACIÓN brusca (cuando el cohete pierde velocidad de golpe al chocar), nunca al acelerar subiendo
      const speedDrop = this.prevSpeed - speed;
      this.prevSpeed = speed;

      if (this.maxAltitudeReached > 0.3 && speedDrop > 2.0) {
        const impactDamage = (speedDrop - 1.5) * 48;
        this.fatigue = Math.min(100, this.fatigue + impactDamage);
      }

      // Fatiga por giro violento si el cohete va dando vueltas sin control (> 1.8 rad/s)
      if (angularSpeed > 1.8) {
        this.fatigue = Math.min(100, this.fatigue + (angularSpeed - 1.8) * 28 * dt);
      }

      if (this.fatigue >= 100) {
        this.triggerStructuralFailure();
      }
    }
  }

  getTelemetry() {
    if (!this.rootPart || !this.rootPart.aggregate) {
      return {
        altitude: 0,
        velocity: 0,
        totalMass: 0,
        totalThrust: 0,
        partCount: 0,
        fatigue: 0,
        isBroken: false,
        statusText: 'EN TALLER'
      };
    }

    const altitude = this._getCurrentAltitude();
    const velocity = this.rootPart.aggregate.body.getLinearVelocity().length();

    let totalMass = 0;
    let totalThrust = 0;
    this.parts.forEach((p) => {
      totalMass += p.spec.mass;
      totalThrust += p.spec.thrust;
    });

    let statusText = 'ESTABLE';
    if (this.isBroken) {
      statusText = '¡RUPTURA ESTRUCTURAL!';
    } else if (this.fatigue >= 65) {
      statusText = 'FATIGA CRÍTICA';
    } else if (this.fatigue >= 25) {
      statusText = 'TENSIÓN EN NODOS';
    }

    return {
      altitude,
      velocity,
      totalMass,
      totalThrust,
      partCount: this.parts.length,
      fatigue: this.fatigue,
      isBroken: this.isBroken,
      statusText
    };
  }

  reset() {
    this.rebuildRocket();
  }
}
