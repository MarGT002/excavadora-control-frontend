import { CONFIG as VX } from '../voice/config.js';
import { AudioManager } from '../voice/audio-manager.js';
import { AiClient } from '../voice/ai-client.js';
import { CommandController, STATES } from '../voice/command-controller.js';
import { CommandServiceAdapter, catalogNames, commonBlockers, describeEvent } from './source-common.js';
import { commands } from '../core/command-service.js';
import { bus } from '../core/store.js';
import { session } from '../core/session.js';
import { vehicle } from '../core/vehicle.js';
import { toast } from '../ui/toast.js';
import { commandLabel } from '../utils/format.js';

/**
 * Fuente «Voz (IA)» de CONTROL: la práctica 5.3 integrada.
 * Reutiliza sin cambios audio-manager, ai-client y command-controller de la 5.3.
 * La IA solo PROPONE; cada propuesta necesita «Confirmar». DETENER va directo, sin IA.
 */
const $ = (id) => document.getElementById(id);
export const SOURCE = 'voz';
const PROVIDER_KEY = 'iot53.proveedor';
// Palabra clave: una orden solo se acepta si la frase la incluye («Eva, avanza»). DETENER no la necesita.
// «Eba» se acepta porque en español la b y la v suenan igual y la transcripción puede escribirla así.
export const PALABRA_CLAVE = 'Eva';
const VARIANTES_CLAVE = ['eva', 'eba'];
const sinAcentos = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
export const tienePalabraClave = (t) => sinAcentos(t).split(/[^a-z0-9ñ]+/).some((w) => VARIANTES_CLAVE.includes(w));
const micBloqueado = () => { try { return document.featurePolicy?.allowsFeature?.('microphone') === false; } catch { return false; } };
const TAG = {
  DESARMADO: ['idle', 'Local · simulación'], GRABANDO: ['running', 'Grabando'], INTERPRETANDO: ['running', 'Interpretando'],
  PROPUESTA: ['live', 'Confirma'], CONFIRMADO: ['done', 'Confirmado'], ERROR: ['error', 'Error · rearma']
};

export class VoicePanel {
  #audio = new AudioManager(VX.AUDIO);
  #ai = new AiClient({ base: VX.VOICE_BASE_URL, getToken: () => session.token });
  #controller;
  #gen = 0;
  #health = null;
  #wave = new Float32Array(512);

  constructor() {
    this.#controller = new CommandController({
      control: VX.CONTROL, stop: VX.STOP_COMMAND,
      sink: new CommandServiceAdapter(SOURCE, VX.ORIGEN),
      onEvent: (t, d) => this.#onEvent(t, d)
    });
    const sel = $('pv-provider');
    sel.replaceChildren(...VX.PROVIDERS.map((p) => new Option(p.nombre, p.id)));
    try { const s = localStorage.getItem(PROVIDER_KEY); if (s && VX.PROVIDERS.some((p) => p.id === s)) sel.value = s; } catch { /* */ }
    sel.addEventListener('change', () => { try { localStorage.setItem(PROVIDER_KEY, sel.value); } catch { /* */ } this.#controller.cancelar('Cambio de proveedor'); this.#paintHealth(); });
    $('pv-mic').addEventListener('click', () => (this.#audio.recording ? this.#finish() : this.#record()));
    $('pv-confirm').addEventListener('click', () => this.#confirm());
    $('pv-reject').addEventListener('click', () => this.#controller.cancelar('Propuesta descartada'));
    $('pv-local').addEventListener('click', () => this.#controller.desarmar('Modo local'));
    $('pv-arm').addEventListener('click', () => this.#toggleArm());
    $('pv-text-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const t = $('pv-text').value.trim();
      if (t) { this.#controller.grabando(); this.#interpret({ text: t }); }
    });
    this.#audio.onAutoStop = () => this.#finish();
    if (!AudioManager.supported()) { $('pv-mic').disabled = true; $('pv-status').textContent = 'Este navegador no permite grabar: usa el texto de prueba.'; }
    else if (micBloqueado()) $('pv-status').textContent = 'El sitio no permite usar el micrófono (Permissions-Policy del servidor): vuelve a publicar CONTROL.';
    this.#paintState(this.#controller.state);
    setInterval(() => this.#controller.tick(), 100);
    this.#drawWave();
  }

  get armed() { return this.#controller.armed; }
  get active() { return this.#controller.state !== STATES.DESARMADO || Boolean(this.#controller.pulse); }

  setCatalog() { this.#controller.setCatalog(catalogNames()); }
  emergency(reason) { this.#abort(); this.#controller.detener(reason); }
  fault(reason) { if (this.#controller.armed) this.#controller.fault(reason); }
  disarm(reason) { this.#controller.desarmar(reason); }
  stop(reason = 'Fuente desactivada') { this.#abort(); this.#controller.detener(reason); this.#controller.desarmar(reason); }

  /** Se llama al mostrar la fuente: consulta el servicio de IA. */
  async refresh() {
    try { this.#health = await this.#ai.health(); } catch (e) { this.#health = null; $('pv-status').textContent = `Servicio de IA no disponible: ${e.message}`; }
    this.#paintHealth();
  }

  #abort() {
    if (this.#audio.recording) this.#audio.cancel();
    this.#gen++;
    $('pv-mic').setAttribute('aria-pressed', 'false');
  }

  #blockers() {
    const r = [];
    if (!session.token) r.push('sin sesión');
    if (!vehicle.current) r.push('sin unidad');
    if (!catalogNames()?.length) r.push('sin catálogo');
    const p = this.#health?.proveedores?.[$('pv-provider').value];
    if (!this.#health) r.push('servicio de IA no disponible');
    else if (!p?.configurado) r.push('el proveedor no tiene clave en el servidor');
    return r;
  }

  async #record() {
    const b = this.#blockers();
    if (b.length) { toast(`No se puede grabar: ${b.join(', ')}`, 'warn', 5000); return; }
    this.#gen++;
    this.#controller.grabando();
    try {
      await this.#audio.start();
      $('pv-mic').setAttribute('aria-pressed', 'true');
      $('pv-status').textContent = 'Habla ahora… pulsa de nuevo para terminar (máx. 8 s)';
    } catch (e) {
      this.#controller.cancelar('No se pudo grabar');
      const msg = e.kind !== 'denied' ? e.message
        : micBloqueado() ? 'El sitio no permite usar el micrófono (Permissions-Policy del servidor): vuelve a publicar CONTROL.'
          : 'Permiso de micrófono denegado: actívalo en el candado de la barra de direcciones o usa el texto de prueba.';
      $('pv-status').textContent = msg;
      toast(msg, 'warn', 6000);
    }
  }

  async #finish() {
    if (!this.#audio.recording) return;
    $('pv-mic').setAttribute('aria-pressed', 'false');
    let r;
    try { r = await this.#audio.finish(); } catch (e) { this.#controller.cancelar(e.message); return; }
    if (r.durationMs < VX.AUDIO.MIN_MS || r.blob.size < 1000) { this.#controller.propuesta({ valido: false, motivo: 'audio demasiado corto', transcripcion: '' }); return; }
    if (r.silent) { this.#controller.propuesta({ valido: false, motivo: 'solo se detectó silencio', transcripcion: '' }); return; }
    await this.#interpret({ audio: r });
  }

  async #interpret({ audio, text }) {
    const b = this.#blockers();
    if (b.length) { this.#controller.cancelar(b.join(', ')); toast(`No se puede interpretar: ${b.join(', ')}`, 'warn'); return; }
    const gen = ++this.#gen;
    const provider = $('pv-provider').value;
    this.#controller.interpretando();
    $('pv-status').textContent = `Interpretando con ${provider === 'groq' ? 'Groq' : 'Gemini'}…`;
    try {
      let p = await this.#ai.interpret({ provider, vehicleId: vehicle.current.id, audio, text });
      if (gen !== this.#gen) return;
      // Palabra clave: sin «Eva» en lo que se dijo (o escribió) no se propone ningún movimiento; DETENER siempre pasa
      if (p?.valido && p.codigo !== VX.STOP_COMMAND && !tienePalabraClave(p.transcripcion || text)) {
        p = { ...p, valido: false, motivo: `falta la palabra clave «${PALABRA_CLAVE}» (di «${PALABRA_CLAVE}, avanza»)` };
      }
      $('pv-trans').textContent = p.transcripcion ? `«${p.transcripcion}»` : '(vacío)';
      $('pv-lat').textContent = `${p.latencia_ms} · ${p.ida_vuelta_ms} ms`;
      this.#controller.propuesta(p);
    } catch (e) {
      if (gen !== this.#gen) return;
      const msg = e.kind === 'quota' ? `cuota agotada (429): ${e.message}` : e.message;
      if (e.status === 413 || e.status === 415 || e.status === 422) this.#controller.propuesta({ valido: false, motivo: msg, transcripcion: '' });
      else this.#controller.fault(`IA: ${msg}`);
      $('pv-status').textContent = `La IA no pudo interpretar: ${msg}`;
    }
  }

  #confirm() {
    const id = Number($('pv-confirm').dataset.id);
    this.#controller.confirmar(id);
  }

  /** Se habilita sola cuando el servicio de IA está listo; envía según DEMO/REAL de CONTROL. Confirmar sigue siendo obligatorio. */
  tryArm() {
    if (this.#controller.armed || this.#controller.state === STATES.ERROR) return false;
    if (this.#blockersAll().length) return false;
    this.#controller.armar();
    return true;
  }

  #blockersAll() { return [...commonBlockers(SOURCE), ...this.#blockers()]; }

  /** Repinta la etiqueta de estado (p. ej. al cambiar DEMO/REAL). */
  refreshTag() { this.#paintState(this.#controller.state); }

  rearm() {
    if (this.#controller.armed) return;
    if (this.#controller.state === STATES.ERROR && !this.#blockersAll().length) { this.#controller.armar(); return; }
    this.tryArm();
  }

  #toggleArm() {
    if (this.#controller.armed) { this.#controller.desarmar('Envío deshabilitado'); return; }
    const b = [...commonBlockers(SOURCE), ...this.#blockers()];
    if (b.length) { toast(`No se puede habilitar el envío: ${b.join(', ')}`, 'warn', 5000); return; }
    this.#controller.armar();
  }

  #onEvent(type, d) {
    if (type === 'state') { this.#paintState(d.state); if (d.state === STATES.ERROR) { toast(`Voz: ${d.reason}`, 'error', 5000); bus.emit('source:fault', d.reason); } return; }
    if (type === 'armed') {
      $('pv-arm').setAttribute('aria-pressed', String(d.armed));
      $('pv-local').setAttribute('aria-pressed', String(!d.armed));
      this.#paintState(this.#controller.state);
      return;
    }
    if (type === 'proposal') {
      $('pv-prop').dataset.s = 'ready';
      $('pv-prop-cmd').textContent = `${commandLabel(d.codigo)}`;
      $('pv-prop-sub').textContent = `«${d.transcripcion}» · ${d.duracion_ms} ms · ${this.#controller.armed && commands.mode === 'REAL' ? 'se ENVIARÁ al carrito' : 'se simula (DEMO)'}`;
      $('pv-confirm').dataset.id = String(d.id);
      $('pv-confirm').disabled = false;
      $('pv-reject').disabled = false;
      $('pv-status').textContent = 'Revisa la propuesta y confirma o descarta.';
      return;
    }
    if (type === 'rejected' || type === 'invalidated') {
      $('pv-prop').dataset.s = type === 'rejected' ? 'bad' : 'idle';
      $('pv-prop-cmd').textContent = type === 'rejected' ? 'Sin orden' : '—';
      $('pv-prop-sub').textContent = type === 'rejected' ? `Rechazada: ${d.motivo}` : `Invalidada: ${d.reason}`;
      $('pv-confirm').disabled = true;
      $('pv-reject').disabled = true;
      return;
    }
    if (type === 'request' || type === 'response') describeEvent(type, d, $('pv-http'));
  }

  #paintState(state) {
    const tag = $('pv-mode');
    const [s, txt] = state === STATES.DESARMADO ? (this.#controller.armed ? ['done', `Lista · ${commands.mode}`] : ['idle', 'Preparando']) : (TAG[state] ?? ['idle', state]);
    tag.dataset.s = s;
    tag.textContent = txt;
    $('pv-mic').dataset.busy = String(state === STATES.INTERPRETANDO);
    if (state === STATES.CONFIRMADO) { $('pv-prop').dataset.s = 'sent'; $('pv-confirm').disabled = true; $('pv-reject').disabled = true; }
  }

  #paintHealth() {
    const p = this.#health?.proveedores?.[$('pv-provider').value];
    const chip = $('pv-ia');
    chip.dataset.s = p?.configurado ? 'ok' : 'bad';
    chip.textContent = p?.configurado ? (p.modelo || 'IA lista') : this.#health ? 'Sin clave' : 'Sin servicio';
  }

  #drawWave() {
    const c = $('pv-wave');
    const g = c.getContext('2d');
    const draw = () => {
      if (!c.isConnected) return;
      if (!c.closest('[hidden]')) {
        const w = c.clientWidth; const h = c.clientHeight;
        if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
        g.clearRect(0, 0, w, h);
        g.strokeStyle = this.#audio.recording ? '#ef4444' : 'rgba(148,163,184,.6)';
        g.lineWidth = 2;
        g.beginPath();
        const has = this.#audio.recording && this.#audio.waveform(this.#wave);
        for (let i = 0; i < 96; i++) {
          const v = has ? this.#wave[Math.floor((i / 96) * this.#wave.length)] : 0;
          const x = (i / 95) * w; const y = h / 2 + v * h * 0.9;
          if (i) g.lineTo(x, y); else g.moveTo(x, y);
        }
        g.stroke();
        if (this.#audio.recording) $('pv-time').textContent = `${(this.#audio.elapsedMs / 1000).toFixed(1)} s`;
      }
      requestAnimationFrame(draw);
    };
    requestAnimationFrame(draw);
  }
}
