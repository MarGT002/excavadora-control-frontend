import { bus, appState } from '../core/store.js';
import { commands } from '../core/command-service.js';
import { vehicle } from '../core/vehicle.js';

const $ = (id) => document.getElementById(id);

/**
 * Gemelo 3D en la vista CONTROL (elemento central). Sigue el modo de CONTROL:
 *   DEMO → órdenes locales de cualquier fuente ('cmd:local');  REAL → solo eventos WSS válidos.
 * El STOP del visor es el mismo DETENER de CONTROL.
 */
export class ControlTwin {
  #twin = null;
  #control;

  /** @param {import('./control-view.js').ControlView} control */
  constructor(control) {
    this.#control = control;
    bus.on('cmd:local', ({ name, ms }) => this.#twin?.local(name, ms));
    bus.on('ws:message', (m) => this.#twin?.wss(m));
    bus.on('ws:status', (s) => this.#twin?.connection(s === 'ONLINE'));
    bus.on('vehicle:changed', () => this.#twin?.setVehicle(vehicle.current?.id ?? null));
    bus.on('control:mode', ({ mode }) => this.#twin?.setMode(mode));
    bus.on('view:changed', (v) => { if (v === 'control') this.#mount(); });
  }

  async #mount() {
    if (this.#twin) return;
    const { mountTwin } = await import('../twin/twin-viewer.js');
    if (this.#twin) return;
    this.#twin = mountTwin($('twin-control'), {
      mode: commands.mode, vehicleId: vehicle.current?.id ?? null, onStop: () => this.#control.stopAll()
    });
    this.#twin.connection(appState.wsStatus === 'ONLINE');
  }
}
