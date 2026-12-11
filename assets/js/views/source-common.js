import { commands } from '../core/command-service.js';
import { catalog } from '../core/catalog.js';
import { vehicle } from '../core/vehicle.js';
import { appState, bus } from '../core/store.js';
import { toast } from '../ui/toast.js';
import { commandLabel } from '../utils/format.js';

/**
 * Piezas comunes de las fuentes «Gestos (5.1)» y «Teléfono (5.2)» dentro de CONTROL.
 * Los controladores de cada práctica envían a través de un adaptador {send(nombre)} sobre el
 * CommandService de CONTROL: así no se duplican contratos, rutas, catálogo ni la trazabilidad WSS.
 */
export class CommandServiceAdapter {
  #source; #origen;
  constructor(source, origen) { this.#source = source; this.#origen = origen; }
  send(name) { return commands.request(name, { source: this.#source, origen: this.#origen }); }
}

/** Nombres activos del catálogo de la unidad (null mientras no carga). */
export const catalogNames = () => (catalog.loaded ? catalog.names : null);

/** Motivos comunes que impiden habilitar el envío real. */
export function commonBlockers(source) {
  const r = [];
  if (!vehicle.current) r.push('sin unidad');
  if (!catalog.loaded) r.push('catálogo no disponible');
  if (appState.wsStatus !== 'ONLINE') r.push('WSS no está en línea');
  if (appState.demoRunning) r.push('DEMO en curso');
  if (commands.owner !== source) r.push('otra fuente de control está en uso');
  if (commands.mode !== 'REAL') r.push('CONTROL está en DEMO (habilita REAL primero)');
  return r;
}

const STATE_TAG = {
  DESARMADO: ['idle', 'Apagado'], LOCAL: ['live', 'Local · simulación'], ARMADO: ['done', 'Envío real'],
  ENVIANDO: ['running', 'Enviando…'], ERROR: ['error', 'Error · rearma']
};
export function paintState(tag, state) {
  const [s, txt] = STATE_TAG[state] ?? ['idle', state];
  tag.dataset.s = s;
  tag.textContent = txt;
}

/** Texto de la última solicitud/respuesta (el CommandService ya publica la traza para el resto de la app). */
export function describeEvent(type, d, out) {
  if (type === 'request') {
    if (d.simulated) bus.emit('cmd:local', { name: d.name });       // modo local de la fuente -> gemelo 3D (DEMO)
    out.textContent = d.simulated ? `${commandLabel(d.name)} · simulado` : `${commandLabel(d.name)} · enviando…`;
    out.dataset.s = d.simulated ? 'sim' : 'wait';
  } else if (type === 'response') {
    if (d.simulated || d.late) return;
    out.textContent = d.ok ? `${commandLabel(d.name)} · aceptado (${d.ms} ms)` : `${commandLabel(d.name)} · ${d.status ? `HTTP ${d.status}` : (d.error || 'sin respuesta')}`;
    out.dataset.s = d.ok ? 'ok' : 'bad';
  }
}

export function stateToast(d) {
  if (d.state === 'ERROR') toast(`Envío deshabilitado: ${d.reason}`, 'error', 5000);
  else if (d.state === 'ARMADO' && d.reason) toast(d.reason, 'ok', 4000);
}
