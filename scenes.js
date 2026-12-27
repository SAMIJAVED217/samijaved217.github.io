/* The 3D scenes: the flying-and-driving town (planner.js), the mapping wheelchair (mapper.js), and the wafer-transfer SCARA arm. */
{
  const $ = i => document.getElementById(i);
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const YELLOW = 0xffc726, INK = 0x1b1710, WHITE = 0xffffff, COBALT = 0x2338d6, RED = 0xe0301e;
  const ease = t => t * t * (3 - 2 * t);
  const lin = c => new THREE.Color(c).convertSRGBToLinear();
  const mat = (color, extra) => new THREE.MeshStandardMaterial({ color: lin(color), roughness: 0.62, metalness: 0.05, ...extra });
  const mesh = (geo, m, x, y, z, parent) => {
    const o = new THREE.Mesh(geo, m);
    o.position.set(x, y, z); o.castShadow = o.receiveShadow = true;
    parent.add(o); return o;
  };
  const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
  const cyl = (r, h, r2 = r) => new THREE.CylinderGeometry(r, r2, h, 40);

  // Shared stage: renderer, lights, drag to orbit, runs only while visible.
  function stage(holder, o) {
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
    renderer.outputEncoding = THREE.sRGBEncoding;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    const canvas = renderer.domElement;
    holder.prepend(canvas);
    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(30, 1, 0.1, 200);
    scene.add(new THREE.HemisphereLight(0xffffff, lin(o.bounce), 0.72));
    const sun = new THREE.DirectionalLight(0xffffff, 0.72);
    sun.position.set(-9, 17, 8); sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.03;
    Object.assign(sun.shadow.camera, { left: -o.span, right: o.span, top: o.span, bottom: -o.span, near: 1, far: 45 });
    scene.add(sun);
    let yaw = o.yaw, pitch = o.pitch, visible = false, last = 0, moved = 0, held = null;
    const api = { scene, camera, canvas, renderer, frame: () => {}, tap: () => {} };
    const aim = () => {
      const a = camera.aspect, r = o.dist * Math.max(1, o.fit / a);
      camera.position.set(o.look[0] + r * Math.sin(yaw) * Math.cos(pitch), o.look[1] + r * Math.sin(pitch), o.look[2] + r * Math.cos(yaw) * Math.cos(pitch));
      camera.lookAt(...o.look);
    };
    api.draw = () => { aim(); renderer.render(scene, camera); };
    const sizer = new ResizeObserver(() => {
      const w = holder.clientWidth, h = holder.clientHeight;
      if (!w || !h) return;
      renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); api.draw();
    });
    sizer.observe(holder);
    const loop = now => {
      if (!visible || document.hidden) { last = 0; return; }
      const dt = last ? Math.min((now - last) / 1000, 0.05) : 0;
      last = now; api.frame(dt); api.draw(); requestAnimationFrame(loop);
    };
    const wake = () => { if (visible && !document.hidden && !last) { last = performance.now(); requestAnimationFrame(loop); } };
    const watcher = new IntersectionObserver(e => { visible = e[e.length - 1].isIntersecting; wake(); });
    watcher.observe(holder);
    document.addEventListener('visibilitychange', wake);
    const ray = new THREE.Raycaster();
    api.cast = e => {
      const b = canvas.getBoundingClientRect();
      ray.setFromCamera({ x: (e.clientX - b.left) / b.width * 2 - 1, y: 1 - (e.clientY - b.top) / b.height * 2 }, camera);
      return ray;
    };
    canvas.addEventListener('pointerdown', e => { held = [e.clientX, e.clientY]; moved = 0; });
    addEventListener('pointermove', e => {
      if (!held) return;
      const dx = e.clientX - held[0], dy = e.clientY - held[1];
      held = [e.clientX, e.clientY]; moved += Math.abs(dx) + Math.abs(dy);
      if (moved > 5) { yaw -= dx * 0.006; pitch = Math.min(1.35, Math.max(0.3, pitch + dy * 0.004)); }
    });
    canvas.addEventListener('pointerup', e => { if (held && moved <= 5) api.tap(e); });
    for (const k of ['pointerup', 'pointercancel']) addEventListener(k, () => { held = null; });
    api.turn = a => { yaw += a; api.draw(); };
    holder.classList.add('live');
    return api;
  }

  /* ---------- Town: vehicles that drive and fly ---------- */
  function town() {
    const P = window.Planner, STEP = 0.6, AIR = [0, 2.5, 3.7];
    const at = v => { const p = P.pos(v); return new THREE.Vector3(p.x - 7.5, AIR[p.y], p.z - 6); };
    const s = stage($('town'), { bounce: 0xd99a00, span: 12, yaw: 0.5, pitch: 0.8, dist: 34, fit: 1.35, look: [0, 0.9, 0.3] });
    const { scene } = s;
    const many = (geo, m, list, shadow = true) => { // identical parts drawn together, light on phones
      const o = new THREE.InstancedMesh(geo, m, list.length), t = new THREE.Matrix4();
      list.forEach(([x, y, z, sx = 1, sy = 1, sz = 1], i) => o.setMatrixAt(i, t.makeScale(sx, sy, sz).setPosition(x, y, z)));
      o.castShadow = shadow; o.receiveShadow = true; scene.add(o); return o;
    };
    // Two banks, the river between them, roads and the bridge.
    const land = mat(0xffd766), road = mat(0xfff8e3), water = mat(0x8fa8ff, { roughness: 0.25 });
    mesh(box(7.3, 0.4, 13.6), land, -4.65, -0.26, 0, scene); mesh(box(7.3, 0.4, 13.6), land, 4.65, -0.26, 0, scene);
    mesh(box(2, 0.2, 13.6), water, 0, -0.36, 0, scene);
    const picker = new THREE.Mesh(new THREE.PlaneGeometry(17, 14).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ visible: false }));
    scene.add(picker);
    const strips = [];
    for (const z of [0, 3, 6, 9, 12]) for (const x of [-4.5, 4.5]) strips.push([x, -0.045, z - 6, 6.9, 1, 0.9]);
    for (const x of [0, 3, 6, 9, 12, 15]) strips.push([x - 7.5, -0.05, 0, 0.9, 1, 12.9]);
    many(box(1, 0.06, 1), road, strips, false);
    mesh(box(2.3, 0.1, 0.95), road, 0, -0.05, 0, scene);
    for (const z of [-0.52, 0.52]) mesh(box(2.3, 0.16, 0.07), mat(INK), 0, 0.06, z, scene);
    // Buildings on the blocks.
    let seed = 23;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const pale = [], warm = [], roofs = [];
    for (const bx of [0, 3, 9, 12]) for (const bz of [0, 3, 6, 9]) {
      const cx = bx + 1.5 - 7.5, cz = bz + 1.5 - 6, kind = rnd();
      if (kind < 0.3) for (const dx of [-0.47, 0.47]) for (const dz of [-0.47, 0.47]) { const h = 0.4 + rnd() * 0.9; (rnd() < 0.5 ? pale : warm).push([cx + dx, h / 2, cz + dz, 0.78, h, 0.78]); }
      else if (kind < 0.7) { const h = 0.7 + rnd() * 1.1; pale.push([cx - 0.42, h / 2, cz, 0.86, h, 1.7]); warm.push([cx + 0.5, 0.25, cz, 0.7, 0.5, 1.7]); roofs.push([cx - 0.42, h + 0.06, cz - 0.4, 0.4, 0.12, 0.4]); }
      else { const h = 0.5 + rnd() * 0.5; warm.push([cx, h / 2, cz, 1.72, h, 1.72]); pale.push([cx, h + 0.16, cz, 0.9, 0.32, 0.9]); }
    }
    many(box(1, 1, 1), mat(0xfffaf0), pale); many(box(1, 1, 1), mat(0xe2a312), warm); many(box(1, 1, 1), mat(INK), roofs);
    // The two layers of air lanes, as fine lines.
    const lanes = [];
    for (const y of [AIR[1], AIR[2]]) {
      for (const z of [0, 3, 6, 9, 12]) lanes.push(-7.5, y, z - 6, 7.5, y, z - 6);
      for (const x of [0, 3, 6, 9, 12, 15]) lanes.push(x - 7.5, y, -6, x - 7.5, y, 6);
    }
    scene.add(new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(lanes, 3)), new THREE.LineBasicMaterial({ color: lin(WHITE), transparent: true, opacity: 0.6 })));

    const fleet = new P.Fleet(36, 7);
    const red = lin(RED), ink = lin(INK), cobalt = lin(COBALT);
    let bots = [], followed = 0, clock = 0, running = !still;
    const G = { body: box(0.62, 0.16, 0.4), cab: box(0.34, 0.16, 0.34), arm: box(0.82, 0.04, 0.05), rotor: cyl(0.2, 0.02), hub: cyl(0.035, 0.1), wheel: cyl(0.09, 0.05).rotateX(Math.PI / 2) };
    // Parts that never move apart are joined once, so a hundred vehicles stay light to draw.
    const join = list => {
      const position = [], normal = [];
      for (const [geo, x, y, z, turn = 0, size = 1] of list) {
        const g = geo.toNonIndexed().scale(size, 1, size).rotateY(turn).translate(x, y, z);
        for (const v of g.attributes.position.array) position.push(v);
        for (const v of g.attributes.normal.array) normal.push(v);
      }
      return new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(position, 3)).setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
    };
    const four = (x, z) => [[-x, -z], [-x, z], [x, -z], [x, z]];
    const frame = join([[G.cab, 0.04, 0.34, 0], [G.arm, 0, 0.44, 0, Math.PI / 4], [G.arm, 0, 0.44, 0, -Math.PI / 4], ...four(0.3, 0.3).map(([x, z]) => [G.hub, x, 0.47, z]), ...four(0.2, 0.22).map(([x, z]) => [G.wheel, x, 0.09, z])]);
    const [spread, folded] = [1, 0.55].map(size => join(four(0.3, 0.3).map(([x, z]) => [G.rotor, x, 0.52, z, 0, size])));
    const frameMat = mat(INK);
    const disc = mat(WHITE, { transparent: true, opacity: 0.85 });
    function makeBot() {
      const g = new THREE.Group(), body = mat(COBALT);
      mesh(G.body, body, 0, 0.2, 0, g); mesh(frame, frameMat, 0, 0, 0, g);
      const rotors = [mesh(spread, disc, 0, 0, 0, g), mesh(folded, disc, 0, 0, 0, g)];
      g.scale.setScalar(1.15); scene.add(g);
      return { g, body, rotors, yaw: 0 };
    }
    const routeMat = new THREE.MeshBasicMaterial({ color: lin(COBALT), depthTest: false, transparent: true });
    let routeMesh = null;
    const flat = r => new THREE.TorusGeometry(r, 0.055, 10, 40).rotateX(Math.PI / 2);
    const ring = new THREE.Mesh(flat(0.45), routeMat), halo = new THREE.Mesh(flat(0.72), routeMat);
    scene.add(ring, halo);
    function showRoute() {
      if (routeMesh) { scene.remove(routeMesh); routeMesh.geometry.dispose(); routeMesh = null; }
      const r = fleet.robots[followed], pts = fleet.route(r).map(v => { const p = at(v); p.y += 0.1; return p; });
      ring.position.copy(at(r.goal)).y += 0.05;
      if (pts.length < 2) return;
      const path = new THREE.CurvePath();
      for (let i = 1; i < pts.length; i++) path.add(new THREE.LineCurve3(pts[i - 1], pts[i]));
      routeMesh = new THREE.Mesh(new THREE.TubeGeometry(path, pts.length * 6, 0.05, 6), routeMat);
      scene.add(routeMesh);
    }
    function sync() {
      while (bots.length > fleet.robots.length) scene.remove(bots.pop().g);
      while (bots.length < fleet.robots.length) bots.push(makeBot());
      if (followed >= bots.length) followed = 0;
      showRoute(); place(); numbers();
    }
    function place() {
      const t = Math.min(clock / STEP, 1), k = 0.6 * t + 0.4 * ease(t);
      bots.forEach((b, i) => {
        const r = fleet.robots[i], p = at(r.prev), q = at(r.cur);
        b.g.position.lerpVectors(p, q, k);
        if (Math.hypot(q.x - p.x, q.z - p.z) > 0.1) {
          let d = Math.atan2(-(q.z - p.z), q.x - p.x) - b.yaw;
          d = Math.atan2(Math.sin(d), Math.cos(d)); b.yaw += d * Math.min(1, t * 1.6);
        }
        b.g.rotation.y = b.yaw;
        const up = b.g.position.y > 0.05; // rotors open for flight
        b.rotors[0].visible = up; b.rotors[1].visible = !up;
        b.body.color.copy(r.hit ? red : cobalt);
      });
      halo.position.copy(bots[followed].g.position).y += 0.05;
    }
    const fmt = n => n.toLocaleString('en-US');
    // The page's opening line reports this simulation, so it can also go wrong.
    const live = (k, f) => { for (const e of document.querySelectorAll(`.punch [data-live=${k}]`)) f(e, !!e.closest('[lang=ko]')); };
    function headline() {
      const solo = $('modeOff').checked;
      live('count', e => { e.textContent = $('count').value; });
      live('hits', e => { e.textContent = fmt(fleet.conflicts); });
      live('hit', e => e.classList.toggle('bad', fleet.conflicts > 0));
      live('solver', (e, ko) => { e.textContent = solo ? (ko ? '솔버 없음.' : 'No solver.') : (ko ? '솔버 하나.' : 'One solver.'); });
    }
    function numbers() {
      $('aloft').textContent = fleet.flying(); $('done').textContent = fmt(fleet.done);
      $('hits').textContent = fmt(fleet.conflicts); $('hitbox').classList.toggle('bad', fleet.conflicts > 0); headline();
    }
    const crates = new Map();
    function drawCrates() {
      for (const [v, m] of crates) if (!fleet.blocked.has(v)) { scene.remove(m); crates.delete(v); }
      for (const v of fleet.blocked) if (!crates.has(v)) { const p = at(v); crates.set(v, mesh(box(0.7, 0.5, 0.7), mat(RED), p.x, 0.25, p.z, scene)); }
    }
    const say = key => { for (const n of document.querySelectorAll('#note [data-k]')) n.hidden = n.dataset.k !== key; };
    s.frame = dt => {
      if (!running) return;
      clock += dt;
      if (clock >= STEP) { clock -= STEP; fleet.step(); showRoute(); numbers(); }
      place();
    };
    s.tap = e => {
      const ray = s.cast(e), hit = ray.intersectObjects(bots.map(b => b.g), true)[0];
      if (hit) { followed = bots.findIndex(b => b.g === hit.object.parent); say('follow'); sync(); }
      else {
        const f = ray.intersectObject(picker)[0];
        if (!f) return;
        const x = Math.round(f.point.x + 7.5), z = Math.round(f.point.z + 6), shut = fleet.blocked.size;
        const out = fleet.toggleBlock(x, z);
        say(out === 'ok' && P.RIVER.includes(x) && fleet.blocked.size > shut ? 'bridge' : out);
        drawCrates(); showRoute();
      }
      s.draw();
    };
    const setRun = on => { running = on; $('play').setAttribute('aria-pressed', on); };
    $('play').onclick = () => setRun(!running);
    $('count').oninput = e => { fleet.resize(+e.target.value); $('countOut').textContent = e.target.value; sync(); s.draw(); };
    $('mu').oninput = e => { fleet.setMu(e.target.value / 100); say('mu'); showRoute(); s.draw(); };
    for (const b of document.querySelectorAll('[name=mode]')) b.onchange = () => {
      fleet.setCoordinated(b.value === 'on'); clock = 0;
      say(b.value === 'on' ? 'start' : 'solo'); setRun(true); sync();
    };
    $('left').onclick = () => s.turn(-0.4); $('right').onclick = () => s.turn(0.4);
    $('count').value = 36; $('mu').value = 50; $('modeOn').checked = true;
    for (let i = 0; i < 9; i++) fleet.step();
    fleet.zero(); clock = STEP; setRun(running); sync(); s.draw();
    window.demo = { s, fleet, refresh() { showRoute(); s.draw(); }, advance(n) { for (let i = 0; i < n; i++) { fleet.step(); clock = STEP; place(); } sync(); s.draw(); }, stop() { setRun(false); } };
  }

  /* ---------- Wafer transfer: replays the joint angles of the competition program ----------
     Poses are J1, J2 and wrist J3 in degrees. The left side is the mirror image: -J1, -J2, 300 - J3.
     Link ratio 1 : 0.731 follows from the poses themselves, which put the fork on one straight line. */
  function scara() {
    const A = 2, B = A * 0.7313, FORK = 1.0;
    const POSE = { app: [19.17, 82.37, 160.92], mid: [32.72, 60.73, 152.82], ins: [51.92, 23.71, 135], w2: [37.91, 51.44, 148.72], w1: [27.97, 68.76, 156.1], out: [10.75, 93.76, 163.88], fold: [0, 0, 150] };
    const flip = p => [-p[0], -p[1], 300 - p[2]];
    const s = stage($('scara'), { bounce: 0x9aa4ff, span: 7.5, yaw: 0.95, pitch: 0.62, dist: 21.5, fit: 1.25, look: [1.45, 0.3, 0] });
    const { scene } = s;
    const deck = mat(0xc3caff);
    mesh(box(7.4, 0.2, 10.8), deck, 1.6, -0.1, 0, scene);
    mesh(box(0.35, 0.02, 10.8), mat(INK), 3.9, 0.012, 0, scene).castShadow = false;

    // Mobile base; the arm folds forward over it.
    const dark = mat(INK), white = mat(WHITE), cobalt = mat(COBALT);
    mesh(box(4.6, 0.42, 2.3), dark, 1.4, 0.55, 0, scene); mesh(box(4.7, 0.12, 2.4), cobalt, 1.4, 0.32, 0, scene);
    for (const x of [-0.2, 3]) for (const z of [-1.25, 1.25]) mesh(cyl(0.34, 0.22), dark, x, 0.34, z, scene).rotation.x = Math.PI / 2;
    mesh(cyl(0.4, 0.5, 0.46), dark, 0, 0.95, 0, scene);

    const LOW = 1.35, GAP = 0.42, levelY = l => LOW + (l - 5) * GAP;
    const wafer = () => {
      const g = new THREE.Group();
      mesh(cyl(0.62, 0.035), mat(0x3a3f57, { metalness: 0.65, roughness: 0.22 }), 0, 0, 0, g);
      const dies = [];
      for (let i = -4; i <= 4; i++) for (let j = -4; j <= 4; j++) if (Math.hypot((Math.abs(i) + 0.5) * 0.13, (Math.abs(j) + 0.5) * 0.13) < 0.59) dies.push([i * 0.13, j * 0.13]);
      const m = new THREE.InstancedMesh(box(0.108, 0.012, 0.108), mat(WHITE, { metalness: 0.55, roughness: 0.3 }), dies.length), t = new THREE.Matrix4(), c = new THREE.Color();
      dies.forEach(([x, z], i) => { m.setMatrixAt(i, t.makeTranslation(x, 0.022, z)); m.setColorAt(i, c.setHSL(0.48 + 0.42 * (x + z + 1.1) / 2.2, 0.6, 0.6).convertSRGBToLinear()); });
      g.add(m); return g;
    };
    // Trays: where the fork ends up at the "ins" pose, on each side.
    const rad = Math.PI / 180;
    const tip = p => { const a = p[0] * rad, b = a + p[1] * rad, h = b - (p[2] - 150) * rad; return [A * Math.cos(a) + B * Math.cos(b) + FORK * Math.cos(h), A * Math.sin(a) + B * Math.sin(b) + FORK * Math.sin(h)]; };
    const [tx, tz] = tip(POSE.ins), slots = {};
    for (const side of [1, -1]) {
      const color = mat(side > 0 ? 0x2f9e63 : RED), g = new THREE.Group();
      g.position.set(tx, 0, side * tz); scene.add(g);
      mesh(box(1.7, LOW - 0.42, 1.5), white, 0, (LOW - 0.42) / 2, 0, g);
      for (const x of [-0.76, 0.76]) for (const z of [-0.65, 0.65]) mesh(box(0.1, 1.75, 0.1), color, x, LOW + 0.45, z, g);
      mesh(box(1.62, 0.1, 1.4), color, 0, LOW + 1.32, 0, g); mesh(box(1.62, 0.08, 1.4), color, 0, LOW - 0.38, 0, g);
      for (const l of [5, 6, 7]) {
        for (const x of [-0.65, 0.65]) mesh(box(0.14, 0.04, 1.2), white, x, levelY(l) - 0.04, 0, g);
        const w = wafer(); w.position.set(0, levelY(l), 0); g.add(w); slots[side * l] = w;
      }
    }
    // Arm: J1 at the column, J2 at the elbow, J3 is the wrist that keeps the fork square to the tray.
    const j1 = new THREE.Group(), j2 = new THREE.Group(), j3 = new THREE.Group();
    scene.add(j1); j1.add(j2); j2.add(j3); j2.position.x = A; j3.position.x = B;
    const mast = mesh(cyl(0.2, 2), white, 0, -0.95, 0, j1); mast.castShadow = false;
    mesh(cyl(0.38, 0.22), white, 0, 0.1, 0, j1); mesh(box(A, 0.18, 0.46), white, A / 2, 0.1, 0, j1); mesh(cyl(0.3, 0.22), white, A, 0.1, 0, j1); mesh(cyl(0.13, 0.08), cobalt, 0, 0.25, 0, j1);
    mesh(cyl(0.26, 0.14), cobalt, 0, -0.08, 0, j2); mesh(box(B, 0.12, 0.34), cobalt, B / 2, -0.08, 0, j2); mesh(cyl(0.2, 0.18), cobalt, B, -0.1, 0, j2);
    mesh(box(0.34, 0.06, 0.46), dark, 0.18, -0.2, 0, j3);
    for (const z of [-0.17, 0.17]) mesh(box(1.15, 0.04, 0.1), dark, 0.85, -0.2, z, j3);
    const load = wafer(); load.position.set(FORK, -0.16, 0); j3.add(load);

    // The program for one line of three wafers, in the order the robot runs it.
    const steps = [], M = { x: 95, w: 75, c: 38 };   // joint speeds, degrees a second on screen
    const UP = 0.17, CARRY = 0.2;
    for (const l of [5, 6, 7]) {
      const z = levelY(l) + 0.16 - 0.06, add = (key, p, h, v, ev) => steps.push({ key, p, h, v, ev, l });
      add('approach', POSE.app, z, M.x);
      add('insert', POSE.mid, z, M.x); add('insert', POSE.ins, z, M.x);
      add('lift', POSE.ins, z + UP, M.x, 'take');
      add('withdraw', POSE.w2, z + UP, M.w); add('withdraw', POSE.w1, z + UP, M.w); add('withdraw', POSE.out, z + UP, M.w);
      add('carry', flip(POSE.app), z + CARRY, M.c);
      add('place', flip(POSE.mid), z + CARRY, M.w); add('place', flip(POSE.ins), z + CARRY, M.w);
      add('lower', flip(POSE.ins), z, M.x, 'give');
      add('withdraw', flip(POSE.mid), z, M.x); add('withdraw', flip(POSE.app), z, M.x);
    }
    steps.push({ key: 'fold', p: POSE.fold, h: levelY(7) + 0.4, v: M.x, l: 7 });
    let i = 0, t = 0, from, cur, dur, moved, run = !still;
    const begin = () => {
      const n = steps[i]; from = { p: [...cur.p], h: cur.h }; t = 0;
      dur = 0.12 + Math.max(...n.p.map((v, k) => Math.abs(v - cur.p[k]))) / n.v + Math.abs(n.h - cur.h) / 0.45;
    };
    const restart = () => {
      i = 0; moved = 0; load.visible = false;
      for (const k in slots) slots[k].visible = k > 0;
      cur = { p: [...POSE.fold], h: levelY(7) + 0.4 }; begin();
    };
    const show = () => {
      const [a, b, c] = cur.p;
      j1.position.y = cur.h; j1.rotation.y = -a * rad; j2.rotation.y = -b * rad; j3.rotation.y = (c - 150) * rad;
      $('q1').textContent = a.toFixed(1) + '°'; $('q2').textContent = b.toFixed(1) + '°'; $('q3').textContent = c.toFixed(1) + '°';
      const n = steps[Math.min(i, steps.length - 1)];
      for (const e of document.querySelectorAll('#stepName [data-k]')) e.hidden = e.dataset.k !== n.key;
      $('waferNo').textContent = moved;
    };
    const tick = dt => {
      t += dt;
      const n = steps[i], k = ease(Math.min(t / dur, 1));
      cur = { p: from.p.map((v, q) => v + (n.p[q] - v) * k), h: from.h + (n.h - from.h) * k };
      if (n.ev === 'take' && k > 0.45 && !load.visible) { load.visible = true; slots[n.l].visible = false; }
      if (n.ev === 'give' && k > 0.55 && load.visible) { load.visible = false; slots[-n.l].visible = true; moved++; }
      if (t >= dur + (n.key === 'fold' ? 2 : 0)) { if (++i >= steps.length) restart(); else begin(); }
      show();
    };
    s.frame = dt => { if (run) tick(dt); };
    const press = () => $('armPlay').setAttribute('aria-pressed', run);
    $('armPlay').onclick = () => { run = !run; press(); };
    restart(); press();
    if (still) for (let n = 0; n < 60; n++) tick(0.05); else show();
    window.arm = { s, tick, tip, POSE, stop() { run = false; press(); } };
    s.draw();
  }

  // Text labels that stay beside things in a scene.
  function labels(s, holder, list) {
    const v = new THREE.Vector3(), draw = s.draw;
    s.draw = () => {
      draw();
      for (const [el, x, y, z] of list) {
        v.set(x, y, z).project(s.camera);
        el.style.transform = `translate(-50%,-50%) translate(${((v.x + 1) / 2 * holder.clientWidth).toFixed(1)}px,${((1 - v.y) / 2 * holder.clientHeight).toFixed(1)}px)`;
      }
    };
  }

  /* ---------- Exploring and mapping a room ---------- */
  function explorer() {
    const M = window.Mapping, C = M.CELL, holder = $('explore'), HALL = 0.75;
    const s = stage(holder, { bounce: 0x555a80, span: 9, yaw: 0.45, pitch: 0.95, dist: 23, fit: 1.4, look: [0, 0, 0.2] });
    const { scene } = s, sim = new M.Mapper(), n = M.W * M.H;
    const wx = x => (x - M.W / 2) * C, wz = y => (y - M.H / 2) * C;
    const deck = mesh(box(M.W * C + 0.3, 0.1, M.H * C + 0.3), mat(0x2b2619), 0, -0.07, 0, scene);
    const t = new THREE.Matrix4(), hide = new THREE.Matrix4().makeScale(0, 0, 0);
    const tiles = new THREE.InstancedMesh(box(C * 0.94, 0.03, C * 0.94), mat(0xf4efe0), n), walls = new THREE.InstancedMesh(box(C, 1, C), mat(COBALT), n);
    tiles.receiveShadow = walls.receiveShadow = walls.castShadow = true; tiles.frustumCulled = walls.frustumCulled = false;
    scene.add(tiles, walls);
    const rising = new Map();
    const at = c => [wx(c % M.W + 0.5), wz(Math.floor(c / M.W) + 0.5)];
    function cell(c) {
      const [x, z] = at(c), k = sim.state(c);
      tiles.setMatrixAt(c, k === 1 ? t.makeTranslation(x, 0, z) : hide);
      if (k === 2) { if (!rising.has(c)) rising.set(c, 0); } else { rising.delete(c); walls.setMatrixAt(c, hide); }
    }
    function grow(dt) {
      for (const [c, h] of rising) {
        if (h >= 1) continue;
        const k = still ? 1 : Math.min(1, h + dt * 4), [x, z] = at(c), y = Math.max(0.01, ease(k) * HALL);
        rising.set(c, k); walls.setMatrixAt(c, t.makeScale(1, y, 1).setPosition(x, y / 2, z)); walls.instanceMatrix.needsUpdate = true;
      }
    }
    // The real room, shown only on request.
    const real = [];
    for (let c = 0; c < n; c++) if (sim.truth[c]) real.push(c);
    const ghost = new THREE.InstancedMesh(box(C, HALL, C), new THREE.MeshBasicMaterial({ color: lin(YELLOW), transparent: true, opacity: 0.22, depthWrite: false }), real.length);
    real.forEach((c, i) => { const [x, z] = at(c); ghost.setMatrixAt(i, t.makeTranslation(x, HALL / 2, z)); });
    ghost.visible = false; scene.add(ghost);
    // Laser rays, planned path, goal.
    const rayPos = new Float32Array(180 * 6), rayGeo = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(rayPos, 3));
    const rays = new THREE.LineSegments(rayGeo, new THREE.LineBasicMaterial({ color: lin(0xff5a48), transparent: true, opacity: 0.5 })); rays.frustumCulled = false; scene.add(rays);
    const dots = new THREE.InstancedMesh(new THREE.SphereGeometry(0.045, 8, 6), new THREE.MeshBasicMaterial({ color: lin(0xe09a00) }), 200); dots.frustumCulled = false; scene.add(dots);
    const flag = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.04, 8, 30).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: lin(0xe09a00) })); scene.add(flag);
    // The wheelchair, with its LiDAR on a mast.
    const chair = new THREE.Group(), dark = mat(INK), blue = mat(COBALT), pale = mat(WHITE);
    mesh(box(0.34, 0.06, 0.34), blue, 0, 0.3, 0, chair); mesh(box(0.06, 0.36, 0.34), blue, -0.17, 0.48, 0, chair);
    for (const z of [-0.2, 0.2]) { mesh(cyl(0.2, 0.04), dark, -0.04, 0.2, z, chair).rotation.x = Math.PI / 2; mesh(cyl(0.07, 0.04), dark, 0.2, 0.07, z * 0.8, chair).rotation.x = Math.PI / 2; mesh(box(0.3, 0.04, 0.04), pale, 0.02, 0.44, z, chair); }
    mesh(box(0.1, 0.03, 0.26), pale, 0.26, 0.1, 0, chair); mesh(cyl(0.018, 0.7), dark, -0.2, 0.85, 0, chair);
    const lidar = mesh(cyl(0.075, 0.08), mat(RED), -0.2, 1.22, 0, chair); mesh(box(0.05, 0.05, 0.02), pale, 0.06, 0, 0, lidar);
    chair.scale.setScalar(1.2); scene.add(chair);
    let run = !still, clock = 0, yaw = 0;
    const say = k => { for (const e of document.querySelectorAll('#exploreNote [data-k]')) e.hidden = e.dataset.k !== k; };
    function show(dt) {
      for (const c of sim.changed) cell(c);
      if (sim.changed.length) tiles.instanceMatrix.needsUpdate = walls.instanceMatrix.needsUpdate = true;
      sim.changed = []; grow(dt);
      sim.rays.forEach(([x, y], i) => { rayPos.set([wx(sim.x), 0.5, wz(sim.y), wx(x), 0.5, wz(y)], i * 6); });
      rayGeo.attributes.position.needsUpdate = true;
      for (let i = 0; i < 200; i++) dots.setMatrixAt(i, i * 2 < sim.path.length ? t.makeTranslation(wx(sim.path[i * 2][0]), 0.06, wz(sim.path[i * 2][1])) : hide);
      dots.instanceMatrix.needsUpdate = true;
      flag.visible = !!sim.goal; if (sim.goal) flag.position.set(wx(sim.goal[0] + 0.5), 0.06, wz(sim.goal[1] + 0.5));
      chair.position.set(wx(sim.x), 0, wz(sim.y));
      let d = -sim.heading - yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); yaw += d * Math.min(1, dt * 10); chair.rotation.y = yaw; lidar.rotation.y += dt * 14;
      $('mapped').textContent = Math.round(sim.mapped() * 100) + '%'; $('plans').textContent = sim.plans; $('metres').textContent = sim.travelled.toFixed(1) + ' m';
    }
    const press = () => $('explorePlay').setAttribute('aria-pressed', run);
    function wipe() {
      rising.clear(); sim.reset();
      for (let c = 0; c < n; c++) { tiles.setMatrixAt(c, hide); walls.setMatrixAt(c, hide); if (sim.seen[c]) cell(c); }
      tiles.instanceMatrix.needsUpdate = walls.instanceMatrix.needsUpdate = true; sim.changed = []; say('start'); show(1);
    }
    s.frame = dt => {
      if (run) {
        clock += dt;
        while (clock > 1 / 15) { clock -= 1 / 15; const was = sim.done; sim.step(1 / 15); if (sim.done && !was) { say('done'); } }
      }
      show(run ? dt : 0);
    };
    s.tap = e => {
      const p = s.cast(e).intersectObject(deck)[0];
      if (!p) return;
      const x = Math.floor(p.point.x / C + M.W / 2), y = Math.floor(p.point.z / C + M.H / 2);
      if (x < 0 || y < 0 || x >= M.W || y >= M.H) return;
      if (sim.state(M.id(x, y)) === 0) say('unknown');
      else if (sim.go(x, y)) { sim.manual = true; say('manual'); run = true; press(); }
      else say('tight');
      show(0); s.draw();
    };
    $('explorePlay').onclick = () => { run = !run; press(); };
    $('exploreReset').onclick = () => { wipe(); run = true; press(); s.draw(); };
    $('ghost').onchange = e => { ghost.visible = e.target.checked; s.draw(); };
    $('ghost').checked = false;
    wipe(); press();
    if (still) { for (let i = 0; i < 160; i++) { sim.step(1 / 15); for (const c of sim.changed) cell(c); } show(1); }
    window.explore = { s, sim, tick(k) { for (let i = 0; i < k; i++) { sim.step(1 / 15); for (const c of sim.changed) cell(c); } show(1); s.draw(); }, stop() { run = false; press(); } };
    s.draw();
  }

  /* ---------- The rule editor, and the code viewer ---------- */
  function editor() {
    const box = $('rule'), out = $('ruleNote'), say = (k, what) => { for (const e of out.querySelectorAll('[data-k]')) { e.hidden = e.dataset.k !== k; const w = e.querySelector('code'); for (const c of e.querySelectorAll('code.what')) c.textContent = what || ''; } box.setAttribute('aria-invalid', k === 'bad'); };
    const use = () => {
      try { window.demo.fleet.setRule(box.value); window.demo.refresh(); say('good'); }
      catch (e) { say('bad', e.message); }
      for (const b of document.querySelectorAll('[data-rule]')) b.setAttribute('aria-pressed', b.dataset.rule === box.value.trim());
    };
    box.value = window.Planner.RULE; box.oninput = use;
    for (const b of document.querySelectorAll('[data-rule]')) b.onclick = () => { box.value = b.dataset.rule; use(); };
  }
  for (const d of document.querySelectorAll('details[data-src]')) d.addEventListener('toggle', async () => {
    const pre = d.querySelector('pre');
    if (!d.open || pre.dataset.done) return;
    try {
      const r = await fetch(d.dataset.src); if (!r.ok) throw 0;
      pre.textContent = ''; pre.dataset.done = 1;
      for (const part of (await r.text()).split(/(\/\*[\s\S]*?\*\/|\/\/[^\n]*)/)) { const e = document.createElement(/^\/[/*]/.test(part) ? 'i' : 'span'); e.textContent = part; pre.append(e); }
    } catch (e) { pre.textContent = d.dataset.src; }
  });

  let ok = false;
  try { const c = document.createElement('canvas'); ok = !!(window.THREE && (c.getContext('webgl2') || c.getContext('webgl'))); } catch (e) { /* no 3D here */ }
  if (ok) {
    const open = f => { try { f(); } catch (e) { console.error(e); } };
    open(town); open(editor);
    // The other scenes start when they come near the screen.
    const jobs = new Map([[$('explore'), explorer], [$('scara'), scara]]);
    const near = new IntersectionObserver(list => { for (const e of list) if (e.isIntersecting && jobs.has(e.target)) { const f = jobs.get(e.target); jobs.delete(e.target); near.unobserve(e.target); open(f); } }, { rootMargin: '700px' });
    for (const el of jobs.keys()) near.observe(el);
  }
  else document.documentElement.classList.add('flat');
}
