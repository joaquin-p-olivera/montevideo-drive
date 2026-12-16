//! Single-threaded WASM module. JS fills the arrays between calls, never
//! concurrently. There are no host imports or callbacks inside find_leaders.
#![no_std]

use core::ptr::addr_of_mut;

const CAP: usize = 4096;
const BUCKETS: usize = 1024;

static mut LANES: [u32; CAP] = [0; CAP];
static mut DISTANCES: [f64; CAP] = [0.0; CAP];
static mut LEADERS: [i32; CAP] = [0; CAP];

#[no_mangle]
pub extern "C" fn capacity() -> usize { CAP }

#[no_mangle]
pub extern "C" fn lanes() -> *mut u32 { addr_of_mut!(LANES).cast() }

#[no_mangle]
pub extern "C" fn distances() -> *mut f64 { addr_of_mut!(DISTANCES).cast() }

#[no_mangle]
pub extern "C" fn leaders() -> *mut i32 { addr_of_mut!(LEADERS).cast() }

#[no_mangle]
pub extern "C" fn find_leaders(count: usize) -> bool {
    if count > CAP { return false; }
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

#[panic_handler]
fn panic(_: &core::panic::PanicInfo) -> ! {
    core::arch::wasm32::unreachable()
}
