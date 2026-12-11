import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TWIN_CONFIG } from '../assets/js/twin/twin-config.js';
import { TwinMotion } from '../assets/js/twin/twin-motion.js';
import { TwinSync, MODES } from '../assets/js/twin/twin-sync.js';

const C = TWIN_CONFIG.MOTION;
const D = Math.PI / 180;
const run = (m, a, b) => { for (let t = a; t <= b; t += 16) m.step(t); };
const mk = () => { const m = new TwinMotion(C); m.step(0); return m; };

test('pose inicial: brazo en reposo y dentro de sus límites', () => {
  const s = mk().state;
  assert.ok(Math.abs(s.boom / D - C.BOOM_REST_DEG) < 1e-6);
  assert.ok(C.BOOM_MIN_DEG <= C.BOOM_REST_DEG && C.BOOM_REST_DEG <= C.BOOM_MAX_DEG);
});

test('AVANZAR: v = (vR+vL)/2 durante 1 s y se detiene por plazo', () => {
  const m = mk();
  m.command('AVANZAR', 0);
  m.step(16);
  assert.equal(m.state.vL, C.SPEED_M_S);
  assert.equal(m.state.vR, C.SPEED_M_S);
  run(m, 32, 2000);
  assert.ok(Math.abs(m.state.z - C.SPEED_M_S) < 0.002, `z=${m.state.z}`);
  assert.equal(m.state.v, 0);
  assert.deepEqual(m.state.active, []);
});

test('GIRAR_IZQUIERDA: orugas en sentidos opuestos, ω = (vR−vL)/separación, sin traslación', () => {
  const m = mk();
  m.command('GIRAR_IZQUIERDA', 0, 1000);
  m.step(16);
  assert.ok(m.state.vR > 0 && m.state.vL < 0);
  assert.ok(Math.abs(m.state.w - (m.state.vR - m.state.vL) / C.TRACK_GAUGE_M) < 1e-12);
  run(m, 32, 1100);
  assert.ok(Math.abs(m.state.heading / D - C.TURN_DEG_S) < 1.5, `heading ${m.state.heading / D}`);
  assert.ok(Math.abs(m.state.x) < 1e-9 && Math.abs(m.state.z) < 1e-9);
});

test('cabina (código 7/8) gira solo la plataforma', () => {
  const m = mk();
  m.command('CERRAR_PALA', 0, 500);
  run(m, 16, 700);
  assert.ok(m.state.cabin < 0);
  assert.equal(m.state.heading, 0);
});

test('brazo cíclico: BAJAR baja hasta el mínimo y vuelve a subir al máximo', () => {
  const m = mk();
  m.command('BAJAR_BRAZO', 0, 3000);
  const seen = [];
  for (let t = 16; t <= 3000; t += 16) { m.step(t); seen.push(m.state.boom / D); }
  assert.ok(seen[10] < C.BOOM_REST_DEG, 'primero baja');
  const min = Math.min(...seen);
  const max = Math.max(...seen);
  assert.ok(Math.abs(min - C.BOOM_MIN_DEG) < 0.5, `min ${min}`);
  assert.ok(max > C.BOOM_MAX_DEG - 0.5, `max ${max}`);
  assert.ok(seen.indexOf(min) < seen.indexOf(max));
  assert.ok(seen.every((a) => a >= C.BOOM_MIN_DEG - 1e-6 && a <= C.BOOM_MAX_DEG + 1e-6), 'nunca sale de sus límites (no atraviesa el suelo)');
});

test('duración autorizada: no se prolonga más de MAX_MS aunque no llegue STOP', () => {
  const m = mk();
  m.command('AVANZAR', 0, 60000);
  run(m, 16, C.MAX_MS + 200);
  assert.deepEqual(m.state.active, []);
});

test('DETENER libera todas las salidas al instante', () => {
  const m = mk();
  m.command('AVANZAR', 0); m.command('SUBIR_BRAZO', 0);
  run(m, 16, 300);
  m.command('DETENER', 300);
  const z = m.state.z;
  run(m, 316, 900);
  assert.equal(m.state.z, z);
  assert.deepEqual(m.state.active, []);
});

test('delta acotado: una pausa larga no produce un salto', () => {
  const m = mk();
  m.command('AVANZAR', 0, 3000);
  m.step(16);
  m.step(2500);                      // la pestaña estuvo en pausa 2.5 s
  assert.ok(m.state.z < C.SPEED_M_S * 0.2);
});

// ------------------------------------------------------------------ sincronización
const ev = (o) => ({ tipo: 'movimiento', id_vehiculo: 4, origen: 'WEB', timestamp: '2026-12-11T10:00:00.000Z', ...o });

test('REAL: solo eventos WSS válidos mueven el modelo; código manda sobre el nombre', () => {
  const s = new TwinSync(TWIN_CONFIG, { mode: MODES.REAL, vehicleId: 4 });
  assert.equal(s.local('AVANZAR', 0), false, 'en REAL un clic local no mueve el gemelo');
  const r = s.wss(ev({ comando: 'X', codigo: 8 }), 0);
  assert.deepEqual(r, { ok: true, name: 'CERRAR_PALA' });
});

test('filtra tipo, vehículo y código desconocido', () => {
  const s = new TwinSync(TWIN_CONFIG, { mode: MODES.REAL, vehicleId: 4 });
  assert.equal(s.wss({ tipo: 'estado' }, 0).reason, 'tipo');
  assert.equal(s.wss(ev({ id_vehiculo: 9, codigo: 1 }), 0).reason, 'vehiculo');
  assert.equal(s.wss(ev({ comando: 'VOLAR', codigo: 99 }), 0).reason, 'codigo');
});

test('ignora duplicados y eventos obsoletos; DETENER tardío sí se aplica', () => {
  const s = new TwinSync(TWIN_CONFIG, { mode: MODES.REAL, vehicleId: 4 });
  const a = ev({ codigo: 1, timestamp: '2026-12-11T10:00:01.000Z' });
  assert.equal(s.wss(a, 0).ok, true);
  assert.equal(s.wss({ ...a }, 10).reason, 'duplicado');
  assert.equal(s.wss(ev({ codigo: 2, timestamp: '2026-12-11T10:00:00.500Z' }), 20).reason, 'obsoleto');
  assert.equal(s.wss(ev({ tipo: 'movimiento', codigo: 9, timestamp: '2026-12-11T10:00:00.400Z' }), 30).ok, true);
  assert.deepEqual(s.motion.step(40).active, []);
});

test('DEMO aislado: los movimientos WSS no mueven el modelo, pero un STOP real sí lo detiene', () => {
  const s = new TwinSync(TWIN_CONFIG, { mode: MODES.DEMO, vehicleId: 4 });
  assert.equal(s.local('AVANZAR', 0), true);
  assert.equal(s.wss(ev({ codigo: 3 }), 10).reason, 'demo');
  s.motion.step(20);
  assert.deepEqual(s.state.active, ['AVANZAR']);
  s.wss(ev({ codigo: 9, timestamp: '2026-12-11T10:00:02.000Z' }), 30);
  assert.deepEqual(s.motion.step(40).active, []);
});

test('desconexión: detiene, marca pose desconocida y no reproduce nada al reconectar', () => {
  const s = new TwinSync(TWIN_CONFIG, { mode: MODES.REAL, vehicleId: 4 });
  s.connection(true);
  s.wss(ev({ codigo: 1 }), 0);
  s.connection(false);
  assert.equal(s.poseUnknown, true);
  assert.deepEqual(s.motion.step(10).active, []);
  s.connection(true);
  assert.deepEqual(s.motion.step(20).active, []);
  s.reset();
  assert.equal(s.poseUnknown, false);
});

test('cambiar de modo detiene el modelo', () => {
  const s = new TwinSync(TWIN_CONFIG, { mode: MODES.DEMO });
  s.local('AVANZAR', 0);
  s.setMode(MODES.REAL);
  assert.deepEqual(s.motion.step(10).active, []);
});

test('DEMO (código 13): rutina del carrito y regreso a la pose original', () => {
  const m = mk();
  const s0 = { ...m.state };
  m.command('DEMO', 0);
  const seen = new Set();
  let maxZ = 0;
  for (let t = 16; t <= 12000; t += 16) { m.step(t); m.state.active.forEach((n) => seen.add(n)); maxZ = Math.max(maxZ, m.state.z); }
  assert.deepEqual([...seen], C.DEMO_SEQUENCE.map(([n]) => n), 'mismo orden que la rutina');
  assert.ok(maxZ > 0.05 && maxZ < 0.08, `avanza 5–8 cm (${maxZ})`);
  for (const k of ['x', 'z', 'heading', 'cabin', 'boom']) assert.ok(Math.abs(m.state[k] - s0[k]) < 0.004, `${k} regresa`);
  assert.equal(m.state.demo, false);
  assert.equal(m.state.lights, false);
});

test('DETENER corta la DEMO', () => {
  const m = mk();
  m.command('DEMO', 0);
  run(m, 16, 500);
  m.command('DETENER', 500);
  m.step(520);
  assert.equal(m.state.demo, false);
  assert.deepEqual(m.state.active, []);
});
