// Game fares in whole Uruguayan pesos. Distance is the agreed GPS route
// in metres at pickup, never the odometer or a later reroute.
const FLAG_FALL = 65;
const PER_KM = 58;
const count = (n) => Number.isSafeInteger(n) && n >= 0;

// The ledger only credits completed trips. Sequential IDs let one persisted
// counter reject replays, including older deliveries after a page reload.
export function taxiSnapshot(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const { balance, trips, lastId } = value;
  if (!count(balance) || !count(trips) || lastId !== trips) return null;
  if (trips === 0 ? balance !== 0 : balance < trips * FLAG_FALL) return null;
  return { balance, trips, lastId };
}

export class TaxiEconomy {
  #state;

  constructor(savedTaxi) {
    this.#state = taxiSnapshot(savedTaxi) ?? { balance: 0, trips: 0, lastId: 0 };
  }

  snapshot() {
    return { ...this.#state };
  }

  quote(distance) {
    if (!Number.isFinite(distance) || distance <= 0) return 0;
    const fare = FLAG_FALL + Math.round((distance * PER_KM) / 1000);
    return Number.isSafeInteger(fare) ? fare : 0;
  }

  settle(trip) {
    if (!trip || typeof trip !== 'object' || Array.isArray(trip)) return 0;
    const { id, distance, elapsed, incidents } = trip;
    if (
      id !== this.#state.lastId + 1 ||
      !count(id) ||
      !count(incidents) ||
      !Number.isFinite(elapsed) ||
      elapsed <= 0
    )
      return 0;
    const fare = this.quote(distance);
    if (!fare) return 0;

    // A single flat punctuality bonus from 45 km/h down to 18 km/h plus
    // a full minute for signals and boarding. No extra pay for racing.
    const inWindow = elapsed >= distance / 12.5 && elapsed <= distance / 5 + 60;
    const bonus = incidents === 0 ? Math.round(fare * (inWindow ? 0.2 : 0.15)) : 0;
    const amount = fare + bonus;
    const balance = this.#state.balance + amount;
    if (!Number.isSafeInteger(balance)) return 0;
    this.#state = { balance, trips: id, lastId: id };
    return amount;
  }
}
