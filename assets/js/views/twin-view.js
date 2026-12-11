import { bus, appState } from '../core/store.js';
import { vehicle } from '../core/vehicle.js';

const $ = (id) => document.getElementById(id);

/**
 * Gemelo digital 3D dentro de MONITOREO (observación): modo REAL, alimentado solo por eventos WSS válidos
 * de la unidad seleccionada, vengan de CONTROL, Visión, Sensores, Voz o una DEMO. No envía nada.
 * El visor (three.js + GLB) se crea la primera vez que se abre MONITOREO.
 */
export class TwinView {
  #twin = null;
  #queue = [];

  constructor() {
    bus.on('ws:message', (m) => (this.#twin ? this.#twin.wss(m) : this.#queue.push(m)));
    bus.on('ws:status', (s) => this.#twin?.connection(s === 'ONLINE'));
    bus.on('vehicle:changed', () => this.#twin?.setVehicle(vehicle.current?.id ?? null));
    bus.on('view:changed', (v) => { if (v === 'monitoreo') this.#mount(); });
    // Teléfono en vertical: el gemelo y el historial comparten el espacio (un botón alterna entre ambos)
    document.querySelectorAll('.mon-switch').forEach((b) => b.addEventListener('click', () => { $('view-monitoreo').dataset.pane = b.dataset.pane; }));
  }

  async #mount() {
    if (this.#twin) return;
    const { mountTwin, MODES } = await import('../twin/twin-viewer.js');
    if (this.#twin) return;
    this.#twin = mountTwin($('twin-monitor'), { mode: MODES.REAL, vehicleId: vehicle.current?.id ?? null });
    this.#twin.connection(appState.wsStatus === 'ONLINE');
    this.#queue.length = 0;            // nunca se reproducen eventos anteriores a abrir la vista
  }
}
