import { bus } from '../core/store.js';
import { TwinEngine } from '../twin/twin-engine.js';
import { TWIN_CONFIG } from '../twin/twin-config.js';
import { commandLabel } from '../utils/format.js';

const $ = (id) => document.getElementById(id);

/**
 * Gemelo digital 3D dentro de MONITOREO.
 *  - Escucha los mismos eventos WSS que el resto de la plataforma (movimiento, demo_movimiento, detener)
 *    y los aplica al TwinEngine: el modelo se mueve cuando el vehículo recibe una orden, venga de donde venga.
 *  - three.js (≈560 KB) se carga solo la primera vez que se abre MONITOREO.
 *  - Solo dibuja mientras MONITOREO está visible; los eventos se siguen aplicando aunque esté oculto.
 *  - No envía nada.
 */
export class TwinView {
  #twin = new TwinEngine(TWIN_CONFIG.TWIN, TWIN_CONFIG.CODES);
  #view = null;
  #loading = null;
  #visible = false;
  #raf = 0;
  #sig = '';

  constructor() {
    bus.on('ws:message', (m) => {
      const name = this.#twin.apply(m, performance.now());
      if (name) $('twin-last').textContent = `${commandLabel(name)}${m.tipo === 'demo_movimiento' ? ' · demo' : ''}`;
    });
    bus.on('ws:status', (s) => { if (s !== 'ONLINE') this.#twin.stopAll(); });
    bus.on('vehicle:changed', () => this.reset());
    bus.on('view:changed', (v) => (v === 'monitoreo' ? this.show() : this.hide()));
    $('twin-center').addEventListener('click', () => this.#view?.resetCamera());
    $('twin-reset').addEventListener('click', () => this.reset());
    // Teléfono en vertical: el gemelo y el historial comparten el espacio (un botón alterna entre ambos)
    document.querySelectorAll('.mon-switch').forEach((b) => b.addEventListener('click', () => {
      $('view-monitoreo').dataset.pane = b.dataset.pane;
    }));
  }

  reset() {
    this.#twin.reset();
    this.#view?.clearTrail();
    this.#view?.resetCamera();
    $('twin-last').textContent = '—';
  }

  async show() {
    this.#visible = true;
    if (!this.#view) await this.#load();
    if (this.#view && this.#visible && !this.#raf) this.#raf = requestAnimationFrame((t) => this.#frame(t));
  }

  hide() {
    this.#visible = false;
    cancelAnimationFrame(this.#raf);
    this.#raf = 0;
  }

  #load() {
    this.#loading ??= import('../twin/excavator-3d.js').then(({ ExcavatorView }) => {
      if (!ExcavatorView.supported()) throw new Error('Este navegador no tiene WebGL');
      this.#view = new ExcavatorView($('twin-scene'));
    }).catch((e) => {
      const f = $('twin-fallback');
      f.textContent = `No se pudo iniciar el modelo 3D: ${e.message}`;
      f.hidden = false;
    });
    return this.#loading;
  }

  #frame(now) {
    if (!this.#visible) { this.#raf = 0; return; }
    const s = this.#twin.step(now);
    this.#view.render(s, now);
    const fx = [s.lights && 'Luces', s.power && 'Motor', s.horn && 'Bocina', s.demo && 'Demo'].filter(Boolean);
    const sig = [...s.active, ...fx].join();
    if (sig !== this.#sig) {
      this.#sig = sig;
      const tag = $('twin-state');
      tag.dataset.s = s.active.length ? 'live' : 'idle';
      tag.textContent = s.active.length ? 'En movimiento' : 'En reposo';
      $('twin-active').textContent = s.active.length || fx.length ? [...s.active.map(commandLabel), ...fx].join(' · ') : 'Sin salidas activas';
    }
    this.#raf = requestAnimationFrame((t) => this.#frame(t));
  }
}
