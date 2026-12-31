import { Mission } from './mission.mjs';
import { TaxiEconomy } from './taxi-economy.mjs';
import { MAX_SPEED } from './foot-interaction.mjs';

const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const NO_TRIP = 'Acercate a una calle con ruta confirmada y volvé a intentar.';

// Only persist the names and origin used to resolve the trip. Never accept
// prices, stop coordinates or a completed state from an unfinished ride.
export class TaxiService {
  constructor({ routes, navigate, saved, checkpoint, door }) {
    this.routes = routes;
    this.navigate = navigate;
    this.checkpoint = checkpoint;
    this.door = door;
    this.mission = new Mission();
    this.economy = new TaxiEconomy(saved?.taxi);
    this.account = this.economy.snapshot();
    this.view = {
      ...this.account,
      mode: 'drone',
      phase: 'idle',
      job: null,
      error: '',
      quote: 0,
      reward: 0,
      index: this.account.trips,
      incidents: 0,
    };
  }

  get active() {
    const phase = this.mission.phase;
    return phase !== 'idle' && phase !== 'complete' && phase !== 'cancelled';
  }

  get occupied() {
    return this.mission.phase === 'ride' || this.mission.phase === 'exiting';
  }

  snapshot() {
    const data = { taxi: this.account };
    if (this.active) {
      const { job, elapsed } = this.mission;
      data.taxiTrip = {
        id: this.view.index + 1,
        pickup: job.pickup.name,
        dropoff: job.dropoff.name,
        origin: job.origin,
        occupied: this.occupied,
        incidents: this.view.incidents,
        elapsed,
      };
    }
    return data;
  }

  guide() {
    const { job } = this.mission;
    const stop = this.occupied ? job.dropoff : job.pickup;
    this.navigate({ x: stop.x, y: stop.y, name: stop.name, taxi: true });
  }

  begin(job, trip) {
    if (!job || !this.mission.start(job)) {
      this.view.error = NO_TRIP;
      return false;
    }
    if (trip?.occupied) {
      this.mission.phase = 'ride';
      this.mission.elapsed = trip.elapsed;
    }
    Object.assign(this.view, {
      error: '',
      reward: 0,
      quote: this.economy.quote(job.distance),
      index: this.account.trips,
      incidents: trip?.incidents ?? 0,
    });
    this.contact = false;
    this.guide();
    return true;
  }

  restore(trip) {
    if (!trip || trip.id !== this.account.trips + 1) return;
    const job = this.routes().restore(trip.pickup, trip.dropoff, trip.origin);
    this.begin(job, trip);
  }

  action(action, from) {
    if (action === 'cancel') {
      if (!this.mission.cancel()) return;
      this.view.error = '';
      this.navigate(null);
    } else if (this.active) return;
    else if (action === 'dismiss') {
      this.view.error = '';
      this.mission.reset();
    } else if (action === 'retry' && this.mission.phase === 'cancelled') {
      this.begin(this.mission.job);
    } else if (action === 'start') {
      if (!this.begin(this.routes()(from, this.account.trips))) return;
    } else return;
    this.checkpoint();
  }

  update(mode, car, dt, collided, nav) {
    const m = this.mission,
      view = this.view;
    const stopped = Math.abs(car.v) <= MAX_SPEED;
    let near = false;
    if (this.active && mode === 'car') {
      const goal = this.occupied ? m.job.dropoff : m.job.pickup;
      const gap = distance(goal, car.pos);
      near = gap <= 5;
      // A null sample between physics ticks is not a separation. UI refreshes also have zero dt.
      if (dt > 0 && collided !== null) {
        if (collided && !this.contact && this.occupied) view.incidents++;
        this.contact = collided;
      }
      const previous = m.phase;
      m.update(dt, { near, stopped });
      if (m.phase === 'complete') {
        view.reward = this.economy.settle({
          id: view.index + 1,
          distance: m.job.distance,
          elapsed: m.elapsed,
          incidents: view.incidents,
        });
        this.account = this.economy.snapshot();
        Object.assign(view, this.account);
        this.navigate(null);
        this.door(false);
        this.checkpoint();
      } else if ((previous === 'pickup' || previous === 'boarding') && m.phase === 'ride') {
        this.guide();
        this.door(true);
        near = false;
        this.checkpoint();
      } else if (nav.status === 'arrived' && gap > 13) {
        // Passing a stop at speed must not leave the driver with a stale pin.
        this.guide();
      }
      view.error =
        !near && this.active && nav.status === 'unreachable' ? 'Volvé a una calle con ruta confirmada.' : '';
    }
    Object.assign(view, { mode, phase: m.phase, job: m.job, near, stopped, progress: m.progress });
    return view;
  }
}
