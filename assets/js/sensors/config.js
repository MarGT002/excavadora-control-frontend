/**
 * Configuración del control con SENSORES DEL TELÉFONO (práctica 5.2) dentro de CONTROL.
 * Los módulos de esta carpeta son los mismos de la práctica 5.2; aquí solo vive su configuración.
 */
export const CONFIG = Object.freeze({
  ORIGEN: 'WEB_SENSORES',
  SENSORS: Object.freeze({
    STALE_MS: 400,               // sin muestras nuevas en este tiempo -> datos obsoletos (DETENER)
    SMOOTHING: 0.25,             // filtro paso-bajo de la orientación (1 = sin filtrar)
    GRAVITY_LPF: 0.9,            // estimación de gravedad cuando acceleration es null
    GRAVITY_TOLERANCE: 1.5       // |g| debe estar a ±1.5 m/s² de 9.81 para confiar en la estimación
  }),

  // Inclinaciones relativas al neutro calibrado (grados). Zona muerta inicial de la práctica: 10° orugas, 15° cabina.
  ORIENTATION: Object.freeze({
    TRACK_DEADZONE_DEG: 10,      // avance/retroceso y giro de orugas
    TRACK_ENTER_DEG: 14,         // histéresis: entra a 14°, sale al volver a la zona muerta
    CABIN_DEADZONE_DEG: 15,      // giro de cabina (alpha)
    CABIN_ENTER_DEG: 20,
    DOMINANCE: 1.4,              // un eje debe superar al otro 1.4 veces (normalizado); si no, conflicto -> DETENER
    INVERT_PITCH: false,         // validar con el teléfono real
    INVERT_ROLL: false,
    INVERT_YAW: false,
    MAX_BETA_ABS: 80             // cerca de 90° beta/gamma se vuelven inestables (bloqueo de cardán) -> datos inválidos
  }),

  SHAKE: Object.freeze({
    THRESHOLD: 5,                // m/s² en el eje vertical del mundo
    BRAKE_RATIO: 0.6,            // el frenado debe llegar al 60 % del umbral con signo contrario
    WINDOW_MIN_MS: 100,          // el frenado debe ocurrir entre 100 y 300 ms después del inicio
    WINDOW_MAX_MS: 300,
    LOCKOUT_MS: 800,             // bloqueo después de reconocer una sacudida (no cuenta el rebote)
    PULSE_MS: 500                // pulso simulado: el comando y 500 ms después DETENER
  }),

  CONTROL: Object.freeze({
    STABLE_MS: 250,              // estabilidad antes de convertir una inclinación en comando
    WATCHDOG_MS: 500,            // sin muestras de sensor con movimiento activo -> DETENER
    REPEAT_MS: 600               // carrito físico: el ESP8266 mantiene cada orden ~1 s, se reafirma cada 0.6 s
  }),

  /**
   * Gestos -> comandos del catálogo (nombres EXACTOS de la tabla comandos). Si un nombre no existe en el catálogo
   * de la unidad, el gesto queda deshabilitado y se informa (no se inventan códigos).
   */
  GESTURE_MAP: Object.freeze({
    INCLINAR_ADELANTE: 'AVANZAR',
    INCLINAR_ATRAS: 'RETROCEDER',
    INCLINAR_IZQUIERDA: 'GIRAR_IZQUIERDA',     // giro de orugas
    INCLINAR_DERECHA: 'GIRAR_DERECHA',
    // Giro de CABINA: en el catálogo se llaman ABRIR_PALA (7) y CERRAR_PALA (8), pero el firmware los conecta
    // a la rotación de la cabina del juguete (teclas Q y E del control remoto: «Rotación a la izquierda/derecha»).
    ROTAR_IZQUIERDA: 'ABRIR_PALA',
    ROTAR_DERECHA: 'CERRAR_PALA',
    SACUDIR_ARRIBA: 'SUBIR_BRAZO',              // la práctica dice "subir pala": en el catálogo es el brazo que la levanta
    SACUDIR_ABAJO: 'BAJAR_BRAZO'
  }),
  // Botones táctiles para los mecanismos restantes del catálogo (la cabina ya se gira con alpha)
  TOUCH_HOLD: Object.freeze([]),
  TOUCH_TOGGLE: Object.freeze(['ENCENDER', 'LUCES', 'BOCINA']),
  STOP_COMMAND: 'DETENER'
});

