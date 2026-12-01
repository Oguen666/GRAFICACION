const PART_LABELS = {
  CYLINDER: 'Cilindro',
  NOSE: 'Punta',
  ENGINE: 'Motor',
  FIN: 'Alerón'
};

export class UIView {
  constructor() {
    this.btnLaunch = document.getElementById('btnLaunch');
    this.btnReset = document.getElementById('btnReset');
    this.altText = document.getElementById('altText');
    this.velText = document.getElementById('velText');
    this.massText = document.getElementById('massText');
    this.fatigueText = document.getElementById('fatigueText');
    this.statusBadge = document.getElementById('statusBadge');
    this.fatigueBarFill = document.getElementById('fatigueBarFill');

    this.assemblyGridEl = document.getElementById('assemblyGrid');
    this.partButtons = Array.from(document.querySelectorAll('.btn-part'));
    this.selectedPart = 'CYLINDER';

    this._initPartPalette();
  }

  _initPartPalette() {
    this.partButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        this.selectedPart = btn.dataset.part;
        this.partButtons.forEach((b) => b.classList.toggle('active', b === btn));
      });
    });
  }

  /**
   * Renderiza la cuadrícula interactiva de 5 niveles x 3 columnas (de arriba hacia abajo)
   */
  renderAssemblyGrid(gridState, onCellClick) {
    if (!this.assemblyGridEl) return;
    if (onCellClick) {
      this._onCellClick = onCellClick;
    }

    this.assemblyGridEl.innerHTML = '';
    const rows = gridState.length;
    const cols = gridState[0].length;

    for (let r = rows - 1; r >= 0; r--) {
      const rowEl = document.createElement('div');
      rowEl.className = 'grid-row';

      const labelEl = document.createElement('span');
      labelEl.className = 'grid-level-label';
      labelEl.textContent = `N${r + 1}`;
      rowEl.appendChild(labelEl);

      for (let c = 0; c < cols; c++) {
        const type = gridState[r][c];
        const cellBtn = document.createElement('button');
        cellBtn.className = `grid-cell${type ? ` part-${type}` : ''}`;
        cellBtn.textContent = type ? PART_LABELS[type] || type : '+';
        cellBtn.title = `Nivel ${r + 1}, Columna ${c === 0 ? 'Izquierda' : c === 1 ? 'Centro' : 'Derecha'} (Clic der. para borrar)`;

        cellBtn.addEventListener('click', () => {
          if (this._onCellClick) {
            const actionPart = type === this.selectedPart ? 'ERASE' : this.selectedPart;
            this._onCellClick(r, c, actionPart);
          }
        });

        cellBtn.addEventListener('contextmenu', (e) => {
          e.preventDefault();
          if (this._onCellClick) {
            this._onCellClick(r, c, 'ERASE');
          }
        });

        rowEl.appendChild(cellBtn);
      }

      this.assemblyGridEl.appendChild(rowEl);
    }
  }

  bindLaunchEvents(onThrustChange) {
    this.btnLaunch.addEventListener('mousedown', () => onThrustChange(true));
    this.btnLaunch.addEventListener('mouseup', () => onThrustChange(false));
    this.btnLaunch.addEventListener('mouseleave', () => onThrustChange(false));

    this.btnLaunch.addEventListener('touchstart', (e) => {
      e.preventDefault();
      onThrustChange(true);
    });
    this.btnLaunch.addEventListener('touchend', () => onThrustChange(false));
  }

  bindResetEvent(onResetClick) {
    if (!this.btnReset) return;
    const handler = (e) => {
      e.stopPropagation();
      e.preventDefault();
      onResetClick();
    };
    this.btnReset.addEventListener('click', handler);
    this.btnReset.addEventListener('touchstart', handler);
  }

  updateTelemetry(telemetry) {
    const {
      altitude = 0,
      velocity = 0,
      totalMass = 0,
      totalThrust = 0,
      fatigue = 0,
      isBroken = false,
      statusText = 'ESTABLE'
    } = telemetry;

    this.altText.textContent = `Altitud: ${altitude.toFixed(1)} m`;
    this.velText.textContent = `Velocidad: ${velocity.toFixed(1)} m/s`;

    if (this.massText) {
      this.massText.textContent = `Masa: ${totalMass.toFixed(1)} kg | Empuje: ${totalThrust.toFixed(0)} N`;
    }

    if (this.fatigueText) {
      this.fatigueText.textContent = `Fatiga Estructural: ${fatigue.toFixed(0)}%`;
    }

    if (this.fatigueBarFill) {
      const clamped = Math.min(100, Math.max(0, fatigue));
      this.fatigueBarFill.style.width = `${clamped}%`;
      if (isBroken || clamped >= 65) {
        this.fatigueBarFill.style.backgroundColor = '#dc3545';
      } else if (clamped >= 25) {
        this.fatigueBarFill.style.backgroundColor = '#fd7e14';
      } else {
        this.fatigueBarFill.style.backgroundColor = '#28a745';
      }
    }

    if (this.statusBadge) {
      this.statusBadge.textContent = statusText;
      this.statusBadge.className =
        isBroken || fatigue >= 65
          ? 'status-danger'
          : fatigue >= 25
          ? 'status-warn'
          : 'status-ok';
    }
  }
}
