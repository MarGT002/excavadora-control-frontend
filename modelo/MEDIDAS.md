# Excavadora 970 · medidas del carrito real y del modelo 3D

**Fuentes:**
- Las 6 fotografías de `fotos/`, tomadas con una regla en centímetros junto al carrito.
- El modelo `assets/models/excavadora_970.glb`, medido en su pose inicial con el script de `herramientas/`.

**Método.** Cada medida real se leyó sobre la regla en la foto donde la pieza se ve más de frente. La regla y el carrito no están exactamente a la misma distancia de la cámara, así que estas lecturas tienen una incertidumbre de unos **±2 a 3 mm**. Para medidas definitivas conviene usar un vernier sobre el carrito y actualizar `excavadora_970.scad`.

**Escala del modelo:** metros reales. 1 unidad del `.scad` equivale a 0.5 mm.

## Dimensiones

Error = |virtual − real| / real.

| Medida | Real (foto) | Virtual | Error |
|---|---|---|---|
| Largo de oruga | 63 mm | 64.8 mm (con garras) | 2.9 % |
| Alto de oruga | 15.7 mm | 16.8 mm | 7.0 % |
| Ancho de oruga | 10 mm | 11 mm | 10 % |
| Ancho total (orugas) | 47 mm | 48 mm | 2.1 % |
| Separación entre centros de orugas | 37 mm (ancho total − ancho de oruga) | 37 mm | 0 % |
| Largo del cuerpo de la plataforma | 57 mm | 57 mm | 0 % |
| Ancho de la plataforma | 44 mm | 44.8 mm | 1.8 % |
| Altura hasta la jaula de la cabina | ≈ 52 mm | 55.2 mm | ≈ 6 % |
| Pluma, pasador a pasador | 73 mm | 73 mm | 0 % |
| Balancín, pasador a pasador | ≈ 35 mm (pasador inferior poco visible) | 33 mm | ≈ 6 % |
| Ancho del cucharón | 16–17 mm | 16 mm | ≈ 3 % |
| Largo total en la pose de la foto lateral | ≈ 122 mm | 128 mm | 4.9 % |

Las medidas pequeñas (alto y ancho de la oruga, cabina y balancín) quedan arriba del 5 % orientativo. Con pocos milímetros, el error de lectura en la foto pesa más que la diferencia real, así que están pendientes de verificar con vernier.

## Detalles del vehículo reproducidos

| Detalle del carrito real | En el modelo |
|---|---|
| Cuerpo y brazos amarillo ocre | Material ocre `#C8862A` |
| Rótulo «970» en ambos costados y atrás | Texto en relieve |
| Placa trasera «EXCAVATOR» y reflejantes rojos | Texto en relieve y dos placas rojas |
| Cofre negro con rejillas en la parte trasera superior | Bloque negro con ranuras |
| Pasamanos negros sobre el cuerpo | Varillas negras |
| Bloque blanco de la cabina con jaula gris y LED amarillo | Bloque blanco, jaula con huecos y esfera LED que se enciende con LUCES |
| Rótulo «TRUCK» en la pluma y bloque negro en su costado | Texto rojo y bloque negro |
| Poste negro pequeño en la parte trasera | Cilindro negro |
| Orugas negras con placa lateral gris | Banda con garras, placa gris, rueda motriz, tensora y rodillos |
| Cucharón gris metálico con 5 dientes | Concha, costados y 5 dientes |
| Pistones negros con vástago (pluma, balancín y cucharón) | Cilindros dibujados en Three.js entre sus anclajes |

**No reproducido:** la franja curva del costado y las texturas reales. Solo hay colores, sin texturas fotográficas.

## Articulaciones y pose

| Nodo | Eje local | Pose inicial | Límites | Comando |
|---|---|---|---|---|
| `excavator` (traslación y rumbo) | Y | origen, 0° | ±0.6 m | AVANZAR, RETROCEDER, GIRAR_IZQUIERDA, GIRAR_DERECHA (orugas diferenciales) |
| `turret_pivot` | Y (vertical) | 0° | libre | ABRIR_PALA (7) / CERRAR_PALA (8): giro de cabina |
| `boom_pivot` | X (pasador) | 33° | 25° a 62°, cíclico | SUBIR_BRAZO / BAJAR_BRAZO |
| `stick_pivot` | X | −120° | fijo | sin comando en el catálogo |
| `bucket_pivot` | X | −35° | fijo | sin comando en el catálogo |

- El mínimo de 25° de la pluma se calculó con el modelo: por debajo, el cucharón toca el suelo.
- Las velocidades de `TWIN_CONFIG.MOTION` son estimadas. Se calibran con la prueba F de la práctica.
