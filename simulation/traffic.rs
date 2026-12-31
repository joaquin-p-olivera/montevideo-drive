//! Single-threaded WASM module. JS fills the arrays between calls, never
//! concurrently. There are no host imports or callbacks inside find_leaders.

use core::ptr::addr_of_mut;

const CAP: usize = 4096;
const BUCKETS: usize = 1024;

static mut LANES: [u32; CAP] = [0; CAP];
static mut DISTANCES: [f64; CAP] = [0.0; CAP];
static mut LEADERS: [i32; CAP] = [0; CAP];

#[no_mangle]
pub extern "C" fn capacity() -> usize {
    CAP
}

#[no_mangle]
pub extern "C" fn lanes() -> *mut u32 {
    addr_of_mut!(LANES).cast()
}

#[no_mangle]
pub extern "C" fn distances() -> *mut f64 {
    addr_of_mut!(DISTANCES).cast()
}

#[no_mangle]
pub extern "C" fn leaders() -> *mut i32 {
    addr_of_mut!(LEADERS).cast()
}

#[no_mangle]
pub extern "C" fn find_leaders(count: usize) -> bool {
    if count > CAP {
        return false;
    }
    // SAFETY: each array has CAP slots. The host relinquishes these buffers
    // for the call; the exclusive output never aliases either input.
    let (lane, s, out) = unsafe {
        (
            core::slice::from_raw_parts(lanes(), count),
            core::slice::from_raw_parts(distances(), count),
            core::slice::from_raw_parts_mut(leaders(), count),
        )
    };
    let mut head = [-1i32; BUCKETS];
    let mut next = [-1i32; CAP];
    // Reverse insertion keeps the original car order within each bucket.
    for i in (0..count).rev() {
        let bucket = lane[i] as usize % BUCKETS;
        next[i] = head[bucket];
        head[bucket] = i as i32;
    }
    for i in 0..count {
        let mut j = head[lane[i] as usize % BUCKETS];
        let mut best = f64::INFINITY;
        out[i] = -1;
        while j >= 0 {
            let k = j as usize;
            if lane[k] == lane[i] && s[k] > s[i] && s[k] < best {
                best = s[k];
                out[i] = j;
            }
            j = next[k];
        }
    }
    true
}

// One row per active vehicle. Values crossing the JS boundary use f64,
// including graph keys (0 denotes an absent gate). Infinity = no constraint.
#[repr(C)]
#[derive(Clone, Copy, Default)]
struct Driver {
    speed: f64,
    limit: f64,
    half: f64,
    queue_half: f64,
    start: f64,
    finish: f64,
    gap: f64,
    dx: f64,
    dy: f64,
    major: f64,
    rank: f64,
    signal: f64,
    exit_free: f64,
    yellow: f64,
    waiting: f64,
    boarding: f64,
    wait: f64,
    served: f64,
    obstacle_limit: f64,
    new_speed: f64,
    new_position: f64,
}

// All fields are f64, so all-zero bytes are a valid empty row.
const EMPTY: Driver = unsafe { core::mem::zeroed() };
static mut DRIVERS: [Driver; CAP] = [EMPTY; CAP];

#[no_mangle]
pub extern "C" fn drivers() -> *mut f64 {
    addr_of_mut!(DRIVERS).cast()
}
#[no_mangle]
pub extern "C" fn stride() -> usize {
    size_of::<Driver>() / size_of::<f64>()
}

fn following(gap: f64, speed: f64, brake: f64, prediction: f64) -> f64 {
    let available = gap - 1.4;
    if available <= 0.1 {
        return 0.0;
    }
    let reserve = brake * 0.45;
    let ahead = (speed - brake * prediction).max(0.0);
    (reserve * reserve + ahead * ahead + 2.0 * brake * available).sqrt() - reserve
}

// Also used for the player's car, a previously driven bus and the walker.
#[no_mangle]
pub extern "C" fn cruise(gap: f64, ahead: f64, speed: f64, dt: f64, pedestrian: bool) -> f64 {
    let safe = following(gap, ahead, 3.2, 0.65);
    if pedestrian {
        return safe;
    }
    safe.min((speed - 2.4 * dt).max(following(gap, ahead, 2.4, 1.2)))
}

#[no_mangle]
pub extern "C" fn fits(rear: f64, half: f64, zone: f64) -> bool {
    rear >= zone + 2.0 * half + 2.0
}

// At most two distinct junctions per active driver, packed by the host.
// Reuse fixed scratch space instead of growing WASM memory during a frame.
const NODES: usize = 2 * CAP + 1;

fn winner(cars: &[Driver], requests: &mut [usize], time: f64) -> usize {
    let eta = |i: usize| cars[i].gap / cars[i].speed.max(2.0);
    let first = requests
        .iter()
        .map(|&i| eta(i))
        .fold(f64::INFINITY, f64::min);
    let priority = |i: usize| {
        if eta(i) > first + 2.0 {
            -1
        } else if time - cars[i].waiting >= 8.0 {
            2
        } else {
            cars[i].major as i32
        }
    };
    let best = requests.iter().map(|&i| priority(i)).max().unwrap();
    let mut n = 0;
    for k in 0..requests.len() {
        if priority(requests[k]) == best {
            requests[n] = requests[k];
            n += 1;
        }
    }
    let candidates = &requests[..n];
    let yields = |i: usize| {
        candidates
            .iter()
            .any(|&j| cars[i].dx * cars[j].dy - cars[i].dy * cars[j].dx > 0.35)
    };
    // Right-hand priority, then nearest stop line and stable street order.
    candidates
        .iter()
        .copied()
        .min_by(|&a, &b| {
            yields(a)
                .cmp(&yields(b))
                .then_with(|| cars[a].gap.total_cmp(&cars[b].gap))
                .then_with(|| cars[a].rank.total_cmp(&cars[b].rank))
                .then(a.cmp(&b))
        })
        .unwrap()
}

#[no_mangle]
pub extern "C" fn advance(count: usize, dt: f64, time: f64, zone: f64) -> bool {
    if !dt.is_finite() || dt < 0.0 || !find_leaders(count) {
        return false;
    }
    // Exclusive instance per fleet. All reads use pre-step positions and speeds.
    let (cars, s, lead) = unsafe {
        (
            core::slice::from_raw_parts_mut(drivers().cast::<Driver>(), count),
            core::slice::from_raw_parts(distances(), count),
            core::slice::from_raw_parts(leaders(), count),
        )
    };
    let mut occupied = [false; NODES];
    let mut heads = [0u16; NODES];
    let mut next = [0u16; CAP];
    let mut stops = [f64::INFINITY; CAP];
    for (i, car) in cars.iter_mut().enumerate() {
        if car.finish == 0.0 {
            continue;
        }
        let start = car.start as usize;
        let finish = car.finish as usize;
        if start >= NODES || finish >= NODES {
            return false;
        }
        if s[i] < car.queue_half + zone || car.start == car.finish {
            occupied[start] = true;
        }
        if car.start == car.finish {
            continue;
        }
        if car.gap < -1e-6 {
            occupied[finish] = true;
            car.waiting = f64::INFINITY;
            car.yellow = 0.0;
            continue;
        }
        if car.gap > 32.0 {
            continue;
        }
        car.yellow = (car.signal == 1.0
            && (car.yellow != 0.0 || car.gap >= car.speed * car.speed / 12.0))
            as u8 as f64;
        stops[i] = car.gap.max(0.0);
        if car.signal == 2.0 || car.yellow != 0.0 || car.exit_free == 0.0 {
            continue;
        }
        if car.gap < 1.0 && car.waiting.is_infinite() {
            car.waiting = time;
        }
        next[i] = heads[finish];
        heads[finish] = (i + 1) as u16;
    }
    let mut requests = [0usize; CAP];
    for car in cars.iter() {
        let node = car.finish as usize;
        let mut head = heads[node];
        if head == 0 || occupied[node] {
            continue;
        }
        heads[node] = 0;
        let mut n = 0;
        while head != 0 {
            let i = head as usize - 1;
            requests[n] = i;
            n += 1;
            head = next[i];
        }
        stops[winner(cars, &mut requests[..n], time)] = f64::INFINITY;
    }
    for i in 0..count {
        let mut car = cars[i];
        let mut target = car.limit.min(car.obstacle_limit);
        let mut v = car.speed;
        if car.served == 0.0 && car.boarding.is_finite() {
            let left = car.boarding - s[i];
            target = target.min((3.0 * left).max(0.0).sqrt());
            if left < 0.12 {
                car.wait = 6.0;
                car.served = 1.0;
                v = 0.0;
            }
        }
        if car.wait > 0.0 {
            car.wait -= dt;
            target = 0.0;
        }
        if dt > 0.0 && stops[i].is_finite() {
            target = target.min((9.0 * stops[i]).sqrt()).min(stops[i] / dt);
            v = v.min(stops[i] / dt);
        }
        let mut clearance = f64::INFINITY;
        if lead[i] >= 0 {
            let j = lead[i] as usize;
            clearance = s[j] - s[i] - car.half - cars[j].half;
            target = target.min(cruise(clearance, cars[j].speed, v, dt, false));
        }
        let acceleration = 1.7 + 0.8 * v.min(1.0);
        v += (-6.0 * dt).max((acceleration * dt).min(target - v));
        if dt > 0.0 {
            v = v.min((clearance - 0.1).max(0.0) / dt);
        }
        car.new_speed = v;
        car.new_position = s[i] + v * dt;
        cars[i] = car;
    }
    true
}

// Legal exits are graph references on the host. Choose among unblocked
// exits, retaining the legal fallback for a car already inside the junction.
static mut EXITS: [u8; CAP] = [0; CAP];
#[no_mangle]
pub extern "C" fn exits() -> *mut u8 {
    addr_of_mut!(EXITS).cast()
}
#[no_mangle]
pub extern "C" fn turn(count: usize, random: f64) -> i32 {
    if count == 0 || count > CAP || !(0.0..1.0).contains(&random) {
        return -1;
    }
    // SAFETY: the host has written count bytes, and cannot mutate during this call.
    let routes = unsafe { core::slice::from_raw_parts(exits(), count) };
    let open = routes.iter().filter(|&&lane| lane != 0).count();
    if open == 0 {
        return (random * count as f64) as i32;
    }
    routes
        .iter()
        .enumerate()
        .filter(|&(_, &lane)| lane != 0)
        .nth((random * open as f64) as usize)
        .map_or(-1, |(i, _)| i as i32)
}
