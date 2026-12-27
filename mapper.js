/* Exploring and mapping a room it has never seen.
   1. A simulated LiDAR casts rays into the real room.
   2. Each ray updates an occupancy grid with log-odds: cells it passed through become freer, the cell it hit more solid.
   3. The nearest frontier (known floor touching the unknown) becomes the next goal.
   4. A* plans there using only what has been mapped so far, and plans again when a new wall appears. */
(function (root) {
  const W = 64, H = 44, CELL = 0.2;                 // 12.8 by 8.8 metres
  const RANGE = 4 / CELL, RAYS = 180, BODY = 2;     // body: cells kept clear around the chair
  const FREE = -0.7, HIT = 1.4, LIMIT = 4;
  const id = (x, y) => y * W + x;

  function room() {
    const g = new Uint8Array(W * H), box = (x, y, w, h) => { for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) g[id(i, j)] = 1; };
    box(0, 0, W, 1); box(0, H - 1, W, 1); box(0, 0, 1, H); box(W - 1, 0, 1, H);
    box(22, 0, 1, 15); box(22, 22, 1, 6); box(0, 27, 15, 1); box(22, 27, 10, 1);   // ward and corridor
    box(39, 27, 25, 1); box(44, 0, 1, 11); box(44, 18, 1, 10);                      // side rooms
    box(41, 35, 1, 9);
    box(3, 3, 5, 9); box(13, 3, 5, 9); box(27, 4, 9, 4); box(29, 14, 5, 5);         // beds, desk, table
    box(52, 3, 8, 3); box(55, 13, 5, 7); box(5, 35, 9, 4); box(26, 36, 5, 4); box(52, 34, 6, 5); box(18, 41, 5, 2);
    return g;
  }

  class Mapper {
    constructor() { this.truth = room(); this.reset(); }
    reset() {
      this.odds = new Float32Array(W * H); this.seen = new Uint8Array(W * H);
      this.x = 10.5; this.y = 21.5; this.heading = 0; this.path = []; this.goal = null; this.manual = false;
      this.travelled = 0; this.plans = 0; this.done = false; this.rays = [];
      this.scan(); this.next();
    }
    solid(x, y) { return x < 0 || y < 0 || x >= W || y >= H || this.truth[id(x, y)] === 1; }
    scan() {
      this.rays.length = 0; this.changed = [];
      for (let k = 0; k < RAYS; k++) {
        const a = k / RAYS * Math.PI * 2, dx = Math.cos(a), dy = Math.sin(a);
        let cx = Math.floor(this.x), cy = Math.floor(this.y), t = 0, hit = false; // grid walk, one cell at a time
        const sx = Math.sign(dx), sy = Math.sign(dy), ix = Math.abs(1 / dx), iy = Math.abs(1 / dy);
        let tx = dx ? (dx > 0 ? cx + 1 - this.x : this.x - cx) * ix : Infinity, ty = dy ? (dy > 0 ? cy + 1 - this.y : this.y - cy) * iy : Infinity;
        while (t < RANGE) {
          this.mark(id(cx, cy), FREE);
          if (tx < ty) { t = tx; tx += ix; cx += sx; } else { t = ty; ty += iy; cy += sy; }
          if (t >= RANGE) break;
          if (this.solid(cx, cy)) { hit = true; if (cx >= 0 && cy >= 0 && cx < W && cy < H) this.mark(id(cx, cy), HIT); break; }
        }
        this.rays.push([this.x + dx * Math.min(t, RANGE), this.y + dy * Math.min(t, RANGE), hit]);
      }
    }
    mark(c, by) {
      const was = this.state(c);
      this.seen[c] = 1; this.odds[c] = Math.max(-LIMIT, Math.min(LIMIT, this.odds[c] + by));
      if (this.state(c) !== was) this.changed.push(c);
    }
    state(c) { return !this.seen[c] ? 0 : this.odds[c] > 0 ? 2 : 1; }  // 0 unknown, 1 free, 2 wall
    inflate() { // floor the chair can stand on: known, and not too close to a known wall
      const bad = new Uint8Array(W * H);
      for (let c = 0; c < W * H; c++) if (this.state(c) === 2) {
        const x = c % W, y = (c - x) / W;
        for (let j = -BODY; j <= BODY; j++) for (let i = -BODY; i <= BODY; i++)
          if (i * i + j * j <= BODY * BODY + 1 && x + i >= 0 && y + j >= 0 && x + i < W && y + j < H) bad[id(x + i, y + j)] = 1;
      }
      return bad;
    }
    // Flood out from the chair over mapped floor; the first frontier reached is the nearest by driving distance.
    next() {
      this.manual = false;
      const bad = this.inflate(), start = id(Math.floor(this.x), Math.floor(this.y)), seen = new Uint8Array(W * H), q = [start];
      seen[start] = 1;
      for (let i = 0; i < q.length; i++) {
        const c = q[i], x = c % W, y = (c - x) / W;
        const near = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([a, b]) => x + a >= 0 && y + b >= 0 && x + a < W && y + b < H).map(([a, b]) => id(x + a, y + b));
        if (i > 12 && near.some(n => this.state(n) === 0)) return this.go(x, y);
        for (const n of near) if (!seen[n] && this.state(n) === 1 && !bad[n]) { seen[n] = 1; q.push(n); }
      }
      this.done = true; this.goal = null; this.path = [];
      return false;
    }
    go(gx, gy) {
      const p = this.astar(gx, gy);
      if (!p) return false;
      this.goal = [gx, gy]; this.path = p; this.plans++;
      return true;
    }
    astar(gx, gy) {
      const bad = this.inflate(), s = id(Math.floor(this.x), Math.floor(this.y)), g = id(gx, gy);
      if (this.state(g) !== 1 || bad[g]) return null;
      const cost = new Float32Array(W * H).fill(Infinity), from = new Int32Array(W * H).fill(-1), shut = new Uint8Array(W * H), heap = [[0, s]];
      cost[s] = 0;
      const push = n => { heap.push(n); let i = heap.length - 1; while (i) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
      const pop = () => {
        const top = heap[0], last = heap.pop();
        if (heap.length) { heap[0] = last; let i = 0; for (;;) { let m = i; for (const k of [2 * i + 1, 2 * i + 2]) if (k < heap.length && heap[k][0] < heap[m][0]) m = k; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } }
        return top[1];
      };
      while (heap.length) {
        const c = pop();
        if (c === g) break;
        if (shut[c]) continue;
        shut[c] = 1;
        const x = c % W, y = (c - x) / W;
        for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
          if (!i && !j) continue;
          const nx = x + i, ny = y + j;
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          const n = id(nx, ny);
          // Leaving a tight spot is allowed; entering one is not.
          if (this.state(n) !== 1 || (bad[n] && !bad[c]) || (i && j && (this.state(id(x, ny)) !== 1 || this.state(id(nx, y)) !== 1))) continue;
          const d = cost[c] + (i && j ? Math.SQRT2 : 1);
          if (d < cost[n]) { cost[n] = d; from[n] = c; push([d + Math.hypot(nx - gx, ny - gy), n]); }
        }
      }
      if (from[g] < 0 && g !== s) return null;
      const out = [];
      for (let c = g; c !== s; c = from[c]) out.push([c % W + 0.5, Math.floor(c / W) + 0.5]);
      return out.reverse();
    }
    blocked() { // has anything new appeared on the planned path?
      const bad = this.inflate();
      return this.path.some(([x, y], i) => { const c = id(Math.floor(x), Math.floor(y)); return this.state(c) !== 1 || (i > 3 && bad[c]); });
    }
    // Move along the path, then look again.
    step(dt) {
      if (this.done && !this.path.length) return;
      let left = dt * 6;                              // 1.2 metres a second
      while (left > 0 && this.path.length) {
        const [tx, ty] = this.path[0], dx = tx - this.x, dy = ty - this.y, d = Math.hypot(dx, dy);
        if (d > 0.01) this.heading = Math.atan2(dy, dx);
        const m = Math.min(d, left);
        if (d > 0) { this.x += dx / d * m; this.y += dy / d * m; }
        this.travelled += m * CELL; left -= m;
        if (m >= d) this.path.shift(); else break;
      }
      this.scan();
      if (this.path.length && this.blocked()) { const [gx, gy] = this.goal; if (!this.manual || !this.go(gx, gy)) this.next(); }
      else if (!this.path.length) { if (this.manual) this.goal = null; else this.next(); }
      else if (!this.manual && !this.useful()) this.next();
    }
    useful() { // is the goal still on the edge of the unknown?
      const [x, y] = this.goal;
      return [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => x + a >= 0 && y + b >= 0 && x + a < W && y + b < H && this.state(id(x + a, y + b)) === 0);
    }
    mapped() { // share of the reachable room now known
      if (!this.reach) {
        this.reach = []; const seen = new Uint8Array(W * H), q = [id(10, 21)]; seen[q[0]] = 1;
        for (let i = 0; i < q.length; i++) { const c = q[i]; this.reach.push(c); for (const n of [c + 1, c - 1, c + W, c - W]) if (!seen[n] && !this.truth[n]) { seen[n] = 1; q.push(n); } }
      }
      let k = 0; for (const c of this.reach) k += this.seen[c];
      return k / this.reach.length;
    }
  }
  const api = { W, H, CELL, id, Mapper };
  if (typeof module !== 'undefined') module.exports = api; else root.Mapping = api;
})(this);
