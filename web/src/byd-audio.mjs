// Synthesized traction, reduction gear and ventilation. Frequency tracks the
// rotor even during lift-off. Recovery changes the balance of the harmonics.
export function electricVoice(ctx, master) {
  const cab = ctx.createBiquadFilter();
  cab.type = 'lowpass';
  cab.connect(master);
  function layer(source) {
    const out = ctx.createGain();
    out.gain.value = 0;
    source.connect(out).connect(cab);
    return out.gain;
  }
  function motor() {
    const tone = ctx.createOscillator();
    const level = layer(tone);
    tone.start();
    return { level, hz: tone.frequency };
  }
  const rotor = motor(),
    field = motor(),
    gear = motor(),
    inverter = motor();
  const noise = ctx.createBufferSource();
  noise.buffer = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
  const samples = noise.buffer.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
  noise.loop = true;
  noise.start();
  function band(hz, q) {
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = q;
    f.frequency.value = hz;
    noise.connect(f);
    return layer(f);
  }
  const fan = band(172, 1.5),
    road = band(475, 0.74),
    air = band(2870, 1.2);
  let brake = 0;
  return (state, time = ctx.currentTime) => {
    const set = (p, value, lag = 0.055) => p.setTargetAtTime(value, time, lag);
    const { rpm = 0, load = 0, regen = 0, speed = 0, cabin = false } = state ?? {};
    const hz = rpm / 60;
    const rolling = Math.min(1, Math.abs(speed) / 22);
    const moving = Math.min(1, Math.abs(speed) / 1.8);
    const recovery = Math.min(1, regen);
    const whine = (moving * (0.07 + load * 0.9 + recovery * 0.55)) / (1 + rolling * 1.8);
    set(cab.frequency, cabin ? 1120 : 4300, 0.12);
    function tone(voice, freq, level) {
      set(voice.hz, Math.max(20, freq), 0.04);
      set(voice.level, state ? level : 0);
    }
    tone(rotor, 4 * hz, 0.095 * whine);
    tone(field, 8 * hz, 0.045 * whine * (1 + recovery));
    tone(gear, 19 * hz, 0.016 * whine);
    tone(inverter, 760 + hz * 2.3 + 8 * Math.sin(time * 4), 0.009 * whine * (1 + recovery));
    set(fan, state ? 0.085 + 0.06 * load : 0, 0.14);
    set(road, state ? 0.26 * rolling ** 0.72 : 0, 0.1);
    const release = state && brake > 0.5 && state.brake < brake;
    set(air, release ? 0.135 * brake : 0, release ? 0.012 : 0.12);
    brake = state?.brake ?? 0;
  };
}
