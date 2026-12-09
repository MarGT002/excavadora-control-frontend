import {
  Scene, PerspectiveCamera, WebGLRenderer, Group, Mesh, BoxGeometry, CylinderGeometry, SphereGeometry, TorusGeometry,
  PlaneGeometry, MeshStandardMaterial, MeshBasicMaterial, HemisphereLight, DirectionalLight, SpotLight, Color, GridHelper,
  BufferGeometry, BufferAttribute, Line, LineBasicMaterial, SRGBColorSpace, PCFSoftShadowMap, Object3D, OrbitControls
} from '../vendor/three-bundle.min.js';

/**
 * Vista 3D de la excavadora con three.js. Solo dibuja: el estado viene de TwinEngine (sin red ni lógica de comandos).
 *
 *   const view = new ExcavatorView(contenedor);
 *   view.render(twin.state, performance.now());   // cada cuadro
 *   view.follow = true;  view.resetCamera();  view.dispose();
 *
 * Modelo procedural (no se cargan archivos): orugas, tornamesa, cabina giratoria, brazo, balancín y cucharón.
 * Ejes: el vehículo avanza hacia su +Z local; heading gira el chasis; cabin gira solo la parte superior.
 */
const YELLOW = 0xf5b301;
const DARK = 0x23262d;
const STEEL = 0x6b7280;
const TRAIL_MAX = 600;
const BOOM_FLOOR = (-8 * Math.PI) / 180;   // con el brazo más abajo el cucharón tocaría el suelo

export class ExcavatorView {
  follow = true;
  #el; #renderer; #scene; #camera; #controls; #ro; #themeObs;
  #parts = {};
  #rings = [];
  #puffs = [];
  #trail; #trailPos; #trailN = 0; #lastTrail = null;
  #prev = null;
  #lastT = null;

  constructor(container) {
    this.#el = container;
    const r = new WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'low-power' });
    r.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    r.outputColorSpace = SRGBColorSpace;
    r.shadowMap.enabled = true;
    r.shadowMap.type = PCFSoftShadowMap;
    r.domElement.setAttribute('role', 'img');
    r.domElement.setAttribute('aria-label', 'Modelo 3D de la excavadora que replica los movimientos recibidos por WSS');
    container.append(r.domElement);
    this.#renderer = r;

    const scene = new Scene();
    this.#scene = scene;
    const cam = new PerspectiveCamera(45, 1, 0.1, 200);
    cam.position.set(5.5, 4.2, -6);
    this.#camera = cam;
    const ctl = new OrbitControls(cam, r.domElement);
    ctl.enableDamping = true;
    ctl.minDistance = 3;
    ctl.maxDistance = 22;
    ctl.maxPolarAngle = Math.PI * 0.48;
    ctl.target.set(0, 0.6, 0);
    this.#controls = ctl;

    scene.add(new HemisphereLight(0xdbeafe, 0x3f3a2e, 1.1));
    const sun = new DirectionalLight(0xffffff, 2.2);
    sun.position.set(6, 10, -4);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 1, far: 30 });
    scene.add(sun);

    this.#buildGround();
    this.#buildExcavator();
    this.#buildTrail();
    this.#applyTheme();

    this.#ro = new ResizeObserver(() => this.#resize());
    this.#ro.observe(container);
    this.#resize();
    this.#themeObs = new MutationObserver(() => this.#applyTheme());
    this.#themeObs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  }

  static supported() {
    try {
      const c = document.createElement('canvas');
      return Boolean(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl')));
    } catch { return false; }
  }

  resetCamera() {
    const p = this.#parts.root.position;
    this.#camera.position.set(p.x + 5.5, 4.2, p.z - 6);
    this.#controls.target.set(p.x, 0.6, p.z);
  }

  clearTrail() { this.#trailN = 0; this.#lastTrail = null; this.#trail.geometry.setDrawRange(0, 0); }

  /** Dibuja un cuadro con el estado del gemelo. */
  render(s, now) {
    const P = this.#parts;
    const dt = this.#lastT === null ? 0 : Math.min(0.1, (now - this.#lastT) / 1000);
    this.#lastT = now;

    // Posición, rumbo y movimiento de orugas (los rodillos giran según el avance de cada lado)
    const prev = this.#prev ?? { x: s.x, z: s.z, heading: s.heading };
    const moved = Math.hypot(s.x - prev.x, s.z - prev.z) * Math.sign(Math.cos(s.heading) * (s.z - prev.z) + Math.sin(s.heading) * (s.x - prev.x) || 1);
    const dturn = s.heading - prev.heading;
    const left = moved - dturn * 0.65;
    const right = moved + dturn * 0.65;
    for (const w of P.rollersL) w.rotation.x += left / 0.14;
    for (const w of P.rollersR) w.rotation.x += right / 0.14;
    this.#prev = { x: s.x, z: s.z, heading: s.heading };
    P.root.position.set(s.x, 0, s.z);
    P.root.rotation.y = s.heading;

    // Demo: solo representación visual (balanceo de cabina y brazo); no altera el estado
    const sway = s.demo ? Math.sin(s.demoT * Math.PI * 6) * 0.35 : 0;
    const bob = s.demo ? Math.sin(s.demoT * Math.PI * 4) * 0.25 : 0;
    P.turret.rotation.y = s.cabin + sway;
    P.boom.rotation.x = -Math.max(BOOM_FLOOR, s.boom + bob);   // nunca atraviesa el suelo

    // Luces
    P.headMat.emissiveIntensity = s.lights ? 2.5 : 0;
    P.spotL.intensity = s.lights ? 18 : 0;
    P.spotR.intensity = s.lights ? 18 : 0;
    // Encendido: baliza y humo del escape
    P.beaconMat.emissiveIntensity = s.power || s.demo ? 1.5 + Math.sin(now / 120) * 1 : 0;
    P.beacon.rotation.y = now / 300;
    if ((s.power || s.demo) && Math.random() < dt * 6) this.#puff();
    this.#animatePuffs(dt);
    // Bocina: ondas
    if (s.horn && (!this.#rings.length || this.#rings[this.#rings.length - 1].userData.t > 0.25)) this.#ring();
    this.#animateRings(dt);

    // Rastro del recorrido
    if (!this.#lastTrail || Math.hypot(s.x - this.#lastTrail.x, s.z - this.#lastTrail.z) > 0.05) this.#addTrail(s.x, s.z);

    // Cámara: sigue al vehículo sin quitarle el control al usuario
    if (this.follow) {
      const t = this.#controls.target;
      const dx = s.x - t.x;
      const dz = s.z - t.z;
      if (Math.abs(dx) > 1e-4 || Math.abs(dz) > 1e-4) {
        t.x += dx; t.z += dz;
        this.#camera.position.x += dx; this.#camera.position.z += dz;
      }
    }
    this.#controls.update();
    this.#renderer.render(this.#scene, this.#camera);
  }

  dispose() {
    this.#ro.disconnect();
    this.#themeObs.disconnect();
    this.#controls.dispose();
    this.#scene.traverse((o) => { o.geometry?.dispose?.(); if (o.material) [].concat(o.material).forEach((m) => m.dispose()); });
    this.#renderer.dispose();
    this.#renderer.domElement.remove();
  }

  // ---------------------------------------------------------------- construcción
  #buildGround() {
    const g = new Mesh(new PlaneGeometry(40, 40), new MeshStandardMaterial({ color: 0x8b7d63, roughness: 1 }));
    g.rotation.x = -Math.PI / 2;
    g.receiveShadow = true;
    this.#scene.add(g);
    this.#parts.ground = g;
    const grid = new GridHelper(12, 12, 0x000000, 0x000000);
    grid.material.opacity = 0.18;
    grid.material.transparent = true;
    grid.position.y = 0.002;
    this.#scene.add(grid);
    // Marca del origen (punto de partida)
    const o = new Mesh(new TorusGeometry(0.25, 0.02, 8, 32), new MeshBasicMaterial({ color: 0x60a5fa }));
    o.rotation.x = -Math.PI / 2;
    o.position.y = 0.01;
    this.#scene.add(o);
  }

  #buildExcavator() {
    const P = this.#parts;
    const yellow = new MeshStandardMaterial({ color: YELLOW, roughness: 0.55, metalness: 0.15 });
    const dark = new MeshStandardMaterial({ color: DARK, roughness: 0.9 });
    const steel = new MeshStandardMaterial({ color: STEEL, roughness: 0.5, metalness: 0.6 });
    const glass = new MeshStandardMaterial({ color: 0x1e3a5f, roughness: 0.15, metalness: 0.4, transparent: true, opacity: 0.85 });
    const box = (w, h, d, m, x = 0, y = 0, z = 0) => { const b = new Mesh(new BoxGeometry(w, h, d), m); b.position.set(x, y, z); b.castShadow = true; b.receiveShadow = true; return b; };

    const root = new Group();
    this.#scene.add(root);
    P.root = root;

    // Tren de rodaje: dos orugas con rodillos
    P.rollersL = [];
    P.rollersR = [];
    for (const side of [-1, 1]) {
      const track = new Group();
      track.position.x = side * 0.68;
      track.add(box(0.42, 0.42, 2.3, dark, 0, 0.24, 0));
      for (let i = 0; i < 6; i++) {
        const w = new Mesh(new CylinderGeometry(0.14, 0.14, 0.44, 14), steel);
        w.rotation.z = Math.PI / 2;
        const holder = new Object3D();
        holder.position.set(0, 0.2, -0.95 + i * 0.38);
        holder.add(w);
        w.castShadow = true;
        // marca para ver el giro
        const mark = box(0.45, 0.04, 0.06, yellow, 0, 0, 0.12);
        w.add(mark);
        mark.rotation.z = -Math.PI / 2;
        track.add(holder);
        (side < 0 ? P.rollersR : P.rollersL).push(holder);
      }
      root.add(track);
    }
    root.add(box(0.95, 0.25, 1.7, dark, 0, 0.32, 0));                       // bastidor
    const turntable = new Mesh(new CylinderGeometry(0.55, 0.6, 0.12, 24), steel);
    turntable.position.y = 0.5;
    root.add(turntable);

    // Superestructura giratoria (cabina)
    const turret = new Group();
    turret.position.y = 0.56;
    root.add(turret);
    P.turret = turret;
    turret.add(box(1.5, 0.32, 1.9, yellow, 0, 0.16, -0.1));                 // plataforma
    turret.add(box(1.5, 0.45, 0.45, dark, 0, 0.5, -0.85));                  // contrapeso
    turret.add(box(0.8, 0.4, 0.9, yellow, -0.33, 0.52, -0.35));             // cofre del motor
    const cab = new Group();
    cab.position.set(0.38, 0.32, 0.35);
    turret.add(cab);
    cab.add(box(0.62, 0.8, 0.75, yellow, 0, 0.4, 0));
    cab.add(box(0.56, 0.42, 0.02, glass, 0, 0.5, 0.38));                    // parabrisas
    cab.add(box(0.02, 0.38, 0.55, glass, 0.31, 0.5, 0));                    // ventana lateral
    cab.add(box(0.66, 0.05, 0.8, dark, 0, 0.82, 0));                        // techo
    const pipe = new Mesh(new CylinderGeometry(0.04, 0.04, 0.45, 10), steel);
    pipe.position.set(-0.55, 0.92, -0.5);
    turret.add(pipe);
    P.exhaust = pipe;

    // Faros (se encienden con LUCES)
    P.headMat = new MeshStandardMaterial({ color: 0xfff7d6, emissive: 0xfff2b0, emissiveIntensity: 0 });
    for (const x of [-0.18, 0.18]) cab.add(box(0.12, 0.08, 0.04, P.headMat, x, 0.72, 0.4));
    const mkSpot = (x) => {
      const sp = new SpotLight(0xfff2c0, 0, 9, Math.PI / 6, 0.5, 1.2);
      sp.position.set(x, 1.1, 0.75);
      sp.target.position.set(x, 0, 4);
      turret.add(sp, sp.target);
      return sp;
    };
    P.spotL = mkSpot(0.2);
    P.spotR = mkSpot(0.56);

    // Baliza (se enciende con ENCENDER)
    P.beaconMat = new MeshStandardMaterial({ color: 0xf97316, emissive: 0xf97316, emissiveIntensity: 0, transparent: true, opacity: 0.9 });
    const beacon = new Mesh(new CylinderGeometry(0.07, 0.09, 0.12, 12), P.beaconMat);
    beacon.position.set(0, 0.91, -0.15);
    cab.add(beacon);
    P.beacon = beacon;
    P.cab = cab;

    // Brazo (pluma) -> balancín -> cucharón
    const boom = new Group();
    boom.position.set(-0.15, 0.45, 0.7);
    turret.add(boom);
    P.boom = boom;
    const boomArm = box(0.2, 0.22, 1.7, yellow, 0, 0, 0.85);
    boomArm.rotation.x = -0.35;
    boomArm.position.y = 0.3;
    boom.add(boomArm);
    const stick = new Group();
    stick.position.set(0, 0.6, 1.62);
    boom.add(stick);
    const stickArm = box(0.16, 0.18, 1.2, yellow, 0, 0, 0.5);
    stick.rotation.x = 1.0;
    stick.add(stickArm);
    const bucket = new Group();
    bucket.position.set(0, 0, 1.1);
    bucket.rotation.x = 0.5;
    stick.add(bucket);
    bucket.add(box(0.5, 0.32, 0.36, dark, 0, -0.1, 0.12));
    for (let i = -2; i <= 2; i++) bucket.add(box(0.05, 0.05, 0.14, steel, i * 0.1, -0.28, 0.26));
    const piston = new Mesh(new CylinderGeometry(0.05, 0.05, 0.8, 10), steel);
    piston.rotation.x = Math.PI / 2 - 0.6;
    piston.position.set(0, 0.05, 0.4);
    boom.add(piston);
  }

  #buildTrail() {
    this.#trailPos = new Float32Array(TRAIL_MAX * 3);
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(this.#trailPos, 3));
    g.setDrawRange(0, 0);
    this.#trail = new Line(g, new LineBasicMaterial({ color: 0x60a5fa, transparent: true, opacity: 0.8 }));
    this.#trail.frustumCulled = false;
    this.#scene.add(this.#trail);
  }

  #addTrail(x, z) {
    if (this.#trailN >= TRAIL_MAX) { this.#trailPos.copyWithin(0, 3); this.#trailN = TRAIL_MAX - 1; }
    this.#trailPos.set([x, 0.015, z], this.#trailN * 3);
    this.#trailN++;
    this.#lastTrail = { x, z };
    this.#trail.geometry.setDrawRange(0, this.#trailN);
    this.#trail.geometry.attributes.position.needsUpdate = true;
  }

  #ring() {
    const m = new Mesh(new TorusGeometry(0.3, 0.025, 8, 40), new MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.9 }));
    m.rotation.x = -Math.PI / 2;
    m.userData.t = 0;
    const p = this.#parts.root.position;
    m.position.set(p.x, 1.7, p.z);
    this.#scene.add(m);
    this.#rings.push(m);
  }

  #animateRings(dt) {
    for (const r of this.#rings) {
      r.userData.t += dt;
      const k = 1 + r.userData.t * 5;
      r.scale.set(k, k, k);
      r.material.opacity = Math.max(0, 0.9 - r.userData.t * 1.2);
    }
    while (this.#rings.length && this.#rings[0].userData.t > 0.8) {
      const r = this.#rings.shift();
      this.#scene.remove(r); r.geometry.dispose(); r.material.dispose();
    }
  }

  #puff() {
    const m = new Mesh(new SphereGeometry(0.07, 8, 8), new MeshBasicMaterial({ color: 0x9ca3af, transparent: true, opacity: 0.6 }));
    this.#parts.exhaust.updateWorldMatrix(true, false);
    m.position.setFromMatrixPosition(this.#parts.exhaust.matrixWorld);
    m.position.y += 0.25;
    m.userData.t = 0;
    this.#scene.add(m);
    this.#puffs.push(m);
  }

  #animatePuffs(dt) {
    for (const p of this.#puffs) {
      p.userData.t += dt;
      p.position.y += dt * 0.6;
      p.scale.setScalar(1 + p.userData.t * 2);
      p.material.opacity = Math.max(0, 0.6 - p.userData.t * 0.5);
    }
    while (this.#puffs.length && this.#puffs[0].userData.t > 1.2) {
      const p = this.#puffs.shift();
      this.#scene.remove(p); p.geometry.dispose(); p.material.dispose();
    }
  }

  #applyTheme() {
    const light = document.documentElement.dataset.theme === 'light';
    this.#scene.background = new Color(light ? 0xdfe7f2 : 0x0f1424);
    this.#parts.ground.material.color.set(light ? 0xc9b991 : 0x5b5242);
  }

  #resize() {
    const w = Math.max(1, this.#el.clientWidth);
    const h = Math.max(1, this.#el.clientHeight);
    this.#renderer.setSize(w, h, false);
    this.#renderer.domElement.style.width = '100%';
    this.#renderer.domElement.style.height = '100%';
    this.#camera.aspect = w / h;
    this.#camera.updateProjectionMatrix();
  }
}
