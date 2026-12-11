import { CONFIG as CV } from '../cv/config.js';
import { Camera } from '../cv/camera.js';
import { HandTracker } from '../cv/hand-tracker.js';
import { classifyHand, handShape, isoPoints, leftMeasures, neutralFrom, realSide } from '../cv/gesture-engine.js';
import { CommandController, STATES } from '../cv/command-controller.js';
import { CommandServiceAdapter, catalogNames, commonBlockers, paintState, describeEvent, stateToast } from './source-common.js';
import { toast } from '../ui/toast.js';
import { commandLabel } from '../utils/format.js';

/**
 * Fuente «Gestos (cámara)» de CONTROL: la práctica 5.1 integrada.
 * Reutiliza sin cambios gesture-engine, hand-tracker, camera y command-controller de la 5.1;
 * aquí solo se conecta la interfaz del panel y la calibración (misma clave de almacenamiento que la 5.1).
 */
const $ = (id) => document.getElementById(id);
const CAL_KEY = 'cv51.calibracion.v3';
export const SOURCE = 'gestos';

const GESTURE_TXT = {
  IZQ_ADELANTE: 'Hacia la cámara', IZQ_ATRAS: 'Hacia atrás', IZQ_INCLINA_IZQ: 'Inclinada izq.', IZQ_INCLINA_DER: 'Inclinada der.',
  IZQ_NEUTRO: 'Neutral', DER_INDICE: 'Índice ☝️', DER_V: 'V ✌️', DER_L: 'L', DER_PINZA: 'OK 👌', DER_PULGAR_ARRIBA: 'Pulgar 👍',
  DER_TRES: 'Tres dedos 🤟', DER_SHAKA: '🤙', DER_ABIERTA: 'Neutral', PUNO: 'Puño', AMBIGUO: 'Ambiguo'
};

export class VisionPanel {
  #camera; #tracker; #ctx; #controller;
  #calib = loadCalib();
  #calibration = null;
  #prev = { left: null, right: null };
  #smooth = { left: null, right: null };
  #lastPaint = 0;

  constructor() {
    this.#camera = new Camera($('pg-video'));
    this.#tracker = new HandTracker();
    this.#ctx = $('pg-canvas').getContext('2d');
    this.#controller = new CommandController({
      control: CV.CONTROL, gestureMap: CV.GESTURE_MAP, toggles: CV.TOGGLE_COMMANDS, stop: CV.STOP_COMMAND,
      sink: new CommandServiceAdapter(SOURCE, CV.ORIGEN),
      onEvent: (t, d) => this.#onEvent(t, d)
    });
    paintState($('pg-mode'), this.#controller.state);
    $('pg-cam').addEventListener('click', () => (this.#camera.active ? this.stop('Cámara cerrada') : this.#start()));
    $('pg-calibrate').addEventListener('click', () => this.#startCalibration());
    $('pg-calib-cancel').addEventListener('click', () => this.#cancelCalibration('Calibración cancelada'));
    $('pg-local').addEventListener('click', () => this.#controller.desarmar('Modo local'));
    $('pg-arm').addEventListener('click', () => this.#toggleArm());
    setInterval(() => this.#controller.tick(), 100);
  }

  get armed() { return this.#controller.armed; }
  get active() { return Boolean(this.#controller.active); }

  setCatalog() { this.#controller.setCatalog(catalogNames()); }

  /** DETENER global de CONTROL (botón, Esc/Espacio, gamepad): detiene y desarma. */
  emergency(reason) { if (this.#controller.state !== STATES.DESARMADO) this.#controller.detener(reason); }
  fault(reason) { if (this.#controller.armed) this.#controller.fault(reason); }
  disarm(reason) { this.#controller.desarmar(reason); }

  /** Apaga la cámara y el controlador (cambio de fuente, de vista o de sesión). */
  stop(reason = 'Fuente desactivada') {
    this.#cancelCalibration();
    this.#tracker.stop();
    this.#camera.stop();
    this.#controller.apagar(reason);
    this.#ctx.clearRect(0, 0, this.#ctx.canvas.width, this.#ctx.canvas.height);
    $('pg-empty').hidden = false;
    $('pg-calibrate').disabled = true;
    $('pg-cam').querySelector('span').textContent = 'Iniciar cámara';
    this.#prev = { left: null, right: null };
    this.#paintHands([]);
  }

  async #start() {
    const btn = $('pg-cam');
    btn.disabled = true;
    try {
      if (!this.#tracker.ready) {
        $('pg-status').textContent = 'Cargando MediaPipe Hand Landmarker…';
        await this.#tracker.load();
      }
      const size = await this.#camera.start({ width: CV.CAMERA.WIDTH, height: CV.CAMERA.HEIGHT });
      this.#camera.onEnded = () => { toast('La cámara se desconectó', 'warn'); this.stop('Cámara desconectada'); };
      $('pg-canvas').width = size.width;
      $('pg-canvas').height = size.height;
      $('pg-empty').hidden = true;
      this.#controller.iniciar();
      this.#tracker.onError = (e) => { $('pg-status').textContent = `Inferencia: ${e?.message || e}`; };
      this.#tracker.start(this.#camera.video, (f) => this.#onFrame(f));
      btn.querySelector('span').textContent = 'Cerrar cámara';
      $('pg-calibrate').disabled = false;
      $('pg-status').textContent = this.#calib.at ? `Modelo listo (${this.#tracker.delegate}). Modo local: prueba tus gestos.` : 'Modelo listo. Calibra antes de habilitar el envío real.';
    } catch (e) {
      toast(e.message, 'error', 6000);
      $('pg-status').textContent = e.message;
    } finally {
      btn.disabled = false;
    }
  }

  #onFrame({ hands, t }) {
    const aspect = this.#camera.video.videoWidth / this.#camera.video.videoHeight || 16 / 9;
    const seen = new Set();
    const classified = [];
    for (const h of hands) {
      const side = realSide(h.label, this.#calib.inverted);
      if (!side) continue;
      const sm = this.#smoothHand(side, h);
      const hand = { side, landmarks: sm.landmarks, world: sm.world, aspect };
      let g = classifyHand(hand, this.#gestureCfg(), this.#calib, this.#prev[side]);
      if (seen.has(side)) g = { ...g, gesture: 'AMBIGUO', kind: 'ambiguous', metrics: { motivo: 'dos manos con la misma lateralidad' } };
      seen.add(side);
      classified.push({ ...g, landmarks: sm.landmarks, world: sm.world, label: h.label, aspect });
    }
    for (const s of ['left', 'right']) {
      this.#prev[s] = classified.find((c) => c.side === s)?.gesture ?? null;
      if (!seen.has(s)) this.#smooth[s] = null;
    }
    this.#tracker.draw(this.#ctx, classified, { mirror: true, colors: { left: '#22d3ee', right: '#f0abfc' } });
    if (this.#calibration) { this.#feedCalibration(classified, t); return; }
    this.#controller.actualizar({ t, hands: classified.map(({ side, gesture, kind }) => ({ side, gesture, kind })) });
    if (t - this.#lastPaint > 100) { this.#lastPaint = t; this.#paintHands(classified); }
  }

  #smoothHand(side, h) {
    const a = CV.SMOOTHING;
    const prev = this.#smooth[side];
    const mix = (cur, old) => (old ? cur.map((p, i) => ({ x: old[i].x + a * (p.x - old[i].x), y: old[i].y + a * (p.y - old[i].y), z: (old[i].z ?? 0) + a * ((p.z ?? 0) - (old[i].z ?? 0)) })) : cur);
    const out = { landmarks: mix(h.landmarks, prev?.landmarks), world: h.world ? mix(h.world, prev?.world) : null };
    this.#smooth[side] = out;
    return out;
  }

  #gestureCfg() { return this.#calib.fingerExt ? { ...CV.GESTURE, FINGER_EXTENDED_DEG: this.#calib.fingerExt } : CV.GESTURE; }

  #paintHands(classified) {
    for (const side of ['left', 'right']) {
      const h = classified.find((c) => c.side === side);
      const out = $(side === 'left' ? 'pg-left' : 'pg-right');
      if (!h) { out.textContent = '—'; delete out.dataset.s; continue; }
      const cmd = this.#controller.commandFor(h.gesture);
      out.textContent = `${GESTURE_TXT[h.gesture] ?? h.gesture}${cmd && h.kind !== 'neutral' ? ` → ${commandLabel(cmd)}` : ''}`;
      out.dataset.s = h.kind === 'ambiguous' ? 'wait' : cmd && h.kind !== 'neutral' ? 'ok' : '';
    }
  }

  // ---------------------------------------------------------------- calibración (igual que la 5.1)
  #startCalibration() {
    if (!this.#camera.active) return;
    if (this.#controller.armed) this.#controller.desarmar('Calibración: envío deshabilitado');
    this.#calibration = { step: 1, since: null, samples: [], label1: null, deadline: performance.now() + 15000 };
    $('pg-calib').hidden = false;
    this.#paintCalib('Muestra SOLO tu mano IZQUIERDA abierta, dedos hacia arriba, recta y quieta.');
  }

  #paintCalib(text, p = 0) {
    $('pg-calib-step').textContent = `Paso ${this.#calibration.step} de 2`;
    $('pg-calib-text').textContent = text;
    $('pg-calib-bar').style.width = `${Math.round(p * 100)}%`;
  }

  #cancelCalibration(msg) {
    if (!this.#calibration) return;
    this.#calibration = null;
    $('pg-calib').hidden = true;
    if (msg) toast(msg, 'warn');
  }

  #feedCalibration(hands, t) {
    const c = this.#calibration;
    if (t > c.deadline) { this.#cancelCalibration('Calibración cancelada: tiempo agotado'); return; }
    if (hands.length !== 1) { c.since = null; c.samples = []; this.#paintCalib(hands.length ? 'Muestra UNA sola mano.' : (c.step === 1 ? 'Muestra SOLO tu mano IZQUIERDA abierta.' : 'Ahora muestra SOLO tu mano DERECHA abierta.')); return; }
    const h = hands[0];
    const pts = isoPoints(h);
    const img = h.landmarks.map((p) => ({ x: p.x * h.aspect, y: p.y, z: 0 }));
    const angles = Object.values(handShape(pts, img, CV.GESTURE).angles);
    const open = Math.min(...angles) >= 105 && avg(angles) >= 125;
    if (!open) { c.since = null; c.samples = []; this.#paintCalib('Abre la mano y separa un poco los dedos.'); return; }
    (c.angles ??= []).push(Math.min(...angles));
    if (c.step === 2 && h.label === c.label1) { c.since = null; c.samples = []; this.#paintCalib('Esa parece la misma mano. Muestra la DERECHA.'); return; }
    c.since ??= t;
    c.samples.push(leftMeasures(h));
    const p = Math.min(1, (t - c.since) / 1500);
    this.#paintCalib(c.step === 1 ? 'Mantén la mano IZQUIERDA quieta…' : 'Mantén la mano DERECHA quieta…', p);
    if (p < 1) return;
    if (c.step === 1) {
      const neutral = neutralFrom(c.samples);
      if (Math.abs(neutral.roll0) > 35) { c.since = null; c.samples = []; this.#paintCalib('La mano está muy girada. Ponla recta, dedos hacia arriba.'); return; }
      Object.assign(c, { step: 2, since: null, samples: [], label1: h.label, neutral, deadline: t + 15000 });
      this.#paintCalib('Ahora muestra SOLO tu mano DERECHA abierta.');
      return;
    }
    const fingerExt = Math.round(Math.max(120, Math.min(160, avg(c.angles) - 12)));
    this.#calib = { inverted: c.label1 === 'Right', left: c.neutral, fingerExt, at: new Date().toISOString() };
    try { localStorage.setItem(CAL_KEY, JSON.stringify(this.#calib)); } catch { /* */ }
    this.#calibration = null;
    $('pg-calib').hidden = true;
    toast('Calibración de gestos guardada', 'ok');
  }

  // ---------------------------------------------------------------- envío
  #blockers() {
    const r = commonBlockers(SOURCE);
    if (!this.#camera.active) r.push('cámara apagada');
    if (this.#calibration) r.push('calibración en curso');
    else if (!this.#calib.at) r.push('falta calibrar');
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
  refreshTag() { paintState($('pg-mode'), this.#controller.state); }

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

  #onEvent(type, d) {
    if (type === 'state') {
      paintState($('pg-mode'), d.state);
      const on = d.state === STATES.ARMADO || d.state === STATES.ENVIANDO;
      $('pg-arm').setAttribute('aria-pressed', String(on));
      $('pg-local').setAttribute('aria-pressed', String(!on));
      if (d.reason) $('pg-status').textContent = d.reason;
      stateToast(d);
    } else if (type === 'intent') {
      const out = $('pg-cmd');
      if (d.phase === 'conflict') { out.textContent = 'Conflicto → Detener'; out.dataset.s = 'bad'; }
      else if (d.phase === 'stop') { out.textContent = 'Detener (ambos puños)'; out.dataset.s = 'bad'; }
      else if (d.phase === 'filtering' && d.command) { out.textContent = `${commandLabel(d.command)}…`; out.dataset.s = 'wait'; }
      else if (d.phase === 'stable') {
        out.textContent = d.active ? commandLabel(d.active) : d.latched ? 'Muestra un gesto neutral' : '—';
        out.dataset.s = d.active ? 'ok' : '';
      }
    } else if (type === 'request' || type === 'response') {
      describeEvent(type, d, $('pg-http'));
    } else if (type === 'log') {
      $('pg-status').textContent = d.msg;
    }
  }
}

const avg = (a) => a.reduce((s, x) => s + x, 0) / (a.length || 1);

function loadCalib() {
  try {
    const c = JSON.parse(localStorage.getItem(CAL_KEY) || 'null');
    if (c && typeof c.inverted === 'boolean' && Number.isFinite(c.left?.roll0) && Number.isFinite(c.left?.ratio0)
      && Number.isFinite(c.left?.depth0) && Number.isFinite(c.fingerExt)) return c;
  } catch { /* */ }
  return { inverted: CV.HANDEDNESS_INVERTED, left: null, at: null };
}
