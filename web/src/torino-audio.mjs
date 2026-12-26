// Six firings per two revolutions. Use an integral number of cycles to
// loop the pressure wave without clicks, even during a gear change.
export function dieselVoice(ctx, master) {
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.connect(master);
  let seed = 49;
  const noise = () => ((seed = Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2147483648 - 1;
  function layer(fn) {
    const buf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = fn(i / data.length);
    const src = ctx.createBufferSource(),
      gain = ctx.createGain();
    src.buffer = buf;
    src.loop = true;
    gain.gain.value = 0;
    src.connect(gain).connect(filter);
    src.start();
    return { rate: src.playbackRate, gain: gain.gain };
  }
  const exhaust = layer((t) => {
    const u = 36 * t,
      phase = 2 * Math.PI * u;
    const pressure = [1, 0.84, 0.94, 0.91, 0.82, 0.99][Math.floor(u) % 6];
    return (
      pressure *
      (0.51 * Math.sin(phase) +
        0.33 * Math.sin(phase * 2 - 0.8) +
        0.21 * Math.sin(3 * phase + 0.32) +
        0.12 * Math.sin(phase * 5) +
        0.074 * Math.sin(8 * phase) +
        0.06 * Math.sin(phase / 2))
    );
  });
  let smooth = 0;
  const injectors = layer((t) => {
    const u = (36 * t) % 1;
    smooth += 0.27 * (noise() - smooth);
    return Math.exp(-10 * u) * (smooth * 2 + 0.45 * Math.sin(58 * u) + 0.24 * Math.sin(102 * u));
  });
  const air = layer(noise);
  const turbo = layer((t) => Math.sin(2 * Math.PI * 864 * t));
  let brake = 0;
  return (state, time = ctx.currentTime) => {
    const set = (p, v, d = 0.055) => p.setTargetAtTime(v, time, d);
    const { rpm = 660, load = 0, cabin = false, speed = 0 } = state ?? {};
    const rate = (rpm + 8 * Math.sin(time * 10) + 5 * Math.sin(time * 17)) / 720;
    set(filter.frequency, cabin ? 930 : 4100, 0.14);
    set(exhaust.rate, rate);
    set(injectors.rate, rate);
    set(exhaust.gain, state ? 0.14 + 0.21 * load : 0);
    set(injectors.gain, state ? 0.18 + 0.16 * load : 0);
    set(turbo.rate, 0.64 + rpm / 2600 + 0.18 * load, 0.32);
    set(turbo.gain, state ? 0.014 * load * Math.min(1, rpm / 1700) : 0, 0.18);
    const hiss = state && brake > 0.55 && state.brake < brake ? brake * 0.17 : 0;
    brake = state?.brake ?? 0;
    if (hiss) set(air.gain, hiss, 0.01);
    else set(air.gain, state ? 0.0015 * Math.abs(speed) : 0, state ? 0.13 : 0.04);
  };
}
