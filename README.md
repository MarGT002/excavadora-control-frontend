# Excavadora IoT · CONTROL + MONITOREO + ADMINISTRACIÓN

Plataforma web (Prácticas 4.1, 4.2 y 4.3) para **controlar**, **monitorear en tiempo real** y **administrar comercialmente** vehículos IoT.
Consume la API en AWS (FastAPI + 21 procedimientos almacenados + Amazon RDS) y su canal WebSocket seguro.

- **Sitio:** https://margt002.github.io/excavadora-control-frontend/
- **Repositorio:** https://github.com/MarGT002/excavadora-control-frontend
- **API:** https://appt1.deguel.site (Swagger: `/docs`) · **WSS:** `wss://appt1.deguel.site/ws/vehiculos/{id}?token=…`
- Diseño de datos, migraciones y matriz de pruebas 4.3: repositorio `vehiculo_iot` → `docs/`.

Desarrollado por **Mario García Terrazas** · 2026

## 4.3 · Roles y vistas

| Rol | Entra con | Vistas |
|---|---|---|
| **Administrador** (empresa) | Correo y contraseña | Administración (Panel con métricas reales, Unidades, Modelos, Clientes, Demos de fábrica, Auditoría), Control y Monitoreo de unidades no vendidas o con soporte autorizado |
| **Usuario** (comprador) | Correo y contraseña. **Puede crear su cuenta** (pestaña «Crear cuenta»): nombre, correo, teléfono opcional y contraseña; recibe un código de 6 dígitos por correo y al ingresarlo entra directo | Control y Monitoreo de **sus** unidades (selector «Carrito» si tiene más de una), Mi cuenta (Mis vehículos + autorizar soporte, Mis demos con editor) |
| **Invitado** (prospecto) | «Probar como invitado» | Catálogo público y Control limitado de una unidad de exhibición durante 3 min (cuenta regresiva) |

Los menús se adaptan al rol, pero **la seguridad está en el backend**: cada petición REST y la suscripción WSS se autorizan por rol y por unidad.
El token de sesión vive en `sessionStorage` (se borra al cerrar la pestaña) y nunca en el código.

**Selector «Carrito» en CONTROL.** El Administrador elige cualquier unidad del inventario; el Usuario solo las suyas. El punto ● marca dónde está conectado el ESP8266. Si el carrito físico está ligado a otra unidad, el Admin pulsa **Traer ESP de …** y el ESP se reconecta solo a la unidad elegida (sin cambiar el firmware). En Administración → Unidades está la misma acción como **Mover ESP**.

**Acceso minimalista.** Sin sesión solo se ve una tarjeta con «Iniciar sesión / Crear cuenta» y el enlace «Probar sin cuenta» (invitado). El catálogo de modelos aparece al entrar como invitado. El modo claro usa fondo lavanda con encabezado, pie y palancas en morado profundo / azul marino.

**Unidad activa.** Al cambiar de unidad se cierra la suscripción WSS anterior, se recargan comandos y demos, y Monitoreo se reinicia (sin mezclar datos de otra unidad).

**Control físico (GameSir / Xbox / PlayStation).** Conéctalo por USB o Bluetooth a la computadora o al celular y pulsa un botón:
stick izquierdo/cruceta = orugas · stick derecho = brazo y cabina · **B = DETENER** · A = luces · X = encender · Y = bocina.
Sigue las mismas reglas que las palancas en pantalla (envío continuo mientras se sostiene, DETENER al soltar). En el GameSir usa el modo XInput/Xbox.

**Vehículo físico en línea.** El chip «Vehículo físico» refleja la conexión real del ESP8266 por su canal autenticado (no la del navegador).

---

## Arquitectura

```
GitHub Pages (HTML5 + CSS3 + Bootstrap 5 + ES Modules)
 ├─ CONTROL ── commands/demos ──► Fetch POST ──► FastAPI (AWS EC2 + Caddy HTTPS) ──► SP ──► Amazon RDS
 ├─ MONITOREO ─ carga/resync ───► Fetch GET  ──┘            │
 └─ ws.js (UNA sesión WSS compartida) ◄──── eventos ────────┘  (movimiento, demo_*, estado)
                                   ▲
           Postman / Thunder Client / extensión Chrome (cliente WSS independiente de verificación)
```

| Capa | Archivo | Responsabilidad |
|---|---|---|
| Configuración | `assets/js/config.js` | URL base, WSS, vehículo, rutas reales, nombres del catálogo. **Sin secretos.** |
| Servicios | `services/http.js` | Fetch + `AbortController` (timeout), códigos HTTP, JSON inválido, errores de red. |
| | `services/api.js` | Contratos REST reales y validación/normalización de respuestas. |
| | `services/ws.js` | Sesión WSS única con reconexión exponencial; filtra vehículo y tipo de evento. |
| Dominio | `core/catalog.js` | Catálogo real (`GET /comandos`): nombre → `id_comando`. |
| | `core/command-service.js` | **Único** envío de comandos (palancas + botones), prioridad de DETENER, anti-ráfagas. |
| | `core/demo-service.js` | Iniciar/cancelar DEMO y progreso por eventos WSS. |
| | `core/toggle-state.js` | Estado ON/OFF estimado de Encender, Luces y Bocina (a partir de los eventos publicados). |
| | `core/connectivity.js` | Verificación periódica de API (`/health`) y RDS (`/health/db`). |
| | `core/store.js` | Bus de eventos compartido. |
| Interfaz | `ui/joystick.js` | Palanca con Pointer Events + teclado; solo emite transiciones. |
| | `ui/indicators.js`, `ui/toast.js`, `ui/theme.js` | Tres indicadores, avisos accesibles y modo claro/oscuro. |
| Vistas | `views/router.js` | Navegación `#control` / `#monitoreo` sin recargar. |
| | `views/control-view.js` | Palancas (movimiento continuo), DETENER, funciones con estado y DEMO. |
| | `views/source-view.js` | Selector de fuente de control exclusiva: Palancas · Gestos (5.1) · Teléfono (5.2). |
| | `views/vision-panel.js`, `views/sensors-panel.js` | Paneles de las prácticas 5.1 y 5.2 integradas. |
| | `views/source-common.js` | Adaptador `{send(nombre)}` de sus controladores sobre el `CommandService`. |
| Práctica 5.1 | `cv/` | `gesture-engine.js`, `hand-tracker.js`, `camera.js`, `command-controller.js` (copiados sin cambios) y su `config.js`. |
| Práctica 5.2 | `sensors/` | `orientation-engine.js`, `shake-engine.js`, `sensor-manager.js`, `command-controller.js` (sin cambios) y su `config.js`. |
| | `views/monitor-view.js` | Último movimiento + tabla de 10 movimientos + resincronización. |

```
index.html
assets/
  css/styles.css · admin.css
  img/favicon.svg · favicon-32.png · apple-touch-icon.png
  js/app.js · config.js
     services/ http.js · api.js · ws.js
     core/     store.js · session.js · vehicle.js · reserva.js · catalog.js · command-service.js · demo-service.js · toggle-state.js · connectivity.js
     ui/       joystick.js · gamepad.js · indicators.js · toast.js · theme.js · modal.js · demo-editor.js
     views/    router.js · inicio-view.js · control-view.js · monitor-view.js · admin-view.js
               source-view.js · source-common.js · vision-panel.js · sensors-panel.js
     cv/       config.js · gesture-engine.js · hand-tracker.js · camera.js · command-controller.js   (práctica 5.1)
     sensors/  config.js · orientation-engine.js · shake-engine.js · sensor-manager.js · command-controller.js   (práctica 5.2)
     utils/    format.js · validate.js · dom.js
```

## Contratos usados (verificados en `/openapi.json`)

| Uso | Método y ruta | Notas |
|---|---|---|
| Vehículo | `GET /vehiculos/1` | nombre del vehículo |
| Catálogo | `GET /vehiculos/1/comandos` | 13 comandos (AVANZAR … DEMO) |
| Movimiento | `POST /vehiculos/1/movimientos` `{"id_comando", "origen":"WEB_CONTROL"}` | 201; estado + historial; publica `movimiento` por WSS |
| DEMO | `GET /vehiculos/1/demos` · `POST /vehiculos/1/demos/{id}/iniciar` (202, 409 si ya corre) · `POST /vehiculos/1/demos/cancelar` | la secuencia la ejecuta el backend |
| Monitoreo | `GET /vehiculos/1/estado` · `GET /vehiculos/1/historial` (máx. 10, más reciente primero) | |
| Salud | `GET /health` · `GET /health/db` (200 / 503) | agregados al backend para los indicadores |

**Eventos WSS** (todos con `tipo`, `id_vehiculo`, `timestamp`): `estado` (al conectar), `movimiento`, `demo_inicio`, `demo_movimiento`, `demo_fin`, `demo_cancelada`, `error`.

## Controles

| Control | Acción |
|---|---|
| Palanca izquierda (Orugas) | ↑ AVANZAR · ↓ RETROCEDER · ← GIRAR_IZQUIERDA · → GIRAR_DERECHA |
| Palanca derecha (Brazo · Cabina) | ↑ SUBIR_BRAZO · ↓ BAJAR_BRAZO · ← ABRIR_PALA (gira la cabina a la izquierda) · → CERRAR_PALA (gira la cabina a la derecha) |
| Sostener una palanca | El comando se reenvía cada 600 ms (`HOLD_REPEAT_MS`): movimiento continuo, como un control de consola |
| Soltar cualquier palanca | DETENER |
| Botones | ENCENDER · LUCES · BOCINA (con estado ON/OFF visible) · DEMO (demo integrada del juguete) |
| Botón ☀/☾ | Modo claro / oscuro (se recuerda en el navegador) |
| DETENER (o `Esc` / `Espacio`) | Prioridad absoluta: cancela la DEMO si corre y envía DETENER |
| Teclado | Foco en palanca: flechas o WASD (orugas) / IJKL (brazo) |

**Códigos 7 y 8:** en el catálogo se llaman `ABRIR_PALA` y `CERRAR_PALA`, pero el firmware del ESP8266 los conecta a la rotación de la cabina (teclas Q y E del control remoto). La interfaz los muestra como «Cabina izquierda» y «Cabina derecha»; los nombres y códigos del catálogo no cambian.

Reglas: un POST al **cambiar** de dirección (nunca por píxel) y reenvíos controlados mientras se sostiene (sin acumularse si hay uno en vuelo); un solo movimiento en vuelo; con una palanca en uso la otra y los botones se bloquean; durante una DEMO solo se admite DETENER/Cancelar; respuestas tardías anteriores a un DETENER se ignoran y DETENER se reafirma.

**Retroalimentación:** el punto junto al estado de cada palanca indica la fase: ámbar *solicitado* → azul *aceptado por API* (HTTP 201) → verde *evento WSS recibido* (rojo = error). Los botones muestran contorno ámbar mientras se envían. Ninguna fase confirma movimiento físico de los motores.

**Funciones con estado:** Encender, Luces y Bocina alternan en el vehículo con cada pulso. Su estado ON/OFF se **estima** con los eventos `movimiento`/`demo_movimiento` publicados (de cualquier pestaña); al encender, las luces quedan activas. No es telemetría del dispositivo. El estado se guarda **por unidad** y arranca en OFF. Si el indicador no coincide con el carrito (p. ej. se reinició), **mantén presionado el botón o haz clic derecho**: corrige el indicador sin enviar comando.

**Diseño:** la aplicación ocupa exactamente la pantalla (`100dvh`): no hay desplazamiento de página en celular vertical/horizontal, tableta ni escritorio; las palancas se dimensionan con *container queries* según el espacio disponible.

## Fuentes de control (integración de las prácticas 5.1, 5.2 y 5.3)

Arriba de DETENER hay un selector **Palancas · Gestos · Teléfono · Voz**. Solo una fuente controla a la vez:

- La fuente elegida toma el control exclusivo del `CommandService` (como una palanca); las palancas, el control físico y los botones de funciones quedan bloqueados.
- Cambiar de fuente envía **DETENER** y apaga la cámara o los sensores de la anterior.
- **Sin selector propio de envío:** cada fuente se habilita sola cuando está lista y envía según el modo global **DEMO / REAL** de CONTROL. Estar lista significa: cámara o sensores activos y calibrados, o servicio de IA disponible, más unidad, catálogo y WSS.
- DETENER (botón, `Esc`/`Espacio`) también detiene y desarma gestos y sensores. Salir de CONTROL, ocultar la página, perder la red o el WSS, cambiar de unidad o iniciar una DEMO los detiene o desarma.

| Fuente | Cómo se usa | `origen` del movimiento |
|---|---|---|
| Palancas | Palancas en pantalla, teclado o control físico | `WEB_CONTROL` |
| Gestos (cámara) | Mano izquierda: inclinar hacia la cámara/atrás = avanzar/retroceder, girar como volante = girar. Mano derecha: ☝️ subir brazo, ✌️ bajar brazo, L cabina izquierda, 👌 cabina derecha, 👍 encender, 🤟 luces, 🤙 bocina. Ambos puños = DETENER. | `WEB_VISION` |
| Voz (IA) | Grabar una orden (o escribirla en el texto de prueba). La IA (Groq o Gemini, servicio `/voice/` de la 5.3) **propone** un comando; se valida contra el catálogo y solo se ejecuta al pulsar **Confirmar**. Movimientos = pulso de 500–1000 ms seguido de DETENER. | `WEB_VOZ` |
| Teléfono (sensores) | Abrir CONTROL en el teléfono. Inclinar adelante/atrás = avanzar/retroceder, a los lados = girar; sacudida arriba/abajo = subir/bajar brazo (pulso 0.5 s); rotar el teléfono a la izquierda/derecha = girar la cabina (códigos 7 y 8); botones para Encender, Luces y Bocina. En envío real solo hay movimiento mientras se mantiene **Mantener para mover** (o la tecla `M`). | `WEB_SENSORES` |

Los motores y controladores son los mismos archivos de las prácticas (sin DOM ni red); en CONTROL solo cambia su configuración (`REPEAT_MS: 600`, porque el ESP8266 mantiene cada orden ~1 s) y el adaptador de envío, que pasa por el `CommandService`: no se duplican rutas, catálogo ni la trazabilidad WSS. Las calibraciones usan las mismas claves de `localStorage` que las aplicaciones independientes.

## Indicadores

| Indicador | Estados | Fuente |
|---|---|---|
| WebSocket WSS | En línea / Conectando · Reconectando / Desconectado | eventos `open`/`close` de la sesión real del navegador |
| API AWS · 21 servicios | Disponible / Comprobando / No disponible | `GET /health` cada 20 s, timeout 5 s |
| Amazon RDS | Disponible / No disponible / Sin verificar | `GET /health/db` (SELECT 1 en el backend). Si la API no responde o no existe el diagnóstico: «Sin verificar» |

«WebSocket en línea» **no** significa que el ESP8266 esté conectado; esa presencia requerirá un latido propio del dispositivo en una etapa posterior.

## Monitoreo

- Al abrir la vista: `GET /estado` y `GET /historial` (carga inicial REST).
- Evento WSS `movimiento` (de esta u otra pestaña/cliente): actualiza la tarjeta de inmediato y **dispara** la resincronización REST del historial (agrupada 350 ms). No hay polling del historial.
- Evento `demo_movimiento`: actualiza la tarjeta (etiqueta «DEMO») pero **no** la tabla: el backend no guarda los pasos de DEMO en `historial_comandos`.
- Reconexión WSS: nueva carga REST de estado e historial.
- Concurrencia: cada consulta tiene número de secuencia y se abortan las anteriores; un REST viejo no sobrescribe un evento WSS más nuevo; deduplicación por `id_historial`.
- Fechas: RDS entrega fechas sin zona; se interpretan como UTC (`DB_TIME_OFFSET` en `config.js`) y se muestran en hora de Ciudad de México.
- **Gemelo 3D** (`views/twin-view.js`): observación en modo REAL; replica los eventos WSS válidos de la unidad, vengan de donde vengan. En el teléfono vertical un botón alterna entre el historial y el modelo. Ver la sección «Práctica 5.4».

## Práctica 5.4 · Gemelo digital (rama `practica-5-4-gemelo-digital`)

La rama `main` conserva la versión anterior funcional; esta rama agrega el gemelo digital.

### Modelo 3D articulado (`modelo/`)

- `excavadora_970.scad`: modelo paramétrico de **este** carrito (970), adaptado del `.scad` del autor a partir de las 6 fotografías de `modelo/fotos/`.
- `herramientas/armar_glb.py`: exporta cada pieza por color con OpenSCAD y arma `assets/models/excavadora_970.glb`:
  - 363 KB, unos 22 600 triángulos;
  - escala en metros;
  - materiales PBR por color.
- `MEDIDAS.md`: tabla de medidas reales y virtuales con su error, detalles reproducidos y articulaciones.

Jerarquía cinemática, con cada pivote en el centro de su pasador:

```
excavator → chassis
          → track_left / track_right → rueda motriz, tensora y rodillos (giran según el avance de su oruga)
          → turret_pivot (eje vertical) → turret, cab, boom_pivot (eje del pasador)
                                         → boom → stick_pivot → stick → bucket_pivot → bucket
anchor_* : anclajes de los 3 pistones (Three.js dibuja camisa y vástago entre ellos)
```

Regenerar el GLB:

```bash
openscad -D 'parte="pluma"' -D 'SOLO="#C8862A"' -o pluma__C8862A.stl modelo/excavadora_970.scad   # (por pieza y color)
python3 modelo/herramientas/armar_glb.py <carpeta_stl> assets/models/excavadora_970.glb
```

### Módulos (`assets/js/twin/`, sin dependencias entre sí salvo las indicadas)

| Módulo | Responsabilidad |
|---|---|
| `twin-config.js` | Escala, velocidades estimadas, límites, códigos reales del catálogo |
| `twin-motion.js` | Cinemática pura, sin DOM ni red. Integra por delta de tiempo (acotado a 100 ms). Pulsos de `duracion_ms` con tope de 10 s; DETENER libera todo. Orugas diferenciales `v=(vR+vL)/2`, `ω=(vR−vL)/separación`. Brazo **cíclico** como el del carrito real. La DEMO integrada (13) reproduce la rutina observada en el carrito y regresa a la pose original. |
| `twin-sync.js` | DEMO/REAL. Filtra tipo, vehículo y código; ignora duplicados y eventos obsoletos (timestamp del servidor). Al perder el WSS detiene el modelo y marca la pose como **desconocida**; nunca reproduce órdenes antiguas. Mide la latencia de recepción a render. |
| `twin-model.js` | Carga el GLB (GLTFLoader), aplica la pose, gira las ruedas y actualiza los pistones |
| `twin-viewer.js` | Escena, cámara, OrbitControls, luces, sombras, suelo, pantalla completa, restablecer vista, estado de carga, FPS. Un solo `requestAnimationFrame`, pausado cuando el panel no se ve. |

three.js r187 está empaquetado localmente en `assets/js/vendor/three-bundle.min.js` (licencia MIT).

### DEMO y REAL

- **DEMO**, el modo predeterminado: las 4 fuentes funcionan, pero ninguna orden llega a la API. El `CommandService` publica `cmd:local` y el gemelo la simula.
- **Secuencias DEMO almacenadas:** en DEMO se reproducen solo en el gemelo. Se leen sus pasos con `GET /demos/{id}` y se respeta la duración y pausa de cada uno, sin iniciar nada en el backend. En REAL las ejecuta el backend como siempre.
- **REAL**: requiere autorización explícita (diálogo), unidad, catálogo, API y WSS en línea. El gemelo se mueve **solo** con eventos WSS válidos, nunca por el clic ni por la respuesta HTTP.
- **Vuelta a DEMO automática:** perder el WSS, la API o la red, cambiar de unidad u ocultar la página regresa a DEMO. Si hay conexión, se solicita un DETENER real y se avisa que no está confirmado. El modo REAL se rearma a mano.
- **Fuentes:** Palancas, Gestos, Teléfono y Voz usan el mismo selector DEMO/REAL; no hay un «Envío real» por fuente. La confirmación de la IA se conserva. Si una fuente falla en REAL, CONTROL vuelve a DEMO.
- **Trazabilidad:** solicitado (`requested`) → aceptado (HTTP 201, `accepted`) → reportado (evento WSS, `event`). En DEMO la fase es `simulated`.

### El mismo gemelo en las demás pantallas

Visión (`/cv/`), Sensores (`/sensores/`), Voz (`/voz/`) y Gemelo 3D (`/3d/`) usan los mismos módulos. En cada página, el modo local de la fuente mueve el gemelo en DEMO y el envío real lo pone en REAL (eventos WSS).

### Pruebas

```bash
npm test   # node --test tests/twin.test.mjs: límites, signos, orugas diferenciales, brazo cíclico,
           # duración máxima, STOP, delta acotado, filtros de vehículo/tipo/código, duplicados, obsoletos,
           # DEMO aislado, desconexión y cambio de modo
```

Pruebas en local contra la API real, en escritorio y teléfono:
- en DEMO no hubo ningún `POST /movimientos`;
- en REAL, el movimiento de la palanca de brazo y cabina llegó por WSS y movió el gemelo;
- al volver a DEMO se envió el DETENER real.

Las pruebas con el carrito físico (E y F) y la calibración de velocidades quedan para hacerse con el vehículo, en condiciones seguras.

## Ejecutar en local

Los módulos ES no funcionan con `file://`. En la carpeta del proyecto:

```bash
python -m http.server 5500
# abrir http://localhost:5500
```
(o la extensión *Live Server* de VS Code, puerto 5500). El backend autoriza CORS para `http://localhost:5500`.

## Publicar en GitHub Pages

1. `git push` a la rama `main`.
2. GitHub → *Settings* → *Pages* → *Deploy from a branch* → `main` / `(root)`.
3. Abrir `https://margt002.github.io/excavadora-control-frontend/`. Todas las rutas son relativas (`./assets/...`).

## Publicar en el sitio propio (EC2 + Caddy)

Todo el proyecto queda en el mismo dominio que la API, sin tocar CORS:

| Ruta | Aplicación |
|---|---|
| `https://appt1.deguel.site/control/` | CONTROL · MONITOREO · ADMINISTRACIÓN (`/` redirige aquí) |
| `https://appt1.deguel.site/cv/` | Práctica 5.1 · visión por gestos |
| `https://appt1.deguel.site/sensores/` | Práctica 5.2 · sensores del teléfono |
| `https://appt1.deguel.site/3d/` | Gemelo digital 3D (three.js) |
| `https://appt1.deguel.site/voz/` | Práctica 5.3 · voz con IA (se publica con `~/practica-5-3-ia-iot/deploy/publicar-voz.sh`) |

En la EC2: `git clone https://github.com/MarGT002/excavadora-control-frontend.git ~/excavadora-control-frontend` (solo la primera vez) y después
`bash ~/excavadora-control-frontend/deploy/publicar-sitio.sh`. El script descarga o actualiza los repositorios, copia solo `index.html` y `assets/`,
respalda el Caddyfile en `Caddyfile.antes-sitio`, **agrega** únicamente los bloques que falten, valida antes de aplicar y comprueba las rutas.
Para actualizar después de un cambio se ejecuta el mismo comando.

**Una sola sesión para todo el sitio:** el token se guarda en `localStorage`, así que el inicio de sesión de CONTROL vale en `/cv/`, `/sensores/`, `/voz/` y `/3d/` (y en otras pestañas). Si se abre una de esas páginas sin sesión, manda aquí con `?volver=` y, al entrar, regresa. Cerrar sesión en cualquiera la cierra en todas. Los roles los sigue validando el backend en cada petición y en el WSS.

## Pruebas funcionales (verificación WSS independiente)

Conecta Postman (*New → WebSocket*) o Thunder Client a `wss://appt1.deguel.site/ws/vehiculos/1`. Debe llegar primero un mensaje `estado`.

| Prueba | Pasos | Esperado |
|---|---|---|
| A · Movimiento | Mueve la palanca izquierda hacia arriba | `POST /movimientos` 201 (DevTools → Network) y en Postman `{"tipo":"movimiento","comando":"AVANZAR","codigo":1,"origen":"WEB_CONTROL",...}` |
| B · Cambio y DETENER | Arrastra arriba → derecha y suelta | AVANZAR (reenviado mientras se sostiene), GIRAR_DERECHA, DETENER; ninguna orden por píxel de arrastre |
| C · DEMO | Elige «Demo principal» → Iniciar | `demo_inicio`, N × `demo_movimiento` en orden, `demo_fin`. Con Cancelar/DETENER: `demo_cancelada` |
| D · Indicadores | DevTools → Network → *Offline* y luego *No throttling* | WSS: Desconectado → Reconectando → En línea; API: No disponible → Disponible; RDS: Sin verificar mientras la API no responde |
| E · Responsivo | Celular vertical/horizontal y escritorio | Todo en una pantalla, sin desplazamiento; botones ≥ 44 px; créditos al pie |
| 4.2-A · Carga inicial | Abrir Monitoreo | Tarjeta y 10 filas ordenadas (ID descendente) |
| 4.2-B · En vivo | Desde Control: AVANZAR, DERECHA, DETENER | Tarjeta cambia al instante y la tabla se resincroniza sin recargar |
| 4.2-C · Otra pestaña | Envía comandos desde otra pestaña o Swagger | Monitoreo se actualiza solo; máximo 10 filas, sin duplicados |
| 4.2-E · DEMO | Ejecuta una DEMO con Monitoreo abierto | La tarjeta muestra pasos «DEMO», la tabla no cambia |

> Un evento WSS demuestra que el backend publicó el evento; **no** demuestra ejecución física en los motores.

## Seguridad, accesibilidad y errores (checklist)

- [x] HTTPS + WSS (sin contenido mixto). Sin API keys, tokens ni credenciales en el repositorio.
- [x] CORS restringido en el backend a `https://margt002.github.io` y `localhost:5500` (CORS no es autenticación).
- [x] Iniciar/cancelar DEMO públicos en el backend; la API key solo protege eliminaciones y vive en el `.env` del servidor.
- [x] Datos remotos validados (tipo, vehículo, campos) y renderizados con `textContent` / `new Option()` (sin `innerHTML`).
- [x] Timeouts, abortos, errores HTTP/red, reconexión con espera progresiva, sin trazas internas en pantalla.
- [x] HTML semántico, `aria-live`, nombres accesibles, foco visible, teclado, objetivos táctiles ≥ 44 px, estados con texto + icono + color.
- [x] Sin acceso del navegador a MySQL/RDS.
