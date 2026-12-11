// =====================================================================
//  Excavadora 970 (carrito IoT de Mario García Terrazas) - modelo para el gemelo digital
//  Basado en excavadora_articulada.scad (modelo paramétrico del usuario) y adaptado
//  a las fotografías y medidas del carrito real (ver ../modelo/MEDIDAS.md).
//
//  Unidades: "u" de diseño. 1 u = 0.5 mm del carrito real (el exportador escala ×0.0005 → metros).
//  Ejes: +X adelante, +Y izquierda, +Z arriba (mismos que el original).
//  Cadena: chasis -> tornamesa (eje Z) -> pluma (eje Y) -> balancín (eje Y) -> cucharón (eje Y)
//  Cada pieza se exporta en su propio sistema local, con su pasador de giro en el origen,
//  y SIN cilindros hidráulicos: los pistones los dibuja Three.js entre sus anclajes reales.
//
//  Exportar una pieza:   openscad -D 'parte="pluma"' -D 'SOLO=""' -o pluma.stl excavadora_970.scad
//  Exportar solo un color (para conservar materiales): -D 'SOLO="#C8862A"'
// =====================================================================

/* [Exportacion] */
parte = "todo"; // [todo, chasis, banda, motriz, tensora, rodillo, rodillo_sup, tornamesa, cabina, pluma, balancin, cucharon]
SOLO  = "";     // color a exportar ("" = todos)

/* [Articulaciones (grados) - solo para la vista "todo"] */
giro_cabina  = 0;
ang_pluma    = 33;    // medido en la foto lateral (pasador a pasador)
ang_balancin = -120;  // el balancín cuelga casi vertical (-87° absolutos)
ang_cucharon = -35;

/* [Orugas] (u) */
oruga_entre_ejes  = 96;   // 63 mm de largo total de oruga
oruga_radio       = 12;
oruga_ancho       = 20;   // 10 mm
oruga_espesor     = 3;
separacion_orugas = 74;   // 37 mm entre centros (47 mm de ancho total)

/* [Tornamesa y brazo] (u) */
altura_tornamesa = 34;            // 17 mm: cara inferior de la plataforma
pivote_pluma     = [46, -4, 4];   // pasador de la pluma en la tornamesa
largo_pluma      = 146;           // 73 mm pasador a pasador
largo_balancin   = 66;            // 33 mm pasador a pasador
ancho_cucharon   = 32;            // 16 mm

/* [Calidad] */
$fn = 24;

// --------------------------- Colores (del carrito real) ---------------
C_OCRE    = "#C8862A";   // amarillo ocre del cuerpo y brazos
C_NEGRO   = "#2A2A2A";   // cofre, pasamanos, pistones, rótulos
C_GOMA    = "#1C1C1C";   // orugas
C_GRIS    = "#4C4F54";   // bastidor de orugas, ruedas
C_METAL   = "#6E757B";   // cucharón (gris metálico)
C_ACERO   = "#B5B9BD";   // pasadores y tornillos
C_BLANCO  = "#E6E3DA";   // bloque blanco de la cabina
C_JAULA   = "#3C3F44";   // jaula gris oscuro sobre la cabina
C_LED     = "#E6EE3A";   // LED amarillo verdoso
C_ROJO    = "#B3262A";   // reflejantes traseros y rótulo TRUCK

// Solo dibuja los hijos si el color coincide con el filtro de exportación
module col(c) { if (SOLO == "" || SOLO == c) color(c) children(); }

// --------------------------- Utilidades ------------------------------
module perfil_y(ancho) rotate([90, 0, 0]) linear_extrude(height = ancho, center = true) children();
module bisel(h, c) {
  hull() {
    linear_extrude(h - c) children();
    translate([0, 0, h - c]) linear_extrude(c) offset(delta = -c) children();
  }
}
module varilla(a, b, r) { hull() { translate(a) sphere(r); translate(b) sphere(r); } }
module perno(p, largo, r) {
  translate(p) rotate([90, 0, 0]) {
    col(C_ACERO) cylinder(r = r, h = largo, center = true);
    col(C_ACERO) for (s = [-1, 1]) translate([0, 0, s*largo/2]) cylinder(r = r + 0.8, h = 1, center = true);
  }
}
module arco(c, r, a0, a1, t) {
  polygon(concat([for (a = [a0:5:a1]) c + r*[cos(a), sin(a)]],
                 [for (a = [a1:-5:a0]) c + (r - t)*[cos(a), sin(a)]]));
}
// Texto en relieve sobre una cara con normal +Y (lado izquierdo) o -Y (lado derecho)
module rotulo(txt, tam, p, lado, prof = 0.8) {
  translate(p) rotate([90, 0, lado > 0 ? 180 : 0]) linear_extrude(prof)
    text(txt, size = tam, font = "DejaVu Sans:style=Bold", halign = "center", valign = "center");
}

// =========================== ORUGAS ==================================
E = oruga_entre_ejes; R = oruga_radio; T = oruga_espesor; W = oruga_ancho;

module banda() {   // banda de goma + garras + bastidor (origen: centro de la oruga a la altura de los ejes)
  col(C_GOMA) perfil_y(W) difference() {
    hull() for (s = [-1, 1]) translate([s*E/2, 0]) circle(R + T);
    hull() for (s = [-1, 1]) translate([s*E/2, 0]) circle(R);
  }
  col(C_GOMA) {
    n = floor(E/7);
    for (i = [0:n], zs = [-1, 1]) translate([-E/2 + i*E/n, 0, zs*(R + T + 0.8)]) cube([3, W, 2], center = true);
    for (s = [-1, 1], a = [15:22:165]) {
      ang = s < 0 ? 90 + a : -90 + a;
      translate([s*E/2 + (R + T + 0.8)*cos(ang), 0, (R + T + 0.8)*sin(ang)]) rotate([0, -ang, 0]) cube([2, W, 3], center = true);
    }
  }
  // placa lateral gris (como la del carrito) y bastidor
  col(C_GRIS) hull() for (s = [-1, 1]) translate([s*(E/2 - 12), 0, -1]) rotate([90, 0, 0]) cylinder(r = 8, h = W - 6, center = true);
  col(C_GRIS) for (s = [-1, 1]) translate([0, s*(W/2 - 2.5), -2]) cube([E - 30, 2, 10], center = true);
}
module motriz() {  // rueda dentada trasera (origen: su eje)
  col(C_GRIS) {
    rotate([90, 0, 0]) cylinder(r = R - 2, h = W - 6, center = true);
    for (i = [0:9]) rotate([0, i*36, 0]) translate([R - 2, 0, 0]) cube([4, W - 8, 3.5], center = true);
  }
  col(C_GOMA) rotate([90, 0, 0]) cylinder(r = 5, h = W + 1.5, center = true);
  col(C_ACERO) for (i = [0:2]) rotate([0, i*120, 0]) translate([3, W/2 + 0.8, 0]) rotate([90, 0, 0]) cylinder(r = 0.9, h = 1.2, $fn = 6);
}
module tensora() { // rueda delantera con pestañas
  col(C_GRIS) {
    rotate([90, 0, 0]) cylinder(r = R - 1, h = W - 6, center = true);
    for (s = [-1, 1]) translate([0, s*(W/2 - 3.5), 0]) rotate([90, 0, 0]) cylinder(r = R, h = 1.5, center = true);
  }
  col(C_GOMA) rotate([90, 0, 0]) cylinder(r = 5, h = W + 1, center = true);
  col(C_ACERO) translate([2.5, 0, 0]) rotate([90, 0, 0]) cylinder(r = 1, h = W + 2, center = true);  // marca para ver el giro
}
module rodillo()     { col(C_GRIS) rotate([90, 0, 0]) cylinder(r = 5, h = W - 6, center = true);  col(C_ACERO) translate([2, 0, 0]) rotate([90, 0, 0]) cylinder(r = 0.8, h = W - 5, center = true); }
module rodillo_sup() { col(C_GRIS) rotate([90, 0, 0]) cylinder(r = 3.5, h = W - 10, center = true); }

// Posiciones de ruedas respecto al centro de la oruga (las usa el exportador y la vista "todo")
function ruedas() = concat(
  [["motriz", [-E/2, 0, 0]], ["tensora", [E/2, 0, 0]]],
  [for (i = [-1.5:1:1.5]) ["rodillo", [i*E/4.2, 0, -R + 5]]],
  [for (i = [-0.5, 0.5]) ["rodillo_sup", [i*E/3, 0, R - 4]]]);

module oruga_completa() {
  banda();
  for (w = ruedas()) translate(w[1]) {
    if (w[0] == "motriz") motriz(); else if (w[0] == "tensora") tensora();
    else if (w[0] == "rodillo") rodillo(); else rodillo_sup();
  }
}

// =========================== CHASIS (sin orugas) =====================
module chasis() {
  zc = R + T;
  col(C_GRIS) translate([0, 0, zc - 4]) bisel(altura_tornamesa - zc + 1, 3) offset(r = 4) square([66, 46], center = true);
  col(C_GRIS) for (x = [-24, 24]) translate([x, 0, zc + 2]) cube([12, separacion_orugas - 6, 8], center = true);
  translate([0, 0, altura_tornamesa - 4]) {
    col(C_NEGRO) cylinder(r = 30, h = 3);
    col(C_ACERO) for (i = [0:11]) rotate(i*30) translate([28, 0, 3]) cylinder(r = 1, h = 1, $fn = 6);
  }
}

// =========================== TORNAMESA ===============================
// Origen: centro del giro, en la cara inferior de la plataforma.
X0 = -64; X1 = 50; Y0 = 44;          // huella: 57 × 44 mm
module huella() { offset(r = 4) offset(delta = -4) polygon([[X0, -Y0], [X1, -Y0], [X1, Y0], [X0 + 6, Y0], [X0, Y0 - 6]]); }

module tornamesa() {
  P = pivote_pluma;
  // plataforma (cubierta baja) y cuerpo del motor
  col(C_OCRE) bisel(36, 2) huella();
  col(C_OCRE) translate([0, 0, 34]) bisel(18, 3) intersection() { huella(); translate([X0 - 1, -Y0 - 1]) square([X1 - X0 - 40 + 1, 2*Y0 + 2]); }
  // cofre negro con rejillas
  col(C_NEGRO) translate([0, 0, 51]) difference() {
    bisel(14, 3) translate([-58, -24]) square([50, 48]);
    for (i = [0:5], j = [0:3]) translate([-50 + i*5, -6 + j*5, 11]) cube([2.6, 2.6, 5]);
    translate([-33, -24.5, 3]) cube([1.5, 49, 12]);
  }
  // pasamanos negros sobre el cuerpo
  col(C_NEGRO) for (s = [-1, 1]) {
    varilla([-56, s*36, 52], [-56, s*36, 58], 1); varilla([-28, s*36, 52], [-28, s*36, 58], 1); varilla([-56, s*36, 58], [-28, s*36, 58], 1);
  }
  col(C_NEGRO) { varilla([30, -36, 36], [30, -36, 44], 1); varilla([44, -36, 36], [44, -36, 44], 1); varilla([30, -36, 44], [44, -36, 44], 1); }
  // poste trasero (el pequeño saliente negro de la parte de atrás)
  col(C_NEGRO) translate([X0 - 5, 8, 44]) rotate([0, 90, 0]) cylinder(r = 1.4, h = 6);
  col(C_NEGRO) translate([X0 - 5, 8, 44]) cylinder(r = 1.2, h = 4);
  // rótulos: 970 en ambos costados, EXCAVATOR y 970 atrás
  col(C_NEGRO) for (s = [-1, 1]) rotulo("970", 8, [-16, s*(Y0 + 0.1), 30], s, 0.7);
  col(C_NEGRO) translate([X0 - 0.1, 0, 0]) rotate([0, 0, -90]) {
    translate([0, 0, 38]) rotate([90, 0, 0]) linear_extrude(0.7) text("970", size = 7, font = "DejaVu Sans:style=Bold", halign = "center", valign = "center");
    translate([0, 0, 25]) rotate([90, 0, 0]) linear_extrude(0.7) text("EXCAVATOR", size = 4, font = "DejaVu Sans:style=Bold", halign = "center", valign = "center");
  }
  col(C_NEGRO) translate([X0 - 0.2, -17, 21]) cube([0.8, 34, 8]);    // placa del rótulo
  col(C_ROJO) for (s = [-1, 1]) translate([X0 - 0.4, s*36 - 3, 26]) cube([0.8, 6, 5]);     // reflejantes
  // franja y rejilla laterales (decoración del costado)
  col(C_NEGRO) for (s = [-1, 1]) {
    translate([-58, s*(Y0 + 0.2) - 0.4, 8]) cube([50, 0.8, 1.6]);
    translate([-56, s*(Y0 + 0.2) - 0.4, 11]) cube([12, 0.8, 10]);
  }
  // soportes de la pluma (dos placas) y su pasador
  col(C_OCRE) for (s = [-1, 1]) translate([0, P[1] + s*7, 0]) perfil_y(3) hull() { translate([P[0], P[2]]) circle(7); translate([P[0] - 26, 20]) square([30, 4]); }
  perno(P, 20, 2.8);
  // oreja inferior del cilindro de la pluma
  col(C_OCRE) translate([0, P[1], 0]) perfil_y(8) hull() { translate([52, -2]) circle(4); translate([42, 4]) square([8, 8]); }
  perno([52, P[1], -2], 12, 2);
}

// La cabina del carrito real: bloque blanco con una jaula gris encima y un LED.
// Origen: el mismo de la tornamesa (es un nodo independiente "cab").
module cabina() {
  translate([14, 12, 36]) {
    col(C_BLANCO) cube([30, 28, 26]);
    col(C_JAULA) translate([-2, -2, 26]) difference() {
      cube([34, 32, 12]);
      for (i = [0:2], j = [0:3]) translate([3 + i*10, 3 + j*7, 8]) cube([8, 5, 6]);
      translate([2, 2, -1]) cube([30, 28, 10]);
    }
    col(C_LED) translate([15, 14, 38]) sphere(2.4);
  }
}

// ============================ PLUMA ==================================
k = [0.52*largo_pluma, 18];
module cuerpo_pluma() { L = largo_pluma; hull() { circle(8.5); translate(k) circle(10); } hull() { translate(k) circle(10); translate([L, 0]) circle(7); } }
module pluma() {
  L = largo_pluma;
  col(C_OCRE) difference() {
    perfil_y(13) cuerpo_pluma();
    for (s = [-1, 1]) translate([0, s*6, 0]) perfil_y(1.6) intersection() { offset(r = -3.5) cuerpo_pluma(); translate([12, -50]) square([L - 22, 100]); }
  }
  col(C_OCRE) perfil_y(8) hull() { translate([k[0] + 2, 28]) circle(4.5); translate([k[0] - 8, 20]) square([18, 2]); }   // oreja superior
  col(C_OCRE) perfil_y(8) hull() { translate([0.42*L, -2]) circle(4.5); translate([0.42*L + 5, 6]) circle(4); }        // oreja inferior
  // bloque negro del costado (como el del carrito) y rótulo TRUCK en rojo/negro
  col(C_NEGRO) for (s = [-1, 1]) translate([k[0] - 18, s*6.6 - 1, 8]) cube([8, 2, 8]);
  col(C_ROJO) for (s = [-1, 1]) rotulo("TRUCK", 5, [k[0] + 22, s*6.4, 14], s, 0.6);
  perno([0, 0, 0], 16, 2.8);
  perno([L, 0, 0], 14, 2.5);
  perno([k[0] + 2, 0, 28], 10, 1.8);
  perno([0.42*L, 0, -2], 10, 1.8);
}

// =========================== BALANCIN ================================
module cuerpo_balancin() { L = largo_balancin; hull() { translate([-14, 12]) circle(5.5); circle(7.5); translate([0.4*L, 4]) circle(6.5); translate([L, 0]) circle(5.5); } }
module balancin() {
  L = largo_balancin;
  col(C_OCRE) difference() {
    perfil_y(10) cuerpo_balancin();
    for (x = [0.45*L, 0.65*L]) translate([x, 0, 2]) rotate([90, 0, 0]) cylinder(r = 1.8, h = 20, center = true);
  }
  col(C_OCRE) perfil_y(7) hull() { translate([6, 11]) circle(3.6); translate([0, 5]) square([12, 2]); }
  perno([0, 0, 0], 14, 2.5);
  perno([-14, 0, 12], 12, 1.8);
  perno([6, 0, 11], 10, 1.6);
  perno([L, 0, 0], 12, 2);
}

// =========================== CUCHARON ================================
module cucharon() {
  Wc = ancho_cucharon; c = [19, -4]; Rc = 19; t = 1.8;
  p = c + Rc*[cos(-60), sin(-60)];
  dir = [cos(210), 0, sin(210)];
  e = [2, 13];
  col(C_METAL) {
    perfil_y(Wc) arco(c, Rc, -60, 150, t);
    for (s = [-1, 1]) translate([0, s*(Wc/2 - 0.8), 0]) perfil_y(1.6) polygon([for (a = [-60:5:150]) c + Rc*[cos(a), sin(a)]]);
    for (s = [-1, 1]) translate([0, s*5.5, 0]) perfil_y(2.4) difference() { hull() { circle(5); translate(e) circle(4); translate([12, 13]) circle(3.4); } circle(1.8); }
  }
  col(C_METAL) {
    perfil_y(Wc) hull() { translate(p) circle(1.4); translate(p + 3*[cos(210), sin(210)]) circle(0.9); }
    for (i = [0:4]) { y = -Wc/2 + Wc/10 + i*Wc/5; b3 = [p[0], y, p[1]]; hull() { translate(b3) cube([4, 4, 2.4], center = true); translate(b3 + 10*dir) sphere(0.9); } }
  }
  perno([0, 0, 0], 16, 1.8);
  perno([e[0], 0, e[1]], 14, 1.5);
}

// =========================== ENSAMBLE ================================
module ensamble() {
  chasis();
  for (s = [-1, 1]) translate([0, s*separacion_orugas/2, R + T]) oruga_completa();
  translate([0, 0, altura_tornamesa]) rotate([0, 0, giro_cabina]) {
    tornamesa(); cabina();
    translate(pivote_pluma) rotate([0, -ang_pluma, 0]) {
      pluma();
      translate([largo_pluma, 0, 0]) rotate([0, -ang_balancin, 0]) {
        balancin();
        translate([largo_balancin, 0, 0]) rotate([0, -ang_cucharon, 0]) cucharon();
      }
    }
  }
}

if      (parte == "chasis")      chasis();
else if (parte == "banda")       banda();
else if (parte == "motriz")      motriz();
else if (parte == "tensora")     tensora();
else if (parte == "rodillo")     rodillo();
else if (parte == "rodillo_sup") rodillo_sup();
else if (parte == "tornamesa")   tornamesa();
else if (parte == "cabina")      cabina();
else if (parte == "pluma")       pluma();
else if (parte == "balancin")    balancin();
else if (parte == "cucharon")    cucharon();
else                             ensamble();
