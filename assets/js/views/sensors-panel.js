import { CONFIG as SX } from '../sensors/config.js';
import { SensorManager } from '../sensors/sensor-manager.js';
import { classifyOrientation, neutralFrom, invalidReason } from '../sensors/orientation-engine.js';
import { stepShake, SHAKE_IDLE } from '../sensors/shake-engine.js';
import { CommandController, STATES } from '../sensors/command-controller.js';
import { CommandServiceAdapter, catalogNames, commonBlockers, paintState, describeEvent, stateToast } from './source-common.js';
import { toast } from '../ui/toast.js';
import { commandLabel } from '../utils/format.js';

/**
 * Fuente «Teléfono (sensores)» de CONTROL: la práctica 5.2 integrada.
 * Reutiliza sin cambios sensor-manager, orientation-engine, shake-engine y command-controller de la 5.2.
 */
const $ = (id) => document.getElementById(id);
const CAL_KEY = 'iot52.calibracion.v1';
export const SOURCE = 'telefono';

const GESTURE_TXT = {
  INCLINAR_ADELANTE: 'Adelante', INCLINAR_ATRAS: 'Atrás', INCLINAR_IZQUIERDA: 'Izquierda', INCLINAR_DERECHA: 'Derecha',
  ROTAR_IZQUIERDA: 'Cabina izq.', ROTAR_DERECHA: 'Cabina der.', NEUTRO: 'Neutral', CONFLICTO: 'Conflicto',
  INVALIDO: 'Datos inválidos', SIN_CALIBRAR: 'Sin calibrar', SIN_DATOS: 'Sin datos'
};
const fmt = (v, d = 0, u = '°') => (typeof v === 'number' && Number.isFinite(v) ? `${v.toFixed(d)}${u}` : '—');

export class SensorsPanel {
  #sensors; #controller;
  #neutral = loadCalib();
  #calibration = null;
  #prev = null;
  #shake = SHAKE_IDLE;
  #last = { gesture: 'SIN_DATOS', kind: 'invalid', motivo: 'sin lecturas' };
  #gotData = false;
  #lastPaint = 0;
  #portrait = true;

  constructor() {
    this.#sensors = new SensorManager({ sensors: SX.SENSORS, onSample: (s) => this.#onSample(s), onLog: (l, m) => { $('pt-status').textContent = m; } });
    this.#controller = new CommandController({
      control: SX.CONTROL, shake: SX.SHAKE, gestureMap: SX.GESTURE_MAP, stop: SX.STOP_COMMAND,
      sink: new CommandServiceAdapter(SOURCE, SX.ORIGEN),
      onEvent: (t, d) => this.#onEvent(t, d)
    });
    paintState($('pt-mode'), this.#controller.state);
    $('pt-sensors').addEventListener('click', () => (this.#sensors.active ? this.stop('Sensores desactivados') : this.#start()));
    $('pt-calibrate').addEventListener('click', () => this.#startCalibration());
    $('pt-local').addEventListener('click', () => this.#controller.desarmar('Modo local'));
    $('pt-arm').addEventListener('click', () => this.#toggleArm());

    // Habilitación mantenida (hombre muerto)
    const hold = $('pt-hold');
    hold.addEventListener('pointerdown', (e) => { e.preventDefault(); hold.setPointerCapture?.(e.pointerId); this.#setHold(true); });
    for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) hold.addEventListener(ev, () => this.#setHold(false));
    hold.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('blur', () => this.#setHold(false));

    // Mecanismos restantes: funciones (un toque); TOUCH_HOLD queda disponible si se necesita
    document.querySelectorAll('#panel-telefono [data-hold]').forEach((b) => {
      const name = b.dataset.hold;
      const up = () => { if (b.getAttribute('aria-pressed') !== 'true') return; b.setAttribute('aria-pressed', 'false'); this.#controller.touchHold(name, false); };
      b.addEventListener('pointerdown', (e) => { e.preventDefault(); b.setPointerCapture?.(e.pointerId); b.setAttribute('aria-pressed', 'true'); this.#controller.touchHold(name, true); });
      for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(ev, up);
      b.addEventListener('contextmenu', (e) => e.preventDefault());
    });
    document.querySelectorAll('#panel-telefono [data-tap]').forEach((b) => b.addEventListener('click', () => this.#controller.touchToggle(b.dataset.tap)));

    const checkPortrait = () => this.#checkPortrait();
    screen.orientation?.addEventListener?.('change', checkPortrait);
    window.addEventListener('orientationchange', checkPortrait);
    window.addEventListener('resize', checkPortrait);
    setInterval(() => this.#loop(), 100);
  }

  get armed() { return this.#controller.armed; }
  get active() { return Boolean(this.#controller.active); }

  setCatalog() {
    this.#controller.setCatalog(catalogNames());
    document.querySelectorAll('#panel-telefono [data-hold], #panel-telefono [data-tap]').forEach((b) => {
      const n = b.dataset.hold || b.dataset.tap;
      b.disabled = Boolean(catalogNames()) && !catalogNames().includes(n);
    });
  }

  /** Tecla M de CONTROL = mantener para mover. */
  hold(on) { this.#setHold(on); }

  emergency(reason) { this.#setHold(false); if (this.#controller.state !== STATES.DESARMADO) this.#controller.detener(reason); }
  fault(reason) { if (this.#controller.armed) this.#controller.fault(reason); }
  disarm(reason) { this.#controller.desarmar(reason); }

  stop(reason = 'Fuente desactivada') {
    this.#cancelCalibration();
    this.#sensors.stop();
    this.#controller.apagar(reason);
    this.#setHold(false);
    $('pt-sensors').querySelector('span').textContent = 'Activar sensores';
    $('pt-calibrate').disabled = true;
    for (const id of ['pt-beta', 'pt-gamma', 'pt-alpha', 'pt-av', 'pt-gesture']) $(id).textContent = '—';
    $('pt-phone').style.transform = '';
  }

  async #start() {
    // iOS: el permiso se pide dentro del toque del usuario (esta función se llama directo desde el clic)
    const p = await this.#sensors.requestPermission();
    if (p.orientation === 'denied' || p.motion === 'denied') {   // Chrome puede responder 'prompt': no es negación
      toast('Permiso de sensores denegado. En iOS: Ajustes › Safari › Movimiento y orientación.', 'error', 6000);
      return;
    }
    this.#sensors.start('sensores');
    this.#shake = SHAKE_IDLE;
    this.#prev = null;
    this.#gotData = false;
    this.#controller.iniciar();
    $('pt-sensors').querySelector('span').textContent = 'Desactivar sensores';
    $('pt-calibrate').disabled = false;
    $('pt-status').textContent = 'Sensores activos. Esperando lecturas…';
    setTimeout(() => { if (this.#sensors.active && !this.#gotData) $('pt-status').textContent = 'No llegan lecturas válidas: abre CONTROL en el teléfono (HTTPS).'; }, 1500);
  }

  #onSample(s) {
    if (s.kind === 'orientation') {
      const o = { ...s.orientation, screenAngle: s.screenAngle };
      if (this.#calibration) { this.#feedCalibration(o, s.t); return; }
      if (!invalidReason(o, SX.ORIENTATION) && !this.#gotData) {
        this.#gotData = true;
        $('pt-status').textContent = this.#neutral ? 'Recibiendo lecturas. Modo local: prueba los gestos.' : 'Recibiendo lecturas. Pulsa «Calibrar».';
      }
      this.#last = classifyOrientation(o, this.#neutral, SX.ORIENTATION, this.#prev, { pitch: true, roll: true, yaw: this.#yawEnabled() });
      this.#prev = this.#last.kind === 'move' ? this.#last.gesture : null;
      this.#controller.actualizar({ t: s.t, orient: this.#last });
      if (s.t - this.#lastPaint > 90) { this.#lastPaint = s.t; this.#paint(o); }
      return;
    }
    if (this.#calibration || s.av === null) return;
    const r = stepShake(this.#shake, { t: s.t, av: s.av }, SX.SHAKE);
    this.#shake = r.state;
    $('pt-av').textContent = fmt(s.av, 1, ' m/s²');
    if (r.event) {
      this.#controller.actualizar({ t: s.t, orient: this.#last, shake: r.event });
      if (r.event.type === 'sacudida') $('pt-gesture').textContent = `Sacudida ${r.event.dir.toLowerCase()}`;
    }
  }

  #yawEnabled() {
    return Boolean(catalogNames() && this.#controller.commandFor('ROTAR_IZQUIERDA') && this.#controller.commandFor('ROTAR_DERECHA'));
  }

  #paint(o) {
    $('pt-beta').textContent = fmt(o.beta);
    $('pt-gamma').textContent = fmt(o.gamma);
    $('pt-alpha').textContent = fmt(o.alpha);
    const rel = this.#last.rel;
    $('pt-phone').style.transform = rel ? `rotateX(${rel.pitch.toFixed(1)}deg) rotateY(${rel.roll.toFixed(1)}deg)` : '';
    // Mapa: burbuja de inclinación (zona muerta punteada) y aguja de giro respecto al neutro
    const k = 36 / 40, pitch = rel?.pitch ?? 0, roll = rel?.roll ?? 0;
    $('pt-bubble').setAttribute('cx', (50 + Math.max(-36, Math.min(36, roll * k))).toFixed(1));
    $('pt-bubble').setAttribute('cy', (50 - Math.max(-36, Math.min(36, pitch * k))).toFixed(1));
    $('pt-dead').setAttribute('r', (SX.ORIENTATION.TRACK_DEADZONE_DEG * k).toFixed(1));
    $('pt-level').textContent = rel ? `${Math.round(Math.hypot(pitch, roll))}°` : '—';
    $('pt-needle').setAttribute('transform', `rotate(${(-(rel?.yaw ?? 0)).toFixed(1)} 50 50)`);
    $('pt-yaw').textContent = rel?.yaw == null ? '—' : `${Math.round(rel.yaw)}°`;
    if (this.#shake.phase !== 'idle') return;
    const g = this.#last;
    const cmd = g.kind === 'move' ? this.#controller.commandFor(g.gesture) : null;
    const out = $('pt-gesture');
    out.textContent = `${GESTURE_TXT[g.gesture] ?? g.gesture}${cmd ? ` → ${commandLabel(cmd)}` : ''}`;
    out.dataset.s = g.kind === 'invalid' || g.kind === 'conflict' ? 'bad' : cmd ? 'ok' : '';
  }

  /** Lecturas viejas -> DETENER; vigilancia y pulsos del controlador. */
  #loop() {
    const now = performance.now();
    if (this.#sensors.active && this.#gotData && !this.#calibration && this.#sensors.age(now).ori > SX.SENSORS.STALE_MS) {
      this.#controller.actualizar({ t: now, orient: { gesture: 'SIN_DATOS', kind: 'invalid', motivo: 'lecturas viejas' }, stale: true });
      this.#gotData = false;
      $('pt-status').textContent = 'Lecturas viejas: se detuvo el movimiento.';
    }
    this.#controller.tick(now);
  }

  #checkPortrait() {
    const angle = SensorManager.screenAngle();
    const coarse = matchMedia('(pointer: coarse)').matches;
    const now = !(coarse && (angle === 90 || angle === 270));
    if (now === this.#portrait) return;
    this.#portrait = now;
    if (!now && (this.#controller.armed || this.#controller.active)) this.emergency('Pantalla horizontal');
    if (!now && this.#sensors.active) toast('Usa el teléfono en vertical: el control por sensores se detuvo', 'warn');
  }

  // ---------------------------------------------------------------- calibración (igual que la 5.2)
  #startCalibration() {
    if (!this.#sensors.active) return;
    if (this.#controller.armed) this.#controller.desarmar('Calibración: envío deshabilitado');
    this.#calibration = { since: null, samples: [], deadline: performance.now() + 12000 };
    $('pt-status').textContent = 'Calibrando: sostén el teléfono en vertical, en tu posición cómoda, sin moverlo…';
  }

  #cancelCalibration(msg) {
    if (!this.#calibration) return;
    this.#calibration = null;
    if (msg) toast(msg, 'warn');
  }

  #feedCalibration(o, t) {
    const c = this.#calibration;
    if (t > c.deadline) { this.#cancelCalibration('Calibración cancelada: tiempo agotado'); return; }
    const bad = invalidReason(o, SX.ORIENTATION);
    if (bad) { c.since = null; c.samples = []; $('pt-status').textContent = `No se puede calibrar: ${bad}.`; return; }
    if (c.samples.length) {
      const n = neutralFrom(c.samples);
      if (Math.abs(o.beta - n.beta0) > 3 || Math.abs(o.gamma - n.gamma0) > 3) { c.since = null; c.samples = []; $('pt-status').textContent = 'Te moviste: mantén el teléfono quieto…'; return; }
    }
    c.since ??= t;
    c.samples.push(o);
    const p = Math.min(1, (t - c.since) / 1500);
    $('pt-status').textContent = `Calibrando… ${Math.round(p * 100)} %`;
    if (p < 1) return;
    this.#neutral = { ...neutralFrom(c.samples), at: new Date().toISOString() };
    try { localStorage.setItem(CAL_KEY, JSON.stringify(this.#neutral)); } catch { /* */ }
    this.#calibration = null;
    this.#prev = null;
    $('pt-status').textContent = `Neutral guardado: beta ${this.#neutral.beta0.toFixed(0)}°, gamma ${this.#neutral.gamma0.toFixed(0)}°.`;
    toast('Posición neutral guardada', 'ok');
  }

  // ---------------------------------------------------------------- envío
  #blockers() {
    const r = commonBlockers(SOURCE);
    if (!this.#sensors.active) r.push('sensores apagados');
    if (!this.#portrait) r.push('pantalla horizontal');
    if (this.#calibration) r.push('calibración en curso');
    else if (!this.#neutral) r.push('falta calibrar');
    return r;
  }

  /**
   * Sin selector propio de envío: en CONTROL la fuente se habilita sola en cuanto está lista
   * (cámara/sensores activos y calibrados) y envía según el modo global DEMO/REAL.
   * Tras un error no se rehabilita sola: hace falta volver a elegir REAL o la fuente.
   */
  tryArm() {
    if (this.#controller.armed || this.#controller.state === STATES.ERROR) return false;
    if (this.#blockers().length) return false;
    this.#controller.armar();
    return true;
  }

  /** Cambio de modo o de fuente: limpia un error previo y vuelve a intentar. */
  #blockersAll() { return this.#blockers(); }

  /** Repinta la etiqueta de estado (p. ej. al cambiar DEMO/REAL). */
  refreshTag() { paintState($('pt-mode'), this.#controller.state); }

  rearm() {
    if (this.#controller.armed) return;
    if (this.#controller.state === STATES.ERROR && !this.#blockersAll().length) { this.#controller.armar(); return; }
    this.tryArm();
  }

  #toggleArm() {
    if (this.#controller.armed) { this.#controller.desarmar('Envío deshabilitado'); return; }
    const b = this.#blockers();
    if (b.length) { toast(`No se puede habilitar el envío: ${b.join(', ')}`, 'warn', 5000); return; }
    this.#controller.armar();
  }

  #setHold(on) {
    this.#controller.setEnable(on);
    $('pt-hold').setAttribute('aria-pressed', String(Boolean(on)));
  }

  #onEvent(type, d) {
    if (type === 'state') {
      paintState($('pt-mode'), d.state);
      const on = d.state === STATES.ARMADO || d.state === STATES.ENVIANDO;
      $('pt-arm').setAttribute('aria-pressed', String(on));
      $('pt-local').setAttribute('aria-pressed', String(!on));
      if (!on) this.#setHold(false);
      if (d.reason) $('pt-status').textContent = d.reason;
      stateToast(d);
    } else if (type === 'intent') {
      const out = $('pt-cmd');
      if (d.phase === 'conflict') { out.textContent = 'Conflicto → Detener'; out.dataset.s = 'bad'; }
      else if (d.phase === 'filtering' && d.command) { out.textContent = `${commandLabel(d.command)}…`; out.dataset.s = 'wait'; }
      else if (d.phase === 'disabled') { out.textContent = d.active ? commandLabel(d.active) : 'Mantén «Mantener para mover»'; out.dataset.s = d.active ? 'ok' : ''; }
      else if (d.phase === 'shake') { out.textContent = d.command ? `${commandLabel(d.command)} (pulso)` : 'Sacudida…'; out.dataset.s = d.command ? 'ok' : 'wait'; }
      else if (d.phase === 'stable' || d.phase === 'invalid') {
        out.textContent = d.active ? commandLabel(d.active) : d.latched ? 'Vuelve a neutral' : '—';
        out.dataset.s = d.active ? 'ok' : '';
      }
    } else if (type === 'request' || type === 'response') {
      describeEvent(type, d, $('pt-http'));
    } else if (type === 'log') {
      $('pt-status').textContent = d.msg;
    }
  }
}

function loadCalib() {
  try {
    const c = JSON.parse(localStorage.getItem(CAL_KEY) || 'null');
    if (c && Number.isFinite(c.beta0) && Number.isFinite(c.gamma0)) return c;
  } catch { /* */ }
  return null;
}
