import { bus, appState } from '../core/store.js';
import { commands } from '../core/command-service.js';
import { catalog } from '../core/catalog.js';
import { vehicle } from '../core/vehicle.js';
import { confirmDialog } from '../ui/modal.js';
import { toast } from '../ui/toast.js';
import { demos } from '../core/demo-service.js';

const $ = (id) => document.getElementById(id);

/**
 * Modo de operación de CONTROL (práctica 5.4):
 *  - DEMO (predeterminado): todo va al simulador (gemelo 3D); ninguna petición de movimiento físico.
 *  - REAL: autorización explícita del usuario + unidad seleccionada + catálogo + API y WSS en línea.
 * Cualquier pérdida de conexión (WSS, API, red), cambio de unidad o página oculta regresa a DEMO,
 * solicita un DETENER real si hay conectividad y exige rearmado manual. Nunca se reanuda solo.
 */
export class ModeView {
  #api = 'CHECKING';

  constructor() {
    $('mode-demo').addEventListener('click', () => this.toDemo('Modo DEMO'));
    $('mode-real').addEventListener('click', () => this.#askReal());
    bus.on('health:api', ({ state }) => { this.#api = state; if (state === 'DOWN') this.toDemo('La API no responde'); });
    bus.on('ws:status', (s) => { if (s !== 'ONLINE') this.toDemo(`WSS ${s.toLowerCase()}`, { tryStop: false }); this.#paint(); });
    bus.on('vehicle:changed', () => { this.toDemo('Cambio de unidad'); this.#paint(); });
    bus.on('control:mode', () => this.#paint());
    bus.on('source:fault', (reason) => this.toDemo(`Fuente detenida: ${reason}`));
    window.addEventListener('offline', () => this.toDemo('Sin conexión de red', { tryStop: false }));
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.toDemo('Página oculta'); });
    this.#paint();
  }

  blockers() {
    const r = [];
    if (!vehicle.current) r.push('sin unidad seleccionada');
    if (!catalog.loaded) r.push('catálogo no disponible');
    if (appState.wsStatus !== 'ONLINE') r.push('WSS no está en línea');
    if (this.#api !== 'OK') r.push('API sin verificar');
    return r;
  }

  async #askReal() {
    if (commands.mode === 'REAL') return;
    const b = this.blockers();
    if (b.length) { toast(`No se puede pasar a REAL: ${b.join(', ')}`, 'warn', 5000); return; }
    const u = vehicle.current;
    const ok = await confirmDialog('Habilitar modo REAL',
      `Las órdenes se enviarán a la API y moverán la unidad ${u.codigo ?? ''} · ${u.nombre ?? ''} si su ESP8266 está conectado. ` +
      'Verifica que la zona esté despejada y que puedes apagar el carrito a mano (parada local).',
      { ok: 'Habilitar REAL', danger: true });
    if (!ok) return;
    const again = this.blockers();
    if (again.length) { toast(`No se puede pasar a REAL: ${again.join(', ')}`, 'warn', 5000); return; }
    if (demos.simulating) await demos.cancel();       // una simulación local no pasa al carrito real
    commands.setMode('REAL', 'Autorizado por el usuario');
    toast(`Modo REAL: ${u.codigo ?? u.nombre}`, 'ok');
  }

  /** Regresa a DEMO. Si estaba en REAL, solicita un DETENER real (no se presupone que llegó). */
  toDemo(reason, { tryStop = true } = {}) {
    if (commands.mode !== 'REAL') return;
    commands.setMode('DEMO', reason);
    if (tryStop && navigator.onLine) {
      const p = commands.realStop();
      p?.then((r) => { if (!r) toast('No se confirmó el DETENER real: verifica el carrito', 'error', 6000); });
    } else {
      toast('Sin conexión: no se pudo confirmar el DETENER real. Verifica el carrito.', 'error', 6000);
    }
    toast(`Modo DEMO: ${reason}. Rearma REAL manualmente.`, 'warn', 5000);
  }

  #paint() {
    const real = commands.mode === 'REAL';
    $('mode-demo').setAttribute('aria-checked', String(!real));
    $('mode-real').setAttribute('aria-checked', String(real));
    $('view-control').dataset.mode = commands.mode;
    const u = vehicle.current;
    $('mode-real').title = real ? `REAL: las órdenes mueven ${u?.codigo ?? 'la unidad'}` : 'Requiere tu autorización, API y WSS en línea';
  }
}
