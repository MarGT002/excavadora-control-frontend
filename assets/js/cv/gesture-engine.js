/**
 * Motor de gestos PURO (sin DOM, sin red, sin estado global): recibe los 21 landmarks de UNA mano,
 * su lateralidad ya corregida, la configuración y el gesto anterior (para la histéresis), y devuelve un gesto candidato.
 * Se puede reutilizar tal cual en la aplicación CONTROL.
 *
 * Landmarks de MediaPipe Hand Landmarker:
 *   0 muñeca · 1–4 pulgar (CMC, MCP, IP, punta) · 5–8 índice (MCP, PIP, DIP, punta) · 9–12 medio
 *   13–16 anular · 17–20 meñique
 *
 * Geometría empleada
 *   - Vector 0→9 (muñeca → MCP del medio): eje de la palma. Su inclinación da el desplazamiento (mano izquierda):
 *       roll  = inclinación lateral en el plano de la cámara (positivo = hacia la derecha de la persona)
 *       pitch = inclinación hacia la cámara (positivo = dedos hacia la cámara / "empujar")
 *   - Ángulo interior en la PIP (MCP–PIP–punta): ~180° dedo extendido, <120° doblado.
 *   - Pulgar: ángulo en la IP (2–3–4) y distancia punta-pulgar(4) → MCP medio(9) normalizada por la palma.
 *   - Pinza: distancia 4–8 dividida entre la longitud de la palma 0–9 (independiente de la distancia a la cámara).
 * Se usan las coordenadas "world" (metros, 3D) cuando existen; si no, las normalizadas corregidas por la relación de aspecto.
 */

export const LM = Object.freeze({
  WRIST: 0, THUMB_CMC: 1, THUMB_MCP: 2, THUMB_IP: 3, THUMB_TIP: 4,
  INDEX_MCP: 5, INDEX_PIP: 6, INDEX_DIP: 7, INDEX_TIP: 8,
  MIDDLE_MCP: 9, MIDDLE_PIP: 10, MIDDLE_DIP: 11, MIDDLE_TIP: 12,
  RING_MCP: 13, RING_PIP: 14, RING_DIP: 15, RING_TIP: 16,
  PINKY_MCP: 17, PINKY_PIP: 18, PINKY_DIP: 19, PINKY_TIP: 20
});

const FINGERS = Object.freeze({
  index: [5, 6, 8], middle: [9, 10, 12], ring: [13, 14, 16], pinky: [17, 18, 20]
});

/** Gestos que reconoce el motor y su tipo. */
export const GESTURES = Object.freeze({
  IZQ_ADELANTE: 'move', IZQ_ATRAS: 'move', IZQ_INCLINA_IZQ: 'move', IZQ_INCLINA_DER: 'move', IZQ_NEUTRO: 'neutral',
  DER_INDICE: 'move', DER_V: 'move', DER_L: 'move', DER_PINZA: 'move',
  DER_PULGAR_ARRIBA: 'toggle', DER_TRES: 'toggle', DER_SHAKA: 'toggle', DER_ABIERTA: 'neutral',
  PUNO: 'fist', AMBIGUO: 'ambiguous'
});

// ---------------------------------------------------------------- vectores
export const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: (a.z ?? 0) - (b.z ?? 0) });
export const norm = (v) => Math.hypot(v.x, v.y, v.z);
export const dist = (a, b) => norm(sub(a, b));
const DEG = 180 / Math.PI;

/** Ángulo interior en b (grados) formado por a-b-c. 180 = recto. */
export function angleAt(a, b, c) {
  const u = sub(a, b);
  const v = sub(c, b);
  const d = norm(u) * norm(v);
  if (!d) return 0;
  return Math.acos(Math.max(-1, Math.min(1, (u.x * v.x + u.y * v.y + u.z * v.z) / d))) * DEG;
}

/** Puntos isotrópicos: world (metros) si hay; si no, normalizados escalados por el aspecto (x·w/h, z·w/h). */
export function isoPoints(hand) {
  if (Array.isArray(hand.world) && hand.world.length === 21) return hand.world;
  const k = hand.aspect || 1;
  return hand.landmarks.map((p) => ({ x: p.x * k, y: p.y, z: (p.z ?? 0) * k }));
}

export function validHand(hand) {
  return Boolean(hand && Array.isArray(hand.landmarks) && hand.landmarks.length === 21
    && hand.landmarks.every((p) => p && Number.isFinite(p.x) && Number.isFinite(p.y))
    && (hand.side === 'left' || hand.side === 'right'));
}

/** Estado de cada dedo: true extendido · false doblado · null indeciso. Más métricas de pulgar y pinza. */
export function handShape(pts, img, cfg) {
  const palm = dist(pts[0], pts[9]) || 1e-6;
  const fingers = {};
  const angles = {};
  for (const [name, [mcp, pip, tip]] of Object.entries(FINGERS)) {
    // Ángulo 3D (world) y 2D (imagen): el 3D es ruidoso en profundidad y el 2D se acorta si el dedo apunta
    // a la cámara; un dedo se considera extendido si CUALQUIERA de los dos lo ve recto.
    const a3 = angleAt(pts[mcp], pts[pip], pts[tip]);
    const a2 = angleAt(img[mcp], img[pip], img[tip]);
    const a = Math.max(a3, a2);
    const farther = dist(pts[0], pts[tip]) > dist(pts[0], pts[pip]) * 1.05;
    angles[name] = Math.round(a);
    fingers[name] = a >= cfg.FINGER_EXTENDED_DEG && farther ? true
      : (a3 <= cfg.FINGER_FOLDED_DEG || !farther) ? false : null;      // doblado: solo con el ángulo 3D
  }
  const thumbAngle = Math.max(angleAt(pts[2], pts[3], pts[4]), angleAt(img[2], img[3], img[4]));
  const thumbOut = thumbAngle >= cfg.THUMB_EXTENDED_DEG && dist(pts[4], pts[9]) / palm >= cfg.THUMB_OUT_RATIO;
  // "Pulgar arriba" en la IMAGEN (y crece hacia abajo): punta por encima de su MCP y dirección casi vertical
  const ti = sub(img[4], img[2]);
  const thumbUp = thumbOut && ti.y < 0 && Math.abs(ti.y) > 1.5 * Math.abs(ti.x);
  return {
    fingers, angles, thumbOut, thumbUp,
    thumbAngle: Math.round(thumbAngle),
    // Pinza: se toma la menor entre 3D y 2D (la profundidad de MediaPipe es ruidosa y a veces separa las puntas)
    pinch: Math.min(dist(pts[4], pts[8]) / palm, dist(img[4], img[8]) / (dist(img[0], img[9]) || 1e-6)),
    palm
  };
}

/**
 * Medidas CRUDAS de la mano izquierda (sin calibrar):
 *  - roll:  ángulo del vector 0→9 en la IMAGEN (giro tipo volante). Positivo = hacia la derecha de la persona.
 *  - ratio: largo 0→9 / ancho de palma 5→17, ambos en la imagen. Al inclinar la mano hacia la cámara o hacia atrás
 *           el 0→9 se ve más corto (escorzo) y el ancho casi no cambia: ratio/ratio0 = cos(inclinación).
 *           Girar como volante no cambia ninguno de los dos, por eso los ejes no se mezclan.
 *  - depth: profundidad relativa de 9 respecto a 0 (negativo = dedos hacia la cámara). Solo se usa su SIGNO
 *           respecto al neutro, porque la profundidad estimada es ruidosa en magnitud.
 */
export function leftMeasures(hand) {
  const k = hand.aspect || 1;
  const L = hand.landmarks;
  const P = (i) => ({ x: L[i].x * k, y: L[i].y, z: (L[i].z ?? 0) * k });
  const v = sub(P(9), P(0));
  const len2d = Math.hypot(v.x, v.y);
  const width2d = Math.hypot((L[5].x - L[17].x) * k, L[5].y - L[17].y) || 1e-6;
  const roll = Math.atan2(-v.x, -v.y) * DEG;              // la imagen NO está espejada
  let depth = v.z / (norm(v) || 1e-6);
  if (Array.isArray(hand.world) && hand.world.length === 21) {
    const w = sub(hand.world[9], hand.world[0]);
    depth = (depth + w.z / (norm(w) || 1e-6)) / 2;        // promedio de las dos estimaciones de profundidad
  }
  return { roll, ratio: len2d / width2d, depth };
}

/** Neutro calibrado a partir de varias medidas con la mano izquierda abierta y recta. */
export function neutralFrom(samples) {
  const avg = (k) => samples.reduce((s, x) => s + x[k], 0) / (samples.length || 1);
  // ratio: percentil alto (la mano recta es la que se ve más larga; descarta fotogramas inclinados)
  const ratios = samples.map((x) => x.ratio).sort((a, b) => a - b);
  const ratio0 = ratios[Math.floor((ratios.length - 1) * 0.8)] ?? 1.25;
  return { roll0: avg('roll'), ratio0, depth0: avg('depth') };
}

export const DEFAULT_NEUTRAL = Object.freeze({ roll0: 0, ratio0: 1.25, depth0: 0 });

/** Inclinación respecto al neutro: roll (volante) y pitch (adelante + / atrás −), en grados. */
export function tilt(hand, cfg, cal = DEFAULT_NEUTRAL) {
  const m = leftMeasures(hand);
  let roll = m.roll - (cal.roll0 ?? 0);
  if (roll > 180) roll -= 360;
  if (roll < -180) roll += 360;
  const mag = Math.acos(Math.max(0, Math.min(1, m.ratio / (cal.ratio0 || DEFAULT_NEUTRAL.ratio0)))) * DEG;
  let pitch = (m.depth - (cal.depth0 ?? 0) <= 0 ? 1 : -1) * mag;       // dedos hacia la cámara = adelante
  if (cfg.INVERT_ROLL) roll = -roll;
  if (cfg.INVERT_PITCH) pitch = -pitch;
  return { roll, pitch, ratio: m.ratio };
}

const clamp01 = (n) => Math.max(0, Math.min(1, n));
const result = (side, gesture, score, metrics) => ({ side, gesture, kind: GESTURES[gesture], score: Math.round(score * 100) / 100, metrics });

/**
 * @param {{side:'left'|'right', landmarks:Array, world?:Array, aspect?:number}} hand  lateralidad ya corregida
 * @param {object} cfg        CONFIG.GESTURE (umbrales)
 * @param {object} calib      { left: { roll0, ratio0, depth0 } }  neutro calibrado (neutralFrom)
 * @param {string|null} prev  gesto anterior de esa mano (histéresis)
 * @returns {{side, gesture, kind, score, metrics}}  score = puntuación HEURÍSTICA (no es la confianza del modelo)
 */
export function classifyHand(hand, cfg, calib = {}, prev = null) {
  if (!validHand(hand)) return result(hand?.side ?? 'left', 'AMBIGUO', 0, { motivo: 'landmarks inválidos' });
  const pts = isoPoints(hand);
  const img = hand.landmarks.map((p) => ({ x: p.x * (hand.aspect || 1), y: p.y, z: 0 }));
  const s = handShape(pts, img, cfg);
  const f = s.fingers;
  const ext = ['index', 'middle', 'ring', 'pinky'].filter((k) => f[k] === true).length;
  const fold = ['index', 'middle', 'ring', 'pinky'].filter((k) => f[k] === false).length;
  const base = { dedos: f, angulos: s.angles, pulgar: s.thumbOut, pinza: Math.round(s.pinch * 100) / 100 };

  if (fold === 4 && !s.thumbOut) return result(hand.side, 'PUNO', 1, base);

  return hand.side === 'left'
    ? classifyLeft(hand, s, ext, cfg, calib.left || DEFAULT_NEUTRAL, prev, base)
    : classifyRight(hand.side, s, ext, fold, cfg, prev, base);
}

function classifyLeft(hand, s, ext, cfg, cal, prev, base) {
  const side = hand.side;
  // Al inclinar la mano algunos dedos quedan "indecisos": basta con que no haya más de uno claramente doblado
  const folded = ['index', 'middle', 'ring', 'pinky'].filter((k) => s.fingers[k] === false).length;
  if (folded > 1) return result(side, 'AMBIGUO', 0.2, { ...base, motivo: 'mano izquierda no está abierta' });
  const t = tilt(hand, cfg, cal);
  let { roll, pitch } = t;
  // Umbrales por eje: el giro (volante) usa ángulos más pequeños que adelante/atrás
  const T = {
    roll: { dead: cfg.ROLL_DEADZONE_DEG, enter: cfg.ROLL_ENTER_DEG, exit: cfg.ROLL_EXIT_DEG },
    pitch: { dead: cfg.TILT_DEADZONE_DEG, enter: cfg.TILT_ENTER_DEG, exit: cfg.TILT_EXIT_DEG }
  };
  if (Math.abs(roll) < T.roll.dead) roll = 0;                 // zona muerta
  if (Math.abs(pitch) < T.pitch.dead) pitch = 0;
  const m = { ...base, roll: Math.round(roll), pitch: Math.round(pitch) };

  const axisOf = (g) => (g === 'IZQ_ADELANTE' || g === 'IZQ_ATRAS' ? 'pitch' : g === 'IZQ_INCLINA_IZQ' || g === 'IZQ_INCLINA_DER' ? 'roll' : null);
  const gestureFor = (axis, v) => (axis === 'pitch' ? (v > 0 ? 'IZQ_ADELANTE' : 'IZQ_ATRAS') : (v > 0 ? 'IZQ_INCLINA_DER' : 'IZQ_INCLINA_IZQ'));
  const val = { roll, pitch };
  const prevAxis = axisOf(prev);
  const thr = (axis) => (axis === prevAxis ? T[axis].exit : T[axis].enter);           // histéresis
  const over = { roll: Math.abs(roll) >= thr('roll'), pitch: Math.abs(pitch) >= thr('pitch') };
  const score = (axis) => clamp01((Math.abs(val[axis]) - T[axis].dead) / (T[axis].enter - T[axis].dead));

  // Mantener el eje activo mientras siga por encima de su umbral de salida (evita parpadeo)
  if (prevAxis && over[prevAxis]) {
    const g = gestureFor(prevAxis, val[prevAxis]);
    if (g === prev) return result(side, g, score(prevAxis), m);
  }
  if (!over.roll && !over.pitch) {
    return result(side, 'IZQ_NEUTRO', 1 - Math.max(Math.abs(roll) / T.roll.enter, Math.abs(pitch) / T.pitch.enter, 0), m);
  }
  let axis = over.roll ? 'roll' : 'pitch';
  if (over.roll && over.pitch) {
    // Ambos ejes activos: se compara cuánto supera cada uno su propio umbral. El giro tiene ventaja porque al girar
    // la mano casi siempre se acorta un poco la palma (falso adelante/atrás), y no al revés.
    const r = (Math.abs(roll) / T.roll.enter) * cfg.ROLL_PRIORITY;
    const p = Math.abs(pitch) / T.pitch.enter;
    if (Math.abs(r - p) < cfg.TILT_MARGIN_RATIO) return result(side, 'AMBIGUO', 0.3, { ...m, motivo: 'dos inclinaciones a la vez' });
    axis = r > p ? 'roll' : 'pitch';
  }
  return result(side, gestureFor(axis, val[axis]), score(axis), m);
}

function classifyRight(side, s, ext, fold, cfg, prev, base) {
  const f = s.fingers;
  const pinchThr = prev === 'DER_PINZA' ? cfg.PINCH_OPEN_RATIO : cfg.PINCH_CLOSE_RATIO;     // histéresis de pinza
  // "OK": índice tocando al pulgar y los otros tres arriba. Flexible: en el OK el anular y el meñique suelen
  // quedar algo curvos (indecisos), así que basta con que ninguno esté doblado y al menos uno esté recto,
  // o que uno esté doblado pero los otros dos rectos. Un puño (tres doblados) nunca cuenta como OK.
  const otros = [f.middle, f.ring, f.pinky];
  const arriba = otros.filter((v) => v === true).length;
  const abajo = otros.filter((v) => v === false).length;
  const tresArriba = abajo === 0 ? arriba >= 1 : abajo === 1 && arriba === 2;
  if (s.pinch < pinchThr && tresArriba) {
    return result(side, 'DER_PINZA', clamp01(1 - s.pinch / pinchThr), base);
  }
  if (fold === 4) {
    if (s.thumbUp) return result(side, 'DER_PULGAR_ARRIBA', 0.9, base);
    return result(side, 'AMBIGUO', 0.3, { ...base, motivo: 'puño con pulgar de lado' });
  }
  if (ext === 4) return result(side, 'DER_ABIERTA', 1, base);
  const is = (i, m, r, p) => f.index === i && f.middle === m && f.ring === r && f.pinky === p;
  if (is(true, false, false, false)) {
    if (s.thumbOut && s.pinch >= cfg.L_OPEN_RATIO) return result(side, 'DER_L', clamp01(s.pinch / (cfg.L_OPEN_RATIO * 1.4)), base);
    if (!s.thumbOut) return result(side, 'DER_INDICE', 0.9, base);
    return result(side, 'AMBIGUO', 0.4, { ...base, motivo: 'índice con pulgar a medias' });
  }
  if (is(true, true, false, false)) return result(side, 'DER_V', 0.9, base);
  // Tres dedos (índice, medio, anular). Al doblar el meñique el anular casi nunca queda recto (van unidos por tendones),
  // así que basta con que el anular esté claramente más estirado que el meñique.
  const A = s.angles;
  const ringUp = f.ring === true || (f.ring === null && A.ring >= cfg.FINGER_FOLDED_DEG + 15);
  const pinkyDown = f.pinky === false || (f.pinky === null && A.pinky <= A.ring - cfg.THREE_GAP_DEG);
  if (f.index === true && f.middle === true && ringUp && pinkyDown) return result(side, 'DER_TRES', 0.9, base);
  // Variante 🤟 (índice + meñique, con o sin pulgar; medio y anular doblados): también es LUCES
  if (f.index === true && f.pinky === true && f.middle !== true && f.ring !== true && (f.middle === false || f.ring === false)) {
    return result(side, 'DER_TRES', 0.85, base);
  }
  if (is(false, false, false, true) && s.thumbOut) return result(side, 'DER_SHAKA', 0.9, base);
  return result(side, 'AMBIGUO', 0.2, { ...base, motivo: 'combinación de dedos no reconocida' });
}

/** Lateralidad real de la persona a partir de la etiqueta de MediaPipe. */
export function realSide(label, inverted) {
  const l = String(label || '').toLowerCase();
  if (l !== 'left' && l !== 'right') return null;
  return inverted ? (l === 'left' ? 'right' : 'left') : l;
}
