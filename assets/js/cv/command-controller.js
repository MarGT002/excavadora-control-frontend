/**
 * Controlador de comandos: filtro temporal, arbitraje y seguridad. SIN DOM y SIN red:
 * envía a través de un adaptador (`sink.send(nombre)`), así se reutiliza en CONTROL con su propio cliente REST.
 *
 * Estados
 *   DESARMADO  cámara apagada; no interpreta.
 *   LOCAL      interpreta gestos y SIMULA los comandos (predeterminado al encender la cámara).
 *   ARMADO     envío real habilitado de forma explícita.
 *   ENVIANDO   ARMADO con una solicitud HTTP en curso.
 *   ERROR      fallo de WSS/HTTP/red: se desarmó; requiere rearme manual.
 *
 * Reglas
 *   - Un gesto se convierte en comando solo si se sostiene STABLE_MS (TOGGLE_STABLE_MS para ENCENDER/LUCES/BOCINA).
 *   - Se envía por TRANSICIÓN estable (nunca por fotograma) y se bloquean duplicados; REPEAT_MS opcional.
 *   - Un solo movimiento activo. Desplazamiento (mano izquierda) + mecanismo (derecha) a la vez = conflicto -> DETENER.
 *   - Cambio de dirección -> DETENER y después la nueva orden.
 *   - Pérdida de la mano que controla o gesto ambiguo durante LOST_MS -> DETENER.
 *   - Ambos puños o botón DETENER -> DETENER inmediato (sin filtro).
 *   - Tras un DETENER de seguridad no se reanuda solo: hay que mostrar un gesto neutral visible (enclavamiento).
 *   - DETENER invalida lo pendiente; las respuestas tardías se ignoran.
 *   - Aceptado por HTTP ≠ ejecutado: el controlador nunca declara movimiento físico.
 */
export const STATES = Object.freeze({
  DESARMADO: 'DESARMADO', LOCAL: 'LOCAL', ARMADO: 'ARMADO', ENVIANDO: 'ENVIANDO', ERROR: 'ERROR'
});

export class CommandController {
  #cfg; #map; #toggles; #stopName; #sink; #now; #emit;
  #state = STATES.DESARMADO;
  #available = null;          // Set de nombres del catálogo (null = aún sin catálogo)
  #gen = 0;                   // cambia con cada DETENER: invalida respuestas tardías
  #seq = 0;
  #busy = 0;
  #pending = null;
  #active = null;             // { name, side }
  #lastSentAt = 0;
  #latched = false;           // enclavamiento tras DETENER de seguridad
  #cand = { key: null, since: 0, desired: null };
  #lostSince = null;
  #toggleFired = null;
  #lastFrame = 0;

  /**
   * @param {object} o
   * @param {object} o.control   CONFIG.CONTROL
   * @param {object} o.gestureMap  CONFIG.GESTURE_MAP
   * @param {string[]} o.toggles CONFIG.TOGGLE_COMMANDS
   * @param {string} o.stop      CONFIG.STOP_COMMAND
   * @param {{send:(name:string, opts?:object)=>Promise<{status:number, body:any}>}} o.sink  adaptador de envío real
   * @param {() => number} [o.now]
   * @param {(type:string, data:object) => void} [o.onEvent]
   */
  constructor({ control, gestureMap, toggles, stop, sink, now = () => performance.now(), onEvent = () => {} }) {
    this.#cfg = control;
    this.#map = gestureMap;
    this.#toggles = new Set(toggles);
    this.#stopName = stop;
    this.#sink = sink;
    this.#now = now;
    this.#emit = onEvent;
  }

  get state() { return this.#state; }
  get armed() { return this.#state === STATES.ARMADO || this.#state === STATES.ENVIANDO; }
  get active() { return this.#active ? { ...this.#active } : null; }
  get latched() { return this.#latched; }

  setCatalog(names) { this.#available = names ? new Set(names) : null; }

  /** Comando del catálogo para un gesto, o null si no está mapeado / no existe en el catálogo. */
  commandFor(gesture) {
    const name = this.#map[gesture];
    if (!name) return null;
    return !this.#available || this.#available.has(name) ? name : null;
  }

  // ---------------------------------------------------------------- ciclo de vida
  iniciar() {
    if (this.#state === STATES.DESARMADO) this.#setState(STATES.LOCAL, 'Cámara activa: modo local (simulación)');
    this.#lastFrame = this.#now();
  }

  /** Rearme manual explícito. Quien llama valida antes API, WSS, sesión, catálogo y unidad. */
  armar() {
    if (this.#state === STATES.DESARMADO) throw new Error('Inicia la cámara antes de habilitar el envío');
    this.#gen++;
    this.#pending = null;
    this.#active = null;
    this.#latched = true;               // primero un gesto neutral visible
    this.#cand = { key: null, since: 0, desired: null };
    this.#setState(STATES.ARMADO, 'Envío habilitado. Muestra un gesto neutral para comenzar.');
  }

  desarmar(reason = 'Envío deshabilitado') {
    if (!this.armed) return;
    if (this.#active) this.#sendStop('desarme');
    this.#setState(STATES.LOCAL, reason);
  }

  /** DETENER prioritario (botón / teclado). Envía si está armado, desarma y exige rearme manual. */
  detener(reason = 'DETENER manual') {
    const wasArmed = this.armed;
    this.#sendStop(reason);
    this.#latched = true;
    if (wasArmed) this.#setState(STATES.LOCAL, `${reason}: envío deshabilitado, rearma manualmente`);
  }

  /** Fallo de WSS/HTTP/red: desarma, invalida lo pendiente y SOLICITA DETENER si hay canal. */
  fault(reason, { tryStop = true } = {}) {
    const wasArmed = this.armed;
    this.#gen++;
    this.#pending = null;
    const hadMovement = Boolean(this.#active);
    this.#active = null;
    this.#latched = true;
    if (this.#state === STATES.DESARMADO) return;
    this.#setState(STATES.ERROR, reason);
    if (wasArmed && tryStop) {
      const seq = ++this.#seq;
      this.#emit('request', { seq, name: this.#stopName, simulated: false, reason: `seguridad tras fallo${hadMovement ? ' (había movimiento)' : ''}` });
      const t0 = this.#now();
      this.#sink.send(this.#stopName, { keepalive: true }).then(
        (r) => this.#emit('response', { seq, name: this.#stopName, status: r.status, ok: r.status >= 200 && r.status < 300, ms: Math.round(this.#now() - t0), afterFault: true }),
        (e) => this.#emit('response', { seq, name: this.#stopName, status: Number.isInteger(e?.status) ? e.status : 0, ok: false, error: e?.message || String(e), ms: Math.round(this.#now() - t0), afterFault: true }));
    }
  }

  /** Cámara cerrada / página oculta. */
  apagar(reason = 'Cámara cerrada') {
    if (this.#active || this.armed) this.#sendStop(reason);
    this.#active = null;
    this.#latched = true;
    this.#setState(STATES.DESARMADO, reason);
  }

  // ---------------------------------------------------------------- entrada por fotograma
  /**
   * @param {{t:number, hands:Array<{side:'left'|'right', gesture:string, kind:string}>}} frame
   */
  actualizar({ t, hands }) {
    if (this.#state === STATES.DESARMADO || this.#state === STATES.ERROR) return null;
    this.#lastFrame = t;
    const left = hands.find((h) => h.side === 'left') || null;
    const right = hands.find((h) => h.side === 'right') || null;

    // 1) Emergencia: ambos puños, sin filtro temporal
    if (left?.kind === 'fist' && right?.kind === 'fist') {
      if (this.#active || !this.#latched) this.#sendStop('ambos puños');
      this.#latched = true;
      this.#cand = { key: 'EMERGENCIA', since: t, desired: { type: 'stop' } };
      return this.#intent('stop', null, 'AMBOS_PUNOS');
    }

    // 2) Intención deseada
    const lMove = left?.kind === 'move' ? this.commandFor(left.gesture) : null;
    const rMove = right?.kind === 'move' ? this.commandFor(right.gesture) : null;
    const rToggle = right?.kind === 'toggle' ? this.commandFor(right.gesture) : null;
    let desired;
    if (lMove && rMove) desired = { type: 'conflict' };
    else if (lMove) desired = { type: 'move', name: lMove, side: 'left', gesture: left.gesture };
    else if (rMove) desired = { type: 'move', name: rMove, side: 'right', gesture: right.gesture };
    else if (rToggle) desired = { type: 'toggle', name: rToggle, side: 'right', gesture: right.gesture };
    else if (left?.kind === 'ambiguous' || right?.kind === 'ambiguous') desired = { type: 'ambiguous' };
    else if (left || right) desired = { type: 'neutral' };
    else desired = { type: 'none' };

    // 3) Conflicto: un solo movimiento activo -> DETENER de inmediato
    if (desired.type === 'conflict') {
      if (this.#active) this.#sendStop('conflicto: desplazamiento y mecanismo a la vez');
      this.#latched = true;
      this.#resetCandidate(t, 'CONFLICTO', desired);
      return this.#intent('conflict', null, 'CONFLICTO');
    }

    // 4) Pérdida / ambigüedad de la mano que controla el movimiento activo
    if (this.#active) {
      const ctrl = this.#active.side === 'left' ? left : right;
      const lost = !ctrl || ctrl.kind === 'ambiguous';
      if (lost) {
        this.#lostSince ??= t;
        if (t - this.#lostSince >= this.#cfg.LOST_MS) {
          this.#sendStop(!ctrl ? 'pérdida de seguimiento' : 'gesto ambiguo');
          this.#latched = true;
          this.#lostSince = null;
        }
      } else {
        this.#lostSince = null;
      }
    } else {
      this.#lostSince = null;
    }

    // 5) Filtro temporal
    const key = desired.type === 'move' || desired.type === 'toggle' ? `${desired.type}:${desired.name}` : desired.type;
    if (key !== this.#cand.key) this.#resetCandidate(t, key, desired);
    const need = desired.type === 'toggle' ? this.#cfg.TOGGLE_STABLE_MS : this.#cfg.STABLE_MS;
    const stable = t - this.#cand.since >= need;
    if (!stable) return this.#intent('filtering', desired.name ?? null, desired.gesture ?? desired.type);
    if (desired.type !== 'toggle') this.#toggleFired = null;     // un disparo por gesto sostenido

    // 6) Acción por transición estable
    switch (desired.type) {
      case 'neutral':
        if (this.#active) this.#sendStop('gesto neutral');
        if (this.#latched) { this.#latched = false; this.#emit('log', { level: 'info', msg: 'Gesto neutral: listo para recibir gestos' }); }
        break;
      case 'move':
        if (this.#latched) break;
        if (this.#active?.name === desired.name) {
          if (this.#cfg.REPEAT_MS > 0 && t - this.#lastSentAt >= this.#cfg.REPEAT_MS) this.#enqueue(desired.name, 'mantener');
          break;
        }
        if (this.#active) this.#sendStop(`cambio de dirección a ${desired.name}`);
        this.#active = { name: desired.name, side: desired.side };
        this.#enqueue(desired.name, desired.gesture);
        break;
      case 'toggle':
        if (this.#latched || this.#active || this.#toggleFired === desired.name) break;
        this.#toggleFired = desired.name;
        this.#enqueue(desired.name, desired.gesture);
        break;
      default:            // ambiguo / sin manos sin movimiento activo: nada que enviar
        break;
    }
    return this.#intent('stable', desired.name ?? null, desired.gesture ?? desired.type);
  }

  /** Vigilancia: sin fotogramas procesados con un movimiento activo -> DETENER. Llamar cada ~100 ms. */
  tick(now = this.#now()) {
    if (this.#active && now - this.#lastFrame >= this.#cfg.WATCHDOG_MS) {
      this.#sendStop('sin fotogramas (vigilancia)');
      this.#latched = true;
    }
  }

  // ---------------------------------------------------------------- envío
  #resetCandidate(t, key, desired) { this.#cand = { key, since: t, desired }; }

  #intent(phase, name, gesture) {
    const r = { phase, command: name, gesture, active: this.#active?.name ?? null, latched: this.#latched, state: this.#state };
    this.#emit('intent', r);
    return r;
  }

  #enqueue(name, why) {
    this.#pending = { name, why };
    this.#pump();
  }

  #pump() {
    if (this.#busy > 0 || !this.#pending) return;
    const { name, why } = this.#pending;
    this.#pending = null;
    this.#dispatch(name, why);
  }

  #sendStop(why) {
    this.#gen++;                  // invalida pendientes y respuestas tardías
    this.#pending = null;
    this.#active = null;
    this.#dispatch(this.#stopName, why);
  }

  #dispatch(name, why) {
    const seq = ++this.#seq;
    const gen = this.#gen;
    this.#lastSentAt = this.#now();
    if (!this.armed) {             // LOCAL: simulación, no hay red
      this.#emit('request', { seq, name, why, simulated: true });
      this.#emit('response', { seq, name, simulated: true, ok: true, status: null, ms: 0 });
      return;
    }
    this.#busy++;
    this.#setState(STATES.ENVIANDO);
    this.#emit('request', { seq, name, why, simulated: false });
    const t0 = this.#now();
    const isStop = name === this.#stopName;
    this.#sink.send(name, { keepalive: isStop }).then((r) => {
      const ok = r.status >= 200 && r.status < 300;
      const late = gen !== this.#gen && !isStop;
      this.#emit('response', { seq, name, status: r.status, ok, late, body: r.body, ms: Math.round(this.#now() - t0) });
      this.#done();
      if (!ok && !late) this.fault(`HTTP ${r.status} en ${name}${r.body?.detail ? `: ${r.body.detail}` : ''}`);
    }, (e) => {
      const late = gen !== this.#gen && !isStop;
      const status = Number.isInteger(e?.status) ? e.status : 0;          // ApiError trae el HTTP (p. ej. 409)
      this.#emit('response', { seq, name, status, ok: false, late, error: e?.message || String(e), ms: Math.round(this.#now() - t0) });
      this.#done();
      if (!late) this.fault(`${status ? `HTTP ${status} en ` : ''}${name}: ${e?.message || 'sin respuesta'}`, { tryStop: !isStop });
    });
  }

  #done() {
    this.#busy = Math.max(0, this.#busy - 1);
    if (this.#busy === 0 && this.#state === STATES.ENVIANDO) this.#setState(STATES.ARMADO);
    if (this.armed) this.#pump(); else this.#pending = null;
  }

  #setState(s, reason = '') {
    if (s === this.#state && !reason) return;
    const prev = this.#state;
    this.#state = s;
    this.#emit('state', { state: s, prev, reason });
  }
}
