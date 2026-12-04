/**
 * Cámara: permiso explícito, vinculación del MediaStream al <video> y liberación de los tracks.
 * El video nunca sale del navegador (no se graba ni se transmite).
 */
export class Camera {
  #video;
  #stream = null;

  constructor(video) { this.#video = video; }

  get active() { return Boolean(this.#stream); }
  get video() { return this.#video; }

  static supported() {
    return Boolean(window.isSecureContext && navigator.mediaDevices?.getUserMedia);
  }

  /** @returns {Promise<{width:number,height:number}>} tamaño real del video */
  async start({ width, height } = {}) {
    if (this.#stream) return this.size();
    if (!window.isSecureContext) throw new Error('La cámara requiere HTTPS o localhost (contexto seguro).');
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('Este navegador no permite usar la cámara.');
    let stream;
    try {
      // Requisito de la práctica: video:true, audio:false (la resolución ideal es solo una preferencia)
      stream = await navigator.mediaDevices.getUserMedia({
        video: width ? { width: { ideal: width }, height: { ideal: height }, facingMode: 'user' } : true,
        audio: false
      });
    } catch (e) {
      throw new Error(Camera.#explain(e));
    }
    this.#stream = stream;
    this.#video.srcObject = stream;
    this.#video.muted = true;
    this.#video.playsInline = true;
    await new Promise((resolve, reject) => {
      if (this.#video.readyState >= 1 && this.#video.videoWidth) { resolve(); return; }
      const t = setTimeout(() => reject(new Error('La cámara no entregó video a tiempo.')), 8000);
      this.#video.addEventListener('loadedmetadata', () => { clearTimeout(t); resolve(); }, { once: true });
    });
    await this.#video.play();
    // Si el usuario revoca el permiso o desconecta la cámara, el track termina
    stream.getVideoTracks().forEach((tr) => tr.addEventListener('ended', () => this.onEnded?.()));
    return this.size();
  }

  size() { return { width: this.#video.videoWidth, height: this.#video.videoHeight }; }

  stop() {
    this.#stream?.getTracks().forEach((t) => t.stop());
    this.#stream = null;
    this.#video.pause();
    this.#video.srcObject = null;
  }

  static #explain(e) {
    switch (e?.name) {
      case 'NotAllowedError': return 'Permiso de cámara denegado. Habilítalo en el candado de la barra de direcciones.';
      case 'NotFoundError': return 'No se encontró ninguna cámara.';
      case 'NotReadableError': return 'La cámara está en uso por otra aplicación.';
      case 'OverconstrainedError': return 'La cámara no admite la resolución solicitada.';
      default: return `No se pudo abrir la cámara (${e?.name || 'error'}).`;
    }
  }
}
