/**
 * MONITOREO · Consola WSS: muestra en vivo cada evento que el servidor publica por el canal WSS
 * de la unidad (y los cambios de estado de la conexión), como un monitor serie.
 * Solo lectura: no envía nada. Conserva las últimas 200 líneas.
 */
import { bus } from '../core/store.js';

const MAX = 200;
const $ = (id) => document.getElementById(id);
const SKIP = new Set(['tipo', 'timestamp', 'id_vehiculo', 'idVehiculo']);
const STATUS_TXT = {
  CONNECTING: 'Conectando al canal WSS…', ONLINE: 'Conectado al canal WSS', RECONNECTING: 'Conexión perdida: reintentando…',
  OFFLINE: 'Sin conexión WSS', IDLE: 'Canal WSS inactivo (sin unidad o sin sesión)'
};
const STATUS_TAG = { ONLINE: ['ok', 'En línea'], CONNECTING: ['warn', 'Conectando'], RECONNECTING: ['warn', 'Reconectando'], OFFLINE: ['bad', 'Sin conexión'], IDLE: ['idle', 'Inactivo'] };

const hhmmss = (d) => d.toLocaleTimeString('es-MX', { hour12: false }) + '.' + String(d.getMilliseconds()).padStart(3, '0');

export class WsConsole {
  #paused = false;
  #count = 0;

  constructor() {
    if (!$('wss-log')) return;
    bus.on('ws:message', (m) => this.#event(m));
    bus.on('ws:status', (s) => this.#status(s));
    $('wss-pause').addEventListener('click', () => {
      this.#paused = !this.#paused;
      $('wss-pause').setAttribute('aria-pressed', String(this.#paused));
      $('wss-pause').innerHTML = this.#paused ? '<i class="bi bi-play-fill" aria-hidden="true"></i>' : '<i class="bi bi-pause-fill" aria-hidden="true"></i>';
      this.#line('sys', this.#paused ? 'Consola en pausa' : 'Consola reanudada');
    });
    $('wss-clear').addEventListener('click', () => { $('wss-log').textContent = ''; this.#count = 0; this.#setCount(); });
  }

  #status(s) {
    const [k, txt] = STATUS_TAG[s] ?? ['idle', s];
    const tag = $('wss-status'); tag.dataset.s = k; tag.textContent = txt;
    this.#line(s === 'ONLINE' ? 'ok' : s === 'IDLE' ? 'sys' : 'warn', STATUS_TXT[s] ?? s, true);
  }

  #event(m) {
    if (!m || typeof m !== 'object') return;
    const extra = Object.entries(m).filter(([k, v]) => !SKIP.has(k) && v !== null && v !== undefined && v !== '' && typeof v !== 'object')
      .map(([k, v]) => `${k}=${v}`).join(' · ');
    const t = m.timestamp ? new Date(m.timestamp) : new Date();
    const kind = m.tipo === 'detener' || m.comando === 'DETENER' ? 'stop' : m.tipo === 'dispositivo' ? (m.conectado ? 'ok' : 'warn') : 'evt';
    if (!this.#paused) { this.#count++; this.#setCount(); }
    this.#line(kind, `${m.tipo ?? 'evento'}${extra ? '  ' + extra : ''}`, false, Number.isNaN(t.getTime()) ? new Date() : t);
  }

  #line(kind, text, force = false, when = new Date()) {
    if (this.#paused && !force) return;
    const log = $('wss-log');
    const li = document.createElement('li');
    li.dataset.k = kind;
    const time = document.createElement('time'); time.textContent = hhmmss(when);
    li.append(time, document.createTextNode(' ' + text));
    const atBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 24;
    log.append(li);
    while (log.children.length > MAX) log.firstElementChild.remove();
    if (atBottom) log.scrollTop = log.scrollHeight;
  }

  #setCount() { $('wss-count').textContent = `${this.#count} eventos`; }
}
