"""Arma excavadora_970.glb a partir de las piezas STL exportadas de excavadora_970.scad.

Cada pieza se exporta por color (para conservar los materiales) con su pasador en el origen.
Aquí se convierten a metros y a los ejes de Three.js/glTF, se crea la jerarquía cinemática con
nombres estables y se agregan los anclajes de los pistones (nodos vacíos).

  scad:  +X adelante, +Y izquierda, +Z arriba, 1 u = 0.5 mm
  glTF:  +Z adelante, +X izquierda, +Y arriba, metros

Uso:  python3 armar_glb.py <carpeta_stl> <salida.glb>
"""
import sys, math, glob, os
import numpy as np
import trimesh
from trimesh.visual.material import PBRMaterial

S = 0.0005                                   # u -> m
E, R, T, SEP = 96, 12, 3, 74                 # orugas (u), deben coincidir con el .scad
ALT = 34                                     # altura_tornamesa
P = (46, -4, 4)                              # pivote_pluma
LP, LB = 146, 66                             # largo_pluma, largo_balancin
K0 = 0.52 * LP                               # rodilla de la pluma
POSE = {"boom": 33, "stick": -120, "bucket": -35}   # pose inicial (grados, convención del .scad)

# material por color: (nombre, metalness, roughness)
MAT = {
    "C8862A": ("ocre", 0.15, 0.55), "2A2A2A": ("negro", 0.1, 0.6), "1C1C1C": ("goma", 0.0, 0.95),
    "4C4F54": ("gris", 0.3, 0.6), "6E757B": ("metal", 0.7, 0.4), "B5B9BD": ("acero", 0.85, 0.3),
    "E6E3DA": ("blanco", 0.0, 0.7), "3C3F44": ("jaula", 0.2, 0.6), "E6EE3A": ("led", 0.0, 0.3), "B3262A": ("rojo", 0.1, 0.5),
}

def srgb_to_lin(c):
    c = c / 255.0
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)

def material(hexc):
    name, met, rough = MAT[hexc]
    rgb = srgb_to_lin(np.array([int(hexc[i:i + 2], 16) for i in (0, 2, 4)], float))
    m = PBRMaterial(name=name, baseColorFactor=[*rgb, 1.0], metallicFactor=met, roughnessFactor=rough)
    if name == "led":
        m.emissiveFactor = [0.0, 0.0, 0.0]   # se enciende desde Three.js
    return m

def v(x, y, z):            # punto del .scad -> glTF (m)
    return np.array([y, z, x], float) * S

def T_(x=0, y=0, z=0, rx_deg=0.0):
    """Transformación local: traslación (coordenadas scad) + giro sobre el eje transversal (convención del .scad)."""
    M = trimesh.transformations.rotation_matrix(math.radians(-rx_deg), [1, 0, 0])
    M[:3, 3] = v(x, y, z)
    return M

def load_part(folder, part):
    out = []
    for f in sorted(glob.glob(os.path.join(folder, f"{part}__*.stl"))):
        hexc = os.path.basename(f).split("__")[1][:6]
        m = trimesh.load(f, force="mesh")
        if m.is_empty:
            continue
        m.vertices = np.column_stack([m.vertices[:, 1], m.vertices[:, 2], m.vertices[:, 0]]) * S
        m.merge_vertices()
        m.visual = trimesh.visual.TextureVisuals(material=material(hexc))
        out.append((MAT[hexc][0], m))
    if not out:
        raise SystemExit(f"Faltan STL de la pieza {part}")
    return out

def main(folder, dst):
    sc = trimesh.Scene()
    g = sc.graph
    def node(name, parent, M):
        g.update(frame_from=parent, frame_to=name, matrix=M)
    def meshes(name, part, parent):
        node(name, parent, np.eye(4))
        for cname, m in load_part(folder, part):
            sc.add_geometry(m, node_name=f"{name}_{cname}", geom_name=f"{name}_{cname}", parent_node_name=name)

    root = sc.graph.base_frame
    node("excavator", root, np.eye(4))
    meshes("chassis", "chasis", "excavator")
    wheels = [("sprocket", "motriz", (-E / 2, 0, 0)), ("idler", "tensora", (E / 2, 0, 0))]
    wheels += [(f"roller_{i}", "rodillo", (x * E / 4.2, 0, -R + 5)) for i, x in enumerate([-1.5, -0.5, 0.5, 1.5])]
    wheels += [(f"roller_top_{i}", "rodillo_sup", (x * E / 3, 0, R - 4)) for i, x in enumerate([-0.5, 0.5])]
    for side, sy in (("left", 1), ("right", -1)):
        tn = f"track_{side}"
        node(tn, "excavator", T_(0, sy * SEP / 2, R + T))
        meshes(f"{tn}_belt", "banda", tn)
        for wname, part, (x, y, z) in wheels:
            wn = f"{tn}_{wname}"
            node(wn, tn, T_(x, y, z))
            meshes(f"{wn}_mesh", part, wn)
    node("turret_pivot", "excavator", T_(0, 0, ALT))
    meshes("turret", "tornamesa", "turret_pivot")
    meshes("cab", "cabina", "turret_pivot")
    node("anchor_boom_cyl_base", "turret_pivot", T_(52, P[1], -2))
    node("boom_pivot", "turret_pivot", T_(*P, rx_deg=POSE["boom"]))
    meshes("boom", "pluma", "boom_pivot")
    node("anchor_boom_cyl_rod", "boom_pivot", T_(0.42 * LP, 0, -2))
    node("anchor_stick_cyl_base", "boom_pivot", T_(K0 + 2, 0, 28))
    node("stick_pivot", "boom_pivot", T_(LP, 0, 0, rx_deg=POSE["stick"]))
    meshes("stick", "balancin", "stick_pivot")
    node("anchor_stick_cyl_rod", "stick_pivot", T_(-14, 0, 12))
    node("anchor_bucket_cyl_base", "stick_pivot", T_(6, 0, 11))
    node("bucket_pivot", "stick_pivot", T_(LB, 0, 0, rx_deg=POSE["bucket"]))
    meshes("bucket", "cucharon", "bucket_pivot")
    node("anchor_bucket_cyl_rod", "bucket_pivot", T_(2, 0, 13))
    data = sc.export(file_type="glb")
    open(dst, "wb").write(data)
    b = sc.bounds
    print(f"{dst}: {len(data)/1024:.0f} KB, {sum(len(m.faces) for m in sc.geometry.values())} triángulos")
    print("medidas (m)  ancho x alto x largo:", np.round(b[1] - b[0], 4))

if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
