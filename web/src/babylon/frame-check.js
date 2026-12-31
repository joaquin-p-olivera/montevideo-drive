// A ready scene can still submit an invalid WebGPU frame. Sample the swap
// texture itself, before the compositor presents it. DOM overlays (including
// the FPS counter and map) are intentionally outside this check.
export function emptyFrame(bytes) {
  if (!bytes.length) return false;
  for (let i = 0; i < bytes.length; i += 4) {
    if (bytes[i] || bytes[i + 1] || bytes[i + 2]) return false;
  }
  return true;
}

async function sample(context, device) {
  const texture = context.getCurrentTexture();
  const { width, height, format } = texture;
  if (width < 64 || height < 4 || !['bgra8unorm', 'rgba8unorm'].includes(format)) return false;
  // Three 64-pixel strips. Only 768 bytes cross back to the CPU.
  const buffer = device.createBuffer({
    size: 768,
    usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
  });
  try {
    const commands = device.createCommandEncoder();
    for (let i = 0; i < 3; i++) {
      const x = Math.floor(((width - 64) * (i + 1)) / 4);
      const y = Math.floor((height * (i + 1)) / 4);
      commands.copyTextureToBuffer({ texture, origin: [x, y] }, { buffer, offset: i * 256 }, [64, 1]);
    }
    device.queue.submit([commands.finish()]);
    await buffer.mapAsync(GPUMapMode.READ);
    return emptyFrame(new Uint8Array(buffer.getMappedRange()));
  } finally {
    buffer.destroy();
  }
}

export function frameCheck(canvas, recover) {
  const context = canvas.getContext('webgpu');
  const config = context?.getConfiguration?.();
  if (!config || !(config.usage & GPUTextureUsage.COPY_SRC)) return;
  const { device } = config;
  let pending = false,
    checking = false,
    stopped = false,
    misses = 0,
    nextErrorCheck = 0;
  function stop(reason, lost) {
    if (stopped) return;
    stopped = true;
    recover(reason, lost);
  }
  function request() {
    pending = true;
  }
  device.lost.then((event) => {
    if (event.reason !== 'destroyed') stop('Se perdió el dispositivo WebGPU.', true);
  });
  device.addEventListener('uncapturederror', () => {
    const now = performance.now();
    if (now < nextErrorCheck) return;
    nextErrorCheck = now + 5000;
    request();
  });
  async function check() {
    if (stopped || checking || document.hidden) return true;
    checking = true;
    pending = false;
    try {
      const blank = await sample(context, device);
      misses = blank ? misses + 1 : 0;
      if (misses >= 3) stop('WebGPU entregó tres cuadros vacíos.');
      else if (blank) request();
      return stopped || !blank;
    } catch {
      // An unsupported readback does not imply an empty scene.
      misses = 0;
      return true;
    } finally {
      checking = false;
    }
  }
  return {
    check,
    request,
    afterDraw() {
      if (pending && !checking) void check();
    },
  };
}

// Keep the ready callback removable even if Babylon never settles its wait.
export async function presentationReady(scene, engine, signal) {
  signal?.throwIfAborted();
  let ready, expired, failed, cancel;
  try {
    await new Promise((resolve, reject) => {
      ready = () => resolve();
      cancel = () => reject(signal.reason);
      signal?.addEventListener('abort', cancel, { once: true });
      expired = scene.onReadyTimeoutObservable.addOnce(() => reject(Error('La escena no respondió.')));
      failed = engine.onEffectErrorObservable.add(({ effect, errors }) => {
        if (!effect.isReady() && effect.allFallbacksProcessed()) reject(Error(errors));
      });
      scene.executeWhenReady(ready);
    });
  } finally {
    signal?.removeEventListener('abort', cancel);
    scene.onReadyObservable.removeCallback(ready);
    scene.onReadyTimeoutObservable.remove(expired);
    engine.onEffectErrorObservable.remove(failed);
  }
}

// Let submitted reads release their buffers. Never publish a late result.
// Automatic runs without a readback must also drain the reset pose.
export async function verifiedFrame(visible, queue, signal) {
  const shown = await visible;
  signal?.throwIfAborted();
  if (shown && queue) {
    await firstView(queue.onSubmittedWorkDone(), 90000);
    signal?.throwIfAborted();
  }
  return shown;
}

// Navigation can leave the old document alive until the retry responds.
// Cancel only its pending callback, never work already submitted to the GPU.
export function presentationFrame(signal) {
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted();
    const id = requestAnimationFrame(() => {
      signal?.removeEventListener('abort', cancel);
      resolve();
    });
    function cancel() {
      cancelAnimationFrame(id);
      reject(signal.reason);
    }
    signal?.addEventListener('abort', cancel, { once: true });
  });
}

// Babylon clears its ready observers on timeout without rejecting
// whenReadyAsync(). Bound the entire first view, including the GPU read.
export async function firstView(promise, timeout) {
  let timer;
  try {
    await Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(Error('La primera vista no respondió a tiempo.')), timeout);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
