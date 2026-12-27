/* Planner for the flying-and-driving town.
   Choosing drive or fly: each move costs  mu * energy + (1 - mu) * time,  the trade-off used by
   Araki et al., "Multi-robot Path Planning for a Swarm of Robots that Can Both Fly and Drive" (ICRA 2017).
   Their measurements set the numbers: flying is 3 times faster (0.3 against 0.1 m/s) and draws 7.83 W against 0.60 W.
   Avoiding collisions: PIBT, Priority Inheritance with Backtracking (Okumura et al.). */
(function (root) {
  const W = 16, D = 13, L = 3, HOP = 3;            // ground cells; one flight step covers 3 of them
  const RIVER = [7, 8], BRIDGE = 6;
  const DRIVE_POWER = 0.60 / 7.83;                 // energy per step, with flying = 1
  const id = (x, y, z) => y * W * D + z * W + x;
  const pos = v => ({ y: Math.floor(v / (W * D)), z: Math.floor((v % (W * D)) / W), x: v % W });

  // y = 0: roads every third cell, with a river crossed by one bridge. y = 1, 2: air nodes over the junctions.
  function open(x, y, z) {
    if (x < 0 || z < 0 || y < 0 || x >= W || z >= D || y >= L) return false;
    if (y > 0) return x % HOP === 0 && z % HOP === 0;
    if (RIVER.includes(x)) return z === BRIDGE;
    return x % HOP === 0 || z % HOP === 0;
  }

  /* A small calculator for the rule visitors can edit on the page. It understands numbers, the names below,
     + - * / ( ) and min, max. It never runs typed text as code. */
  const NAMES = ['mu', 'energy', 'time', 'flying', 'climbing'];
  function compile(text) {
    const parts = text.match(/\d*\.?\d+|[A-Za-z_]+|[-+*/(),]|\S/g) || [];
    let i = 0;
    const fail = what => { throw new Error(what); };
    const need = c => { if (parts[i++] !== c) fail(c); };
    const sum = () => {
      let a = product();
      while (parts[i] === '+' || parts[i] === '-') { const op = parts[i++], l = a, m = product(); a = op === '+' ? v => l(v) + m(v) : v => l(v) - m(v); }
      return a;
    };
    const product = () => {
      let a = unit();
      while (parts[i] === '*' || parts[i] === '/') { const op = parts[i++], l = a, m = unit(); a = op === '*' ? v => l(v) * m(v) : v => l(v) / m(v); }
      return a;
    };
    const unit = () => {
      const t = parts[i++];
      if (t === undefined) fail('…');
      if (t === '-') { const a = unit(); return v => -a(v); }
      if (t === '(') { const a = sum(); need(')'); return a; }
      if (/^[\d.]/.test(t)) { const n = parseFloat(t); return () => n; }
      if (t === 'min' || t === 'max') { need('('); const a = sum(); need(','); const b = sum(); need(')'); return v => Math[t](a(v), b(v)); }
      if (NAMES.includes(t)) return v => v[t];
      return fail(t);
    };
    const f = sum();
    if (i < parts.length) fail(parts[i]);
    return f;
  }
  const RULE = 'mu * energy + (1 - mu) * time';

  class Fleet {
    constructor(n, seed) {
      this.s = seed || 7;
      this.mu = 0.5;
      this.rule = compile(RULE);
      this.price();
      this.blocked = new Set();
      this.coordinated = true;
      this.robots = [];
      this.build();
      this.zero();
      this.resize(n);
    }
    rnd() { // small seeded generator, so every visit opens on the same scene
      this.s = (this.s * 1664525 + 1013904223) >>> 0;
      return this.s / 4294967296;
    }
    zero() { this.moves = 0; this.flown = 0; this.done = 0; this.conflicts = 0; }
    build() {
      this.adj = new Map();
      for (let y = 0; y < L; y++) for (let z = 0; z < D; z++) for (let x = 0; x < W; x++) {
        const v = id(x, y, z);
        if (open(x, y, z) && !this.blocked.has(v)) this.adj.set(v, []);
      }
      for (const [v, list] of this.adj) {
        const p = pos(v), s = p.y ? HOP : 1;
        const add = (x, y, z) => { if (open(x, y, z) && this.adj.has(id(x, y, z))) list.push(id(x, y, z)); };
        add(p.x + s, p.y, p.z); add(p.x - s, p.y, p.z); add(p.x, p.y, p.z + s); add(p.x, p.y, p.z - s);
        add(p.x, p.y + 1, p.z); add(p.x, p.y - 1, p.z); // take off, climb, descend, land
      }
      this.cells = [...this.adj.keys()];
      this.roads = this.cells.filter(v => v < W * D && !RIVER.includes(pos(v).x));
    }
    // The rule gives one price for each kind of move, so it is worked out once and then looked up.
    price() {
      const at = (energy, time, flying, climbing) => {
        const c = this.rule({ mu: this.mu, energy, time, flying, climbing });
        if (!Number.isFinite(c)) throw new Error('÷ 0');
        return Math.min(1000, Math.max(0.02, c));
      };
      this.prices = { drive: at(DRIVE_POWER, 1, 0, 0), fly: at(1, 1, 1, 0), climb: at(1, 1, 1, 1), park: at(0, 1, 0, 0), hover: at(1, 1, 1, 0) };
    }
    cost(a, b) {
      const G = W * D, p = this.prices;
      if (a === b) return a < G ? p.park : p.hover;
      if (a < G && b < G) return p.drive;
      return Math.floor(b / G) > Math.floor(a / G) ? p.climb : p.fly;
    }
    distances(goal) { // cheapest cost to the goal from everywhere
      const d = new Map([[goal, 0]]), todo = new Set([goal]);
      while (todo.size) {
        let u = -1, best = Infinity;
        for (const v of todo) if (d.get(v) < best) { best = d.get(v); u = v; }
        todo.delete(u);
        for (const n of this.adj.get(u)) {
          const c = best + this.cost(n, u);
          if (c < (d.has(n) ? d.get(n) : Infinity) - 1e-9) { d.set(n, c); todo.add(n); }
        }
      }
      return d;
    }
    setMu(mu) { this.mu = mu; this.price(); for (const r of this.robots) r.dist = this.distances(r.goal); }
    setRule(text) { // keeps the old rule if the new one does not work
      const old = this.rule;
      try { this.rule = compile(text); this.price(); } catch (e) { this.rule = old; this.price(); throw e; }
      for (const r of this.robots) r.dist = this.distances(r.goal);
    }
    // PIBT needs every node to lie on a loop: no single one may cut the map in two.
    healthy() {
      for (const cut of this.cells) {
        const start = this.cells[0] === cut ? this.cells[1] : this.cells[0];
        const seen = new Set([cut, start]), q = [start];
        for (let i = 0; i < q.length; i++) for (const n of this.adj.get(q[i]))
          if (!seen.has(n)) { seen.add(n); q.push(n); }
        if (seen.size !== this.cells.length) return false;
      }
      return true;
    }
    newGoal(r) {
      // Goals are shared only when closed roads leave too few to go round.
      const others = new Set(this.robots.filter(o => o !== r).map(o => o.goal)), away = this.roads.filter(v => v !== r.cur);
      const free = away.filter(v => !others.has(v)), from = free.length ? free : away;
      const g = from[Math.floor(this.rnd() * from.length)];
      r.goal = g; r.dist = this.distances(g);
    }
    resize(n) {
      while (this.robots.length > n) this.robots.pop();
      while (this.robots.length < n) {
        // Start on an empty road; in a full town, any node nobody holds now.
        const held = new Set(this.robots.map(o => o.cur)), left = new Set(this.robots.map(o => o.prev));
        let spots = this.roads.filter(v => !held.has(v) && !left.has(v));
        if (!spots.length) spots = this.roads.filter(v => !held.has(v));
        if (!spots.length) spots = this.cells.filter(v => !held.has(v));
        const c = spots[Math.floor(this.rnd() * spots.length)];
        const r = { cur: c, prev: c, goal: -1, wait: this.rnd(), hit: false };
        this.robots.push(r);
        this.newGoal(r);
      }
    }
    // Closes or reopens the stretch of road between two junctions.
    toggleBlock(x, z) {
      if (!open(x, 0, z) || (x % HOP === 0 && z % HOP === 0)) return 'fixed';
      const along = z % HOP === 0, base = Math.floor((along ? x : z) / HOP) * HOP;
      const cells = [1, 2].map(k => along ? id(base + k, 0, z) : id(x, 0, base + k));
      if (this.blocked.has(cells[0])) cells.forEach(v => this.blocked.delete(v));
      else {
        if (this.robots.some(r => cells.includes(r.cur) || cells.includes(r.prev))) return 'busy';
        cells.forEach(v => this.blocked.add(v));
        this.build();
        if (!this.healthy()) { cells.forEach(v => this.blocked.delete(v)); this.build(); return 'cut'; }
      }
      this.build();
      for (const r of this.robots) {
        if (this.adj.has(r.goal)) r.dist = this.distances(r.goal); else this.newGoal(r);
      }
      return 'ok';
    }
    setCoordinated(on) {
      this.coordinated = on;
      this.zero();
      if (!on) return;
      // Vehicles may share a node after independent mode: spread them out again.
      const used = new Set();
      for (const r of this.robots) {
        if (used.has(r.cur)) {
          const d = this.distances(r.cur);
          r.cur = r.prev = [...d.keys()].find(c => !used.has(c) && !this.robots.some(o => o.cur === c));
        }
        used.add(r.cur);
      }
    }
    pibt(i, parent) {
      const R = this.robots, r = R[i];
      const options = [...this.adj.get(r.cur), r.cur]
        .map(v => ({ v, k: this.cost(r.cur, v) + r.dist.get(v) + (this.now.has(v) && v !== r.cur ? 0.02 : 0) + this.rnd() * 0.01 }))
        .sort((a, b) => a.k - b.k);
      for (const { v } of options) {
        if (this.taken.has(v)) continue;                             // two vehicles at one node
        if (parent !== null && v === R[parent].cur) continue;        // swapping with the pusher
        const k = this.now.get(v);
        if (k !== undefined && k !== i && R[k].next === r.cur) continue; // swapping places
        r.next = v; this.taken.set(v, i);
        if (k !== undefined && k !== i && R[k].next === null && !this.pibt(k, i)) continue;
        return true;
      }
      r.next = r.cur; this.taken.set(r.cur, i);
      return false;
    }
    best(r) {
      const key = v => this.cost(r.cur, v) + r.dist.get(v);
      return this.adj.get(r.cur).reduce((a, b) => key(b) < key(a) - 1e-9 ? b : a);
    }
    step() {
      const R = this.robots;
      for (const r of R) { r.next = null; r.hit = false; }
      if (this.coordinated) {
        this.now = new Map(R.map((r, i) => [r.cur, i]));
        this.taken = new Map();
        const order = R.map((_, i) => i).sort((a, b) => R[b].wait - R[a].wait);
        for (const i of order) if (R[i].next === null) this.pibt(i, null);
      } else for (const r of R) r.next = this.best(r);
      // Independent check on the result, used in both modes.
      for (let a = 0; a < R.length; a++) for (let b = a + 1; b < R.length; b++) {
        const same = R[a].next === R[b].next;
        const swap = R[a].next === R[b].cur && R[b].next === R[a].cur && R[a].next !== R[a].cur;
        if (same || swap) { this.conflicts++; R[a].hit = R[b].hit = true; }
      }
      for (const r of R) {
        if (r.next !== r.cur) { this.moves++; if (r.next >= W * D || r.cur >= W * D) this.flown++; }
        r.prev = r.cur; r.cur = r.next;
        if (r.cur === r.goal) { this.done++; r.wait = this.rnd(); this.newGoal(r); } else r.wait += 1;
      }
    }
    flying() { return this.robots.filter(r => r.cur >= W * D || r.prev >= W * D).length; }
    route(r) {
      const out = [r.cur], ghost = { cur: r.cur, dist: r.dist };
      while (ghost.cur !== r.goal && out.length < 200) { ghost.cur = this.best(ghost); out.push(ghost.cur); }
      return out;
    }
  }
  const api = { W, D, L, HOP, RIVER, BRIDGE, open, id, pos, Fleet, compile, RULE };
  if (typeof module !== 'undefined') module.exports = api; else root.Planner = api;
})(this);
