/**
 * Configuración del gemelo digital 3D dentro de MONITOREO.
 * Copia de la del repositorio practica-5-4-3d-iot (twin-engine.js y excavator-3d.js son los mismos archivos).
 */
export const TWIN_CONFIG = Object.freeze({
  /**
   * Comportamiento del gemelo. Replica el firmware (excavadora_completo.ino): cada orden enciende su salida
   * durante duracion_ms (1000 ms si el evento no la trae) o hasta DETENER; varias salidas pueden estar activas a la vez.
   * Las velocidades son aproximadas (no hay sensores en el vehículo real): solo sirven para visualizar.
   */
  TWIN: Object.freeze({
    DEFAULT_MS: 1000,
    DEFAULT_MS_BY: Object.freeze({ ENCENDER: 1000, DEMO: 1500 }),
    SPEED: 0.6,                  // unidades de escena por segundo (avance/retroceso)
    TURN_DEG_S: 45,              // giro de orugas
    CABIN_DEG_S: 60,             // giro de cabina
    BOOM_CYCLE_S: 4,             // brazo cíclico: segundos para bajar y volver a subir (ajustable midiendo el carrito)
    BOOM_MIN_DEG: -8,            // punto más bajo: el cucharón queda justo sobre el suelo
    BOOM_MAX_DEG: 45,            // punto más alto
    ARENA: 6,                    // el vehículo no sale de un cuadrado de ±6 unidades
    HORN_MS: 1000
  }),

  // Códigos del catálogo -> nombre (el firmware decide por "codigo"; el nombre es respaldo)
  CODES: Object.freeze({
    1: 'AVANZAR', 2: 'RETROCEDER', 3: 'GIRAR_IZQUIERDA', 4: 'GIRAR_DERECHA', 5: 'SUBIR_BRAZO', 6: 'BAJAR_BRAZO',
    7: 'ABRIR_PALA', 8: 'CERRAR_PALA', 9: 'DETENER', 10: 'ENCENDER', 11: 'LUCES', 12: 'BOCINA', 13: 'DEMO'
  })
});
