/**
 * Motor del gemelo digital — SIN DOM y SIN three.js: convierte los eventos WSS en el estado del modelo 3D.
 * Se reutiliza igual en la página /3d/ y en la vista 3D de MONITOREO (CONTROL).
 *
 * Replica la lógica del firmware (excavadora_completo.ino):
 *   - Cada orden activa su salida durante duracion_ms (si el evento no la trae: 1000 ms; ENCENDER 1000, DEMO 1500).
 *   - Repetir la misma orden reinicia su tiempo. Varias salidas pueden estar activas a la vez.
 *   - DETENER libera todas las salidas al instante.
 *   - Un evento de dispositivo desconectado no mueve nada.
 * Lo que el modelo NO sabe: si el vehículo real se movió de verdad (no tiene sensores de posición).
 *
 *   const twin = new TwinEngine(CONFIG.TWIN, CONFIG.CODES);
 *   twin.apply({ tipo: 'movimiento', comando: 'AVANZAR', codigo: 1 }, performance.now());
 *   twin.step(now);   // cada cuadro
 *   twin.state        // { x, z, heading, cabin, boom, lights, power, horn, demo, active: [...] }
 */
const MOVES = Object.freeze(['AVANZAR', 'RETROCEDER', 'GIRAR_IZQUIERDA', 'GIRAR_DERECHA', 'SUBIR_BRAZO', 'BAJAR_BRAZO', 'ABRIR_PALA', 'CERRAR_PALA']);
const PULSES = Object.freeze(['ENCENDER', 'LUCES', 'BOCINA', 'DEMO']);
export const TWIN_EVENTS = Object.freeze(['movimiento', 'demo_movimiento', 'detener']);

const deg = (d) => (d * Math.PI) / 180;

export class TwinEngine {
  #cfg; #codes;
  #until = new Map();          // nombre -> fin del pulso (ms)
  #last = null;
  #demoUntil = 0;
  #hornUntil = 0;

  constructor(cfg, codes) {
    this.#cfg = cfg;
    this.#codes = codes;
    this.state = TwinEngine.initial();
    this.onChange = () => {};
  }

  static initial() {
    return { x: 0, z: 0, heading: 0, cabin: 0, boom: deg(10), lights: false, power: false, horn: false, demo: false, demoT: 0, active: [] };
  }

  /** Nombre del comando de un evento: primero por código (como el firmware), después por nombre. */
  nameOf(ev) {
    const byCode = this.#codes[Number(ev?.codigo)];
    if (byCode) return byCode;
    const n = typeof ev?.comando === 'string' ? ev.comando.toUpperCase() : '';
    return [...MOVES, ...PULSES, 'DETENER'].includes(n) ? n : null;
  }

  /**
   * Aplica un evento WSS (o uno simulado). Devuelve el nombre aplicado o null si se ignoró.
   * @param {{tipo:string, comando?:string, codigo?:number, duracion_ms?:number}} ev
   */
  apply(ev, now) {
    if (!ev || !TWIN_EVENTS.includes(ev.tipo)) return null;
    const name = ev.tipo === 'detener' ? 'DETENER' : this.nameOf(ev);
    if (!name) return null;
    if (name === 'DETENER') {
      this.stopAll();
      return name;
    }
    const ms = Number.isInteger(ev.duracion_ms) && ev.duracion_ms > 0 ? ev.duracion_ms
      : (this.#cfg.DEFAULT_MS_BY[name] ?? this.#cfg.DEFAULT_MS);
    if (MOVES.includes(name)) {
      this.#until.set(name, now + ms);
    } else if (name === 'LUCES') {
      this.state.lights = !this.state.lights;         // el botón del carrito alterna las luces
    } else if (name === 'ENCENDER') {
      this.state.power = !this.state.power;           // botón de encendido: alterna
    } else if (name === 'BOCINA') {
      this.#hornUntil = now + Math.max(ms, this.#cfg.HORN_MS);
    } else if (name === 'DEMO') {
      this.#demoUntil = now + 4000;                   // representación visual de la demo propia del carrito
    }
    this.#emit();
    return name;
  }

  stopAll() {
    this.#until.clear();
    this.#demoUntil = 0;
    this.#emit();
  }

  /** Avanza la simulación hasta `now`. */
  step(now) {
    const dt = this.#last === null ? 0 : Math.min(0.1, Math.max(0, (now - this.#last) / 1000));
    this.#last = now;
    const c = this.#cfg;
    const s = this.state;
    let changed = false;
    for (const [name, until] of this.#until) {
      if (now >= until) { this.#until.delete(name); changed = true; }
    }
    const on = (n) => this.#until.has(n);
    const drive = (on('AVANZAR') ? 1 : 0) - (on('RETROCEDER') ? 1 : 0);
    const turn = (on('GIRAR_IZQUIERDA') ? 1 : 0) - (on('GIRAR_DERECHA') ? 1 : 0);
    const cabin = (on('ABRIR_PALA') ? 1 : 0) - (on('CERRAR_PALA') ? 1 : 0);
    const boom = (on('SUBIR_BRAZO') ? 1 : 0) - (on('BAJAR_BRAZO') ? 1 : 0);
    if (turn) s.heading = wrap(s.heading + turn * deg(c.TURN_DEG_S) * dt);
    if (drive) {
      s.x = clamp(s.x + Math.sin(s.heading) * drive * c.SPEED * dt, -c.ARENA, c.ARENA);
      s.z = clamp(s.z + Math.cos(s.heading) * drive * c.SPEED * dt, -c.ARENA, c.ARENA);
    }
    if (cabin) s.cabin = wrap(s.cabin + cabin * deg(c.CABIN_DEG_S) * dt);
    if (boom) s.boom = clamp(s.boom + boom * deg(c.BOOM_DEG_S) * dt, deg(c.BOOM_MIN_DEG), deg(c.BOOM_MAX_DEG));
    const horn = now < this.#hornUntil;
    const demo = now < this.#demoUntil;
    if (horn !== s.horn || demo !== s.demo) changed = true;
    s.horn = horn;
    s.demo = demo;
    s.demoT = demo ? 1 - (this.#demoUntil - now) / 4000 : 0;
    const active = [...this.#until.keys()];
    if (active.join() !== s.active.join()) changed = true;
    s.active = active;
    if (changed) this.#emit();
    return s;
  }

  /** Vuelve al origen (no afecta al vehículo real). */
  reset() {
    this.#until.clear();
    this.#demoUntil = 0;
    this.#hornUntil = 0;
    this.state = TwinEngine.initial();
    this.#emit();
  }

  #emit() { this.onChange(this.state); }
}

function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }
function wrap(a) { const t = Math.PI * 2; return ((a + Math.PI) % t + t) % t - Math.PI; }
