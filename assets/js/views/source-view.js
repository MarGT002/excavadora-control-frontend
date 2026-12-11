import { CONFIG } from '../config.js';
import { bus } from '../core/store.js';
import { commands } from '../core/command-service.js';
import { gamepad } from '../ui/gamepad.js';
import { toast } from '../ui/toast.js';
import { VisionPanel } from './vision-panel.js';
import { SensorsPanel } from './sensors-panel.js';
import { VoicePanel } from './voice-panel.js';

/**
 * Selector de FUENTE DE CONTROL en CONTROL: Palancas | Gestos (5.1) | Teléfono (5.2) | Voz (5.3).
 *  - Las fuentes son EXCLUSIVAS: la elegida toma el control (CommandService.claim) y las demás se bloquean.
 *  - Cambiar de fuente envía DETENER, apaga la cámara o los sensores de la anterior y deja la nueva en modo local.
 *  - El DETENER de CONTROL (botón, Esc/Espacio, botón B del control) también detiene y desarma gestos y sensores.
 */
const $ = (id) => document.getElementById(id);

export class SourceView {
  #control; #panels; #current = 'palancas';
  #view = 'control';

  /** @param {import('./control-view.js').ControlView} control */
  constructor(control) {
    this.#control = control;
    this.#panels = { gestos: new VisionPanel(), telefono: new SensorsPanel(), voz: new VoicePanel() };
    document.querySelectorAll('.source-btn').forEach((b) => b.addEventListener('click', () => this.select(b.dataset.source)));
    this.#paint();

    bus.on('control:stop', () => this.#panel?.emergency('DETENER'));
    bus.on('catalog:loaded', () => Object.values(this.#panels).forEach((p) => p.setCatalog()));
    bus.on('vehicle:changed', () => Object.values(this.#panels).forEach((p) => p.disarm('Cambio de unidad: envío deshabilitado')));
    bus.on('ws:status', (s) => { if (s !== 'ONLINE') Object.values(this.#panels).forEach((p) => p.fault(`WSS ${s.toLowerCase()}`)); });
    bus.on('control:mode', () => { this.#panel?.rearm(); this.#panel?.refreshTag(); });
    // La fuente elegida se habilita sola en cuanto está lista (sin botón «Envío real» propio)
    setInterval(() => { if (this.#view === 'control') this.#panel?.tryArm(); }, 500);
    bus.on('demo:state', (s) => { if (['starting', 'running'].includes(s.phase)) Object.values(this.#panels).forEach((p) => p.disarm('DEMO en curso')); });
    bus.on('view:changed', (v) => {
      this.#view = v;
      if (v !== 'control' && this.#panel) this.#panel.stop('Saliste de CONTROL');
      this.#syncGamepad();
    });

    document.addEventListener('visibilitychange', () => { if (document.hidden && (this.#panel?.armed || this.#panel?.active)) this.#panel.emergency('Página oculta'); });
    window.addEventListener('offline', () => this.#panel?.fault('Se perdió la conexión de red'));
    // Teléfono: tecla M = mantener para mover (como el botón)
    const typing = (e) => e.target.closest?.('input, select, textarea');
    document.addEventListener('keydown', (e) => { if (this.#current === 'telefono' && (e.key === 'm' || e.key === 'M') && !e.repeat && !typing(e)) this.#panels.telefono.hold(true); });
    document.addEventListener('keyup', (e) => { if (this.#current === 'telefono' && (e.key === 'm' || e.key === 'M')) this.#panels.telefono.hold(false); });
  }

  get #panel() { return this.#panels[this.#current] ?? null; }

  select(source) {
    if (!CONFIG.FUENTES[source] || source === this.#current) return;
    // DETENER al cambiar de fuente: suelta palancas, detiene y apaga la fuente anterior
    this.#control.stopAll();
    this.#panel?.stop('Cambio de fuente de control');
    commands.release(this.#current);
    this.#current = source;
    if (source !== 'palancas' && !commands.claim(source)) {
      toast('Suelta la palanca antes de cambiar de fuente', 'warn');
      this.#current = 'palancas';
    }
    this.#paint();
    this.#panel?.rearm();
    toast(`Fuente de control: ${CONFIG.FUENTES[this.#current].nombre}`, 'info');
  }

  #paint() {
    $('view-control').dataset.source = this.#current;
    document.querySelectorAll('.source-btn').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.source === this.#current)));
    $('panel-gestos').hidden = this.#current !== 'gestos';
    $('panel-telefono').hidden = this.#current !== 'telefono';
    $('panel-voz').hidden = this.#current !== 'voz';
    if (this.#current === 'voz') this.#panels.voz.refresh();
    this.#syncGamepad();
  }

  #syncGamepad() { gamepad.setEnabled(this.#view === 'control' && this.#current === 'palancas'); }
}
