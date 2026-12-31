// Local east/north metres. Routes end at the last reachable point, which
// may be on the road beside the destination rather than inside the POI.
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const point = ({ x, y }) => ({ x, y });
const RETRY_DELAY = 1.5;

function empty(mode, destination = null) {
  return {
    status: destination ? 'unreachable' : 'idle',
    destination,
    mode,
    points: [],
    remaining: 0,
    turn: 'straight',
    turnDistance: 0,
    street: '',
    walkDistance: 0,
  };
}

function turnAngle(a, b, c, d) {
  const ux = b.x - a.x,
    uy = b.y - a.y,
    vx = d.x - c.x,
    vy = d.y - c.y;
  return (Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy) * 180) / Math.PI;
}

// Compute lengths and manoeuvres once, discarding zero-length joins while
// keeping the street name of each surviving directed segment.
function prepare(route) {
  const path = [point(route.points[0])],
    lengths = [0],
    streets = [],
    turns = [];
  for (let i = 1; i < route.points.length; i++) {
    const p = route.points[i];
    const len = distance(path.at(-1), p);
    if (len < 0.001) continue;
    path.push(point(p));
    lengths.push(lengths.at(-1) + len);
    streets.push(route.streets[i - 1] || '');
  }
  const bends = [];
  for (let i = 1; i < path.length - 1; i++) {
    const angle = turnAngle(path[i - 1], path[i], path[i], path[i + 1]);
    const street = streets[i];
    const change = street && streets[i - 1] && street !== streets[i - 1];
    if (!change && Math.abs(angle) < 40) continue;
    // Tiny links at the same junction can briefly point the wrong way.
    // Compare the approach and departure once for the entire junction.
    const prev = bends.at(-1);
    if (prev && lengths[i] - lengths[prev.start] < 5) prev.end = i;
    else bends.push({ start: i, end: i });
  }
  for (const { start, end } of bends) {
    let before = start - 1,
      after = end + 1;
    const sameStreet = streets[before] === streets[end];
    // A short kink in a sampled centreline is not necessarily a turn.
    // On the same street, compare both bearings over a longer baseline.
    if (sameStreet) {
      while (before > 0 && lengths[start] - lengths[before] < 10 && streets[before - 1] === streets[end])
        before--;
      while (after < path.length - 1 && lengths[after] - lengths[end] < 10 && streets[after] === streets[end])
        after++;
    }
    const angle = turnAngle(path[before], path[start], path[end], path[after]);
    if (sameStreet && Math.abs(angle) < 45) continue;
    const turn =
      Math.abs(angle) >= 155 ? 'uturn' : Math.abs(angle) < 30 ? 'straight' : angle > 0 ? 'left' : 'right';
    turns.push({ at: lengths[end], turn, street: streets[end] });
  }
  turns.push({ at: lengths.at(-1), turn: 'arrive', street: streets.at(-1) ?? '' });
  return { path, lengths, turns };
}

export class Navigation {
  constructor(route) {
    this.route = route;
    this.state = empty('car');
  }

  clear() {
    this.plan = null;
    this.state = empty(this.state.mode);
    return this.state;
  }

  setDestination(to, from, mode) {
    const destination = { ...to };
    const state = empty(mode, destination);
    const result = this.route(from, destination, mode, (which) => {
      if (mode === 'car' && !destination.taxi) state.missingProjection = which;
    });
    this.state = state;
    this.origin = point(from);
    this.age = this.away = this.index = this.progress = this.manoeuvre = 0;
    this.plan = result?.points?.length ? prepare(result) : null;
    if (!this.plan) return this.state;
    const { path } = this.plan;
    this.state.status = 'active';
    this.state.points = [point(path[0]), ...path.slice(1)];
    this.state.walkDistance = mode === 'car' ? distance(path.at(-1), destination) : 0;
    this.describe(from);
    return this.state;
  }

  describe(pos) {
    const { path, lengths, turns } = this.plan;
    const state = this.state;
    const car = state.mode === 'car';
    state.remaining = lengths.at(-1) - this.progress;
    if (state.remaining <= (car ? 6 : 1.8) && distance(pos, path.at(-1)) <= (car ? 9 : 1.8)) {
      state.status = 'arrived';
      state.remaining = 0;
      state.points.length = 0;
      this.manoeuvre = turns.length - 1;
    }
    while (this.manoeuvre < turns.length - 1 && turns[this.manoeuvre].at <= this.progress) {
      this.manoeuvre++;
    }
    const next = turns[this.manoeuvre];
    state.turn = next.turn;
    state.street = next.street;
    state.turnDistance = state.status === 'arrived' ? 0 : next.at - this.progress;
  }

  update(pos, mode, dt) {
    const state = this.state;
    if (!state.destination) {
      state.mode = mode;
      return state;
    }
    if (mode !== state.mode) return this.setDestination(state.destination, pos, mode);
    if (state.status === 'arrived') return state;
    this.age += dt;
    if (!this.plan) {
      if (this.age >= RETRY_DELAY && distance(pos, this.origin) >= 4) {
        return this.setDestination(state.destination, pos, mode);
      }
      return state;
    }

    // A bounded, forward-only window avoids rescanning the whole route or
    // jumping to a much later segment when two streets cross.
    const { path, lengths } = this.plan;
    const head = state.points[0];
    let best = distance(pos, head),
      at = this.index,
      progress = this.progress;
    for (let i = this.index; i < path.length - 1 && i < this.index + 32; i++) {
      if (lengths[i] > this.progress + 45) break;
      const a = path[i],
        b = path[i + 1],
        dx = b.x - a.x,
        dy = b.y - a.y;
      const t = Math.min(1, Math.max(0, ((pos.x - a.x) * dx + (pos.y - a.y) * dy) / (dx * dx + dy * dy)));
      const along = lengths[i] + t * (lengths[i + 1] - lengths[i]);
      if (along < this.progress) continue;
      const x = a.x + t * dx,
        y = a.y + t * dy;
      const offset = Math.hypot(pos.x - x, pos.y - y);
      if (offset + 1e-6 >= best) continue;
      best = offset;
      at = t === 1 ? i + 1 : i;
      head.x = x;
      head.y = y;
      progress = along;
    }
    if (at > this.index) state.points.splice(1, at - this.index);
    this.index = at;
    this.progress = progress;
    this.away = best > (mode === 'car' ? 9 : 4) ? this.away + dt : 0;
    if (this.away >= 0.6 && this.age >= RETRY_DELAY) {
      return this.setDestination(state.destination, pos, mode);
    }
    this.describe(pos);
    return state;
  }
}
