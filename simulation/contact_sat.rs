// Offline experiment. One non-shared instance per caller, no imports or callbacks.
// JS supplies sin/cos from the same engine as vehicleContact. All units are metres.
#![no_std]

#[panic_handler]
fn panic(_: &core::panic::PanicInfo) -> ! {
    core::arch::wasm32::unreachable()
}

const CAP: usize = 4096;
const STRIDE: usize = 6;
static mut ROWS: [[f64; STRIDE]; CAP] = [[0.0; STRIDE]; CAP];

#[no_mangle]
pub extern "C" fn rows() -> *mut [f64; STRIDE] {
    core::ptr::addr_of_mut!(ROWS).cast()
}

#[no_mangle]
pub extern "C" fn capacity() -> usize {
    CAP
}

#[no_mangle]
pub extern "C" fn stride() -> usize {
    STRIDE
}

// Overwrite the front of the input with [original index, nx, ny] in hit order.
// A row is copied before writing, and the output cursor never leads the input.
#[no_mangle]
pub extern "C" fn contacts(
    count: usize, x: f64, y: f64, c: f64, s: f64, half: f64, width: f64,
) -> i32 {
    if count > CAP {
        return -1;
    }
    let mut hits = 0;
    'body: for i in 0..count {
        // SAFETY: i < count <= CAP, and the single-threaded caller cannot reenter.
        let [ox, oy, u, v, h, w] = unsafe { *rows().add(i) };
        let dx = ox - x;
        let dy = oy - y;
        let cos = (c * u + s * v).abs();
        let sin = (c * v - s * u).abs();
        let mut depth = f64::INFINITY;
        let mut normal = (0.0, 0.0);
        for (ax, ay, reach) in [
            (c, s, half + h * cos + w * sin),
            (-s, c, width + w * cos + h * sin),
            (u, v, h + half * cos + width * sin),
            (-v, u, w + width * cos + half * sin),
        ] {
            let d = dx * ax + dy * ay;
            let overlap = reach - d.abs();
            if overlap <= 1e-9 {
                continue 'body;
            }
            if overlap < depth {
                depth = overlap;
                normal = if d < 0.0 { (-ax, -ay) } else { (ax, ay) };
            }
        }
        // SAFETY: hits <= i, and the current row is already copied.
        let out = unsafe { &mut *rows().add(hits) };
        out[0] = i as f64;
        out[1] = normal.0;
        out[2] = normal.1;
        hits += 1;
    }
    hits as i32
}
