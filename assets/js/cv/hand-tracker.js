import { CONFIG } from './config.js';

/**
 * MediaPipe Hand Landmarker en modo VIDEO (numHands: 2).
 *  - Carga asíncrona del paquete @mediapipe/tasks-vision (versión fijada), su WASM y el modelo oficial.
 *  - Intenta GPU y, si falla, CPU.
 *  - Ciclo con requestAnimationFrame; solo infiere cuando hay un fotograma NUEVO (currentTime cambia)
 *    y con marca de tiempo monotónica creciente; limita los FPS de inferencia.
 *  - Dibuja los 21 puntos y sus conexiones respetando el espejo de la vista.
 */
const MP = CONFIG.MEDIAPIPE;

/** Conexiones estándar de la mano (las mismas que HandLandmarker.HAND_CONNECTIONS). */
export const HAND_CONNECTIONS = Object.freeze([
  [0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [0, 17], [17, 18], [18, 19], [19, 20]
]);

export class HandTracker {
  #landmarker = null;
  #connections = HAND_CONNECTIONS;
  #raf = 0;
  #lastVideoTime = -1;
  #lastTs = 0;
  #lastInfer = 0;
  #fpsWindow = [];
  delegate = null;

  get ready() { return Boolean(this.#landmarker); }

  async load() {
    if (this.#landmarker) return;
    let vision;
    try {
      vision = await import(/* @vite-ignore */ MP.BUNDLE_URL);
    } catch {
      throw new Error(`No se pudo descargar MediaPipe ${MP.VERSION}. Revisa tu conexión.`);
    }
    const { FilesetResolver, HandLandmarker } = vision;
    const fileset = await FilesetResolver.forVisionTasks(MP.WASM_BASE);
    const options = (delegate) => ({
      baseOptions: { modelAssetPath: MP.MODEL_URL, delegate },
      runningMode: 'VIDEO',
      numHands: MP.NUM_HANDS,
      minHandDetectionConfidence: MP.MIN_DETECTION,
      minHandPresenceConfidence: MP.MIN_PRESENCE,
      minTrackingConfidence: MP.MIN_TRACKING
    });
    try {
      this.#landmarker = await HandLandmarker.createFromOptions(fileset, options('GPU'));
      this.delegate = 'GPU';
    } catch {
      try {
        this.#landmarker = await HandLandmarker.createFromOptions(fileset, options('CPU'));
        this.delegate = 'CPU';
      } catch (e) {
        throw new Error(`No se pudo cargar el modelo de manos: ${e?.message || e}`);
      }
    }
    this.#connections = HandLandmarker.HAND_CONNECTIONS.map((c) => [c.start, c.end]);
  }

  /**
   * @param {HTMLVideoElement} video
   * @param {(r:{hands:Array, t:number, fps:number}) => void} onResult  una vez por fotograma nuevo procesado
   */
  start(video, onResult) {
    this.stop();
    const minGap = 1000 / MP.MAX_FPS;
    const loop = () => {
      this.#raf = requestAnimationFrame(loop);
      if (!this.#landmarker || video.readyState < 2) return;
      const now = performance.now();
      if (video.currentTime === this.#lastVideoTime || now - this.#lastInfer < minGap) return;   // sin duplicados
      this.#lastVideoTime = video.currentTime;
      this.#lastInfer = now;
      const ts = Math.max(now, this.#lastTs + 1);                                                // monotónico
      this.#lastTs = ts;
      let res;
      try {
        res = this.#landmarker.detectForVideo(video, ts);
      } catch (e) {
        this.onError?.(e);
        return;
      }
      this.#fpsWindow.push(now);
      while (this.#fpsWindow.length && now - this.#fpsWindow[0] > 1000) this.#fpsWindow.shift();
      const hands = (res.landmarks || []).map((lm, i) => {
        const cat = (res.handedness || res.handednesses || [])[i]?.[0];
        return { landmarks: lm, world: res.worldLandmarks?.[i] ?? null, label: cat?.categoryName ?? '', labelScore: cat?.score ?? 0 };
      });
      onResult({ hands, t: now, fps: this.#fpsWindow.length });
    };
    this.#raf = requestAnimationFrame(loop);
  }

  stop() {
    cancelAnimationFrame(this.#raf);
    this.#raf = 0;
    this.#lastVideoTime = -1;
  }

  close() {
    this.stop();
    try { this.#landmarker?.close(); } catch { /* ya cerrado */ }
    this.#landmarker = null;
  }

  /**
   * Dibuja manos sobre el canvas (mismo tamaño que el video). Con espejo, x' = 1 - x para coincidir con el video volteado
   * por CSS; el texto se dibuja sin voltear para que se pueda leer.
   * @param {Array<{landmarks, side, gesture?}>} hands
   */
  draw(ctx, hands, { mirror = true, colors = {} } = {}) {
    const { width: W, height: H } = ctx.canvas;
    ctx.clearRect(0, 0, W, H);
    const X = (p) => (mirror ? 1 - p.x : p.x) * W;
    const Y = (p) => p.y * H;
    const r = Math.max(3, Math.round(Math.min(W, H) / 150));
    for (const h of hands) {
      const color = colors[h.side] || '#e5e7eb';
      const lm = h.landmarks;
      ctx.lineWidth = Math.max(2, r * 0.8);
      ctx.strokeStyle = color;
      ctx.globalAlpha = 0.9;
      ctx.beginPath();
      for (const [a, b] of this.#connections) { ctx.moveTo(X(lm[a]), Y(lm[a])); ctx.lineTo(X(lm[b]), Y(lm[b])); }
      ctx.stroke();
      ctx.globalAlpha = 1;
      lm.forEach((p, i) => {
        ctx.beginPath();
        ctx.arc(X(p), Y(p), i === 0 || i === 9 ? r * 1.5 : r, 0, Math.PI * 2);
        ctx.fillStyle = i === 0 || i === 9 ? '#ffffff' : color;
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = 'rgba(0,0,0,.55)';
        ctx.stroke();
      });
      // Etiqueta junto a la muñeca (texto plano en canvas)
      const label = `${h.side === 'left' ? 'IZQUIERDA' : h.side === 'right' ? 'DERECHA' : '¿?'}${h.gesture ? ` · ${h.gesture}` : ''}`;
      const fs = Math.max(12, Math.round(H / 32));
      ctx.font = `600 ${fs}px "JetBrains Mono", monospace`;
      const tx = Math.min(Math.max(8, X(lm[0]) - ctx.measureText(label).width / 2), W - ctx.measureText(label).width - 8);
      const ty = Math.min(H - 8, Y(lm[0]) + fs * 1.8);
      ctx.fillStyle = 'rgba(10,8,30,.75)';
      ctx.fillRect(tx - 6, ty - fs, ctx.measureText(label).width + 12, fs * 1.4);
      ctx.fillStyle = color;
      ctx.fillText(label, tx, ty);
    }
  }
}
