import { electricVoice } from './byd-audio.mjs';
import { dieselVoice } from './torino-audio.mjs';
import { StepClock, stepSurface } from './footsteps.mjs';

// Local synthesis. No external recordings, downloads or audio work on the physics step.
const clip = (x) => Math.max(0, Math.min(1, x));
const key = 'montevideo-drive.sound';
export function soundSettings(raw) {
  try {
    const saved = JSON.parse(raw);
    if (Number.isFinite(saved?.volume)) {
      return { volume: clip(saved.volume), muted: saved.muted === true };
    }
  } catch {
    /* malformed or obsolete preference */
  }
  return { volume: 0.45, muted: false };
}

// Cars without physical transmission telemetry use a
// four-speed automatic with hysteresis so hovering at a shift point stays quiet.
const shifts = [8, 15, 23];
const ratios = [455, 266, 183, 133];
const converterSlip = 390;
export function drivetrain(v, throttle, brake, handbrake, slip, previousGear = 0, wet = 0, box, contacts) {
  const speed = Math.abs(v);
  let gear = previousGear;
  while (gear < shifts.length && speed > shifts[gear]) gear++;
  while (gear > 0 && speed < shifts[gear - 1] - 1.5) gear--;
  const braking = brake || v * throttle < 0;
  const load = !braking && !handbrake && throttle !== 0;
  const rpm = 810 + speed * ratios[gear] + (load ? converterSlip : 0);
  // The gearbox can retain wheelspin while the suspension is in free flight.
  const rolling = contacts === 0 ? 0 : clip((speed - 0.3) / 11);
  return {
    speed,
    gear: box?.gear ?? gear,
    rpm: box?.rpm ?? rpm,
    torque: box?.torque,
    load,
    rolling,
    brake: braking ? rolling : 0,
    skid:
      contacts === 0
        ? 0
        : Math.max(
            box?.spin ?? 0,
            rolling * Math.max(Number(handbrake ?? 0), clip((Math.abs(slip) - 0.8) / 3))
          ) *
          (1 - 0.55 * wet),
    spray: rolling * wet,
  };
}

// A held key is a demand for speed. Once acceleration stops, the automatic
// settles into a taller ratio and needs only enough torque to sustain speed.
export class EngineResponse {
  update(motor, time) {
    if (!motor) {
      this.last = undefined;
      return { rpm: 810, load: 0 };
    }
    if (motor.torque !== undefined) return { rpm: motor.rpm, load: motor.torque };
    const { speed, gear, load } = motor;
    if (!this.last) {
      this.steady = 0;
      this.cruise = 0;
      this.recover = time;
    } else {
      const dt = Math.max(0, time - this.last.time);
      const steadySpeed = Math.abs(speed - this.last.speed) <= 0.6 * dt;
      if (gear > this.last.gear) this.recover = time + 0.16;
      const holding = load && speed > 5 && steadySpeed;
      this.steady = holding ? this.steady + dt : 0;
      // Keep the taller ratio on lift-off until the normal downshift.
      const coasting = !load && gear === 2 && this.last.gear === gear;
      const target = coasting ? this.cruise : this.steady > 0.22 ? 1 : 0;
      this.cruise += (target - this.cruise) * (1 - Math.exp(-dt / (target ? 0.28 : 0.12)));
    }
    this.last = { time, speed, gear };
    // Smooth, irregular corrections under the governor. Modulate intake
    // and converter slip together, never the actual speed of the car.
    const pressure =
      0.24 + 0.065 * Math.sin(3.7 * time + Math.sin(1.8 * time)) + 0.035 * Math.sin(8.1 * time);
    const torque = load ? (1 - (1 - pressure) * this.cruise) * clip(1 - (this.recover - time) / 0.16) : 0;
    const drop = gear === 2 ? ratios[2] - ratios[3] : 0;
    return {
      rpm: motor.rpm - speed * drop * this.cruise - converterSlip * (Number(load) - torque),
      load: torque,
    };
  }
}

// A single street bed follows local traffic rather than allocating a voice per car.
export function trafficLevel(pos, cars, floor = 0) {
  const heightSq = ((pos.z ?? 0) - floor) ** 2;
  let level = 0;
  for (const { body, v, bus } of cars) {
    if (!body) continue;
    const distanceSq = (pos.x - body.x) ** 2 + (pos.y - body.y) ** 2 + heightSq;
    level += ((0.12 + clip(v / 11)) * (bus ? 1.5 : 1)) / (1 + distanceSq / 140);
  }
  return clip(level);
}

// Sole resonance (Hz), friction band (Hz), friction duration (s).
const surfaces = {
  road: [136, 1550, 0.085],
  paving: [190, 2900, 0.06],
  grass: [90, 4200, 0.18],
  sand: [80, 970, 0.24],
};

export function synth(ctx) {
  const master = ctx.createGain();
  master.gain.value = 0;
  let silent = true;
  master.connect(ctx.destination);
  let diesel, electric;
  function voice(source) {
    const gain = ctx.createGain();
    gain.gain.value = 0;
    source.connect(gain).connect(master);
    return gain.gain;
  }
  function tone(type, hz) {
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = hz;
    const level = voice(osc);
    osc.start();
    return { hz: osc.frequency, level };
  }
  const noise = ctx.createBufferSource();
  noise.buffer = ctx.createBuffer(1, ctx.sampleRate * 9, ctx.sampleRate);
  const data = noise.buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  noise.loop = true;
  function band(hz, q) {
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = hz;
    filter.Q.value = q;
    noise.connect(filter);
    return voice(filter);
  }
  // Short-lived layers share the street noise buffer and the master gain.
  // Schedule the entire transient on the audio clock, independent of FPS.
  function hit(hz, peak, length, delay = 0, friction = false) {
    // Keep continuous voices in sync, but never queue muted hits that could outlast mute.
    if (silent) return;
    const t = ctx.currentTime + delay;
    const src = friction ? ctx.createBufferSource() : ctx.createOscillator();
    let out = src;
    if (friction) {
      src.buffer = noise.buffer;
      out = ctx.createBiquadFilter();
      out.type = 'bandpass';
      out.frequency.value = hz;
      src.connect(out);
    } else {
      src.frequency.setValueAtTime(hz, t);
      src.frequency.exponentialRampToValueAtTime(hz * 0.5, t + length);
    }
    const gain = voice(out);
    gain.setValueAtTime(0, t);
    gain.linearRampToValueAtTime(peak, t + 0.004);
    gain.exponentialRampToValueAtTime(0.0001, t + length);
    if (friction) src.start(t, Math.random() * (noise.buffer.duration - length));
    else src.start(t);
    src.stop(t + length);
  }
  const city = band(245, 0.55),
    road = band(890, 0.65),
    tyres = band(2040, 2.7);
  noise.start();
  // Four slightly unequal firings per 720-degree cycle. Keep their
  // harmonics phase-locked and let the exhaust damp the high orders.
  const response = new EngineResponse();
  let lastImpact = -1,
    lastBump = -1;
  const exhaust = ctx.createOscillator();
  const partials = new Float32Array(41);
  const strengths = [1, 0.89, 1.04, 0.92];
  const real = new Float32Array(partials.length);
  for (let n = 1; n < partials.length; n++) {
    for (let cylinder = 0; cylinder < 4; cylinder++) {
      const angle = (n * cylinder * Math.PI) / 2;
      const energy = strengths[cylinder] / (1 + (n / 8) ** 2);
      real[n] += energy * Math.cos(angle);
      partials[n] += energy * Math.sin(angle);
    }
  }
  exhaust.setPeriodicWave(ctx.createPeriodicWave(real, partials));
  exhaust.frequency.value = 810 / 120;
  // Small broadband timing variations avoid a perfectly repeating buzz.
  const jitter = ctx.createBiquadFilter();
  jitter.type = 'lowpass';
  jitter.frequency.value = 27;
  const spread = ctx.createGain();
  spread.gain.value = 620;
  noise.connect(jitter).connect(spread).connect(exhaust.detune);
  const muffler = ctx.createBiquadFilter();
  muffler.type = 'lowpass';
  muffler.Q.value = 0.45;
  exhaust.connect(muffler);
  const rumble = voice(muffler);
  exhaust.start();
  const induction = ctx.createGain();
  induction.gain.value = 1;
  const pulses = ctx.createGain();
  pulses.gain.value = 0.95;
  exhaust.connect(pulses).connect(induction.gain);
  noise.connect(induction);
  const intake = ctx.createBiquadFilter();
  intake.type = 'bandpass';
  intake.Q.value = 2;
  induction.connect(intake);
  const air = voice(intake);
  const wind = band(440, 0.45);
  const brakes = tone('sine', 1650),
    squeal = tone('sine', 900);
  const horns = [tone('triangle', 405), tone('triangle', 510)];
  const ramp = (param, value, seconds = 0.05) => param.setTargetAtTime(value, ctx.currentTime, seconds);
  return {
    volume(value) {
      silent = value === 0;
      ramp(master.gain, value, 0.01);
    },
    relay(on, delay = 0) {
      hit(on ? 1480 : 1060, 0.075, 0.038, delay);
      hit(3100, 0.12, 0.022, delay, true);
    },
    busDoor(open, stop, delay = 0) {
      if (stop) {
        hit(open ? 125 : 92, open ? 0.09 : 0.17, 0.18, delay);
        hit(820, 0.12, 0.085, delay + 0.014, true);
      } else {
        hit(420, 0.1, 0.12, delay);
        hit(open ? 1950 : 1320, 0.31, 0.52, delay + 0.016, true);
        hit(680, 0.14, 0.68, delay + 0.03, true);
      }
    },
    horn(on) {
      for (const note of horns) ramp(note.level, on ? 0.095 : 0, 0.009);
    },
    footstep(surface, strength) {
      const [sole, scuff, length] = surfaces[surface];
      hit(sole, 0.13 * strength, strength > 1 ? 0.17 : 0.1);
      hit(scuff, 0.26 * strength, length, 0.012, true);
    },
    door(entering) {
      // Latch click, then panel thump and short metallic catch. The cabin
      // muffles the higher frequencies when closing the door from inside.
      hit(3600, 0.27, 0.065, 0, true);
      hit(entering ? 111 : 145, 0.23, 0.24, 0.23);
      hit(entering ? 720 : 2150, 0.32, 0.105, 0.245, true);
    },
    mix(motor, traffic, bus) {
      if (bus?.electric) electric ??= electricVoice(ctx, master);
      else if (bus) diesel ??= dieselVoice(ctx, master);
      diesel?.(bus?.electric ? undefined : bus);
      electric?.(bus?.electric ? bus : undefined);
      // Four cylinders, two firings per crank revolution.
      const t = ctx.currentTime;
      if (motor?.impact > 0.18 && t - lastImpact > 0.19) {
        lastImpact = t;
        hit(102, 0.45 * motor.impact, 0.34);
        hit(545, 0.64 * motor.impact, 0.27, 0.004, true);
        hit(1820, 0.28 * motor.impact, 0.16, 0.045, true);
      }
      if (motor?.bump > 0.16 && t - lastBump > 0.1) {
        lastBump = t;
        hit(114, 0.29 * motor.bump, 0.16);
        hit(368, 0.32 * motor.bump, 0.19, 0.024, true);
      }
      const { load, rpm } = response.update(motor, t);
      const rev = clip((rpm - 810) / 4300);
      const idle = (1 - clip(rev * 6)) * (14 * Math.sin(8 * t) + 9 * Math.sin(17 * t));
      const hz = (rpm + idle) / 30;
      ramp(exhaust.frequency, hz / 4, 0.068);
      ramp(muffler.frequency, 180 + hz * 1.4 + load * 380, 0.07);
      ramp(rumble, motor ? 0.085 + 0.03 * rev + 0.155 * load : 0, 0.045);
      ramp(intake.frequency, 175 + hz * 3.7 + load * 130);
      ramp(air, motor ? 0.05 + rev * 0.085 + load * 0.24 : 0, 0.055);
      ramp(wind, 0.19 * clip(((motor?.speed ?? 0) / 27) ** 2), 0.24);
      const skid = motor?.skid ?? 0;
      ramp(brakes.level, (motor?.brake ?? 0) * 0.013);
      ramp(squeal.hz, 840 + 260 * skid);
      ramp(squeal.level, 0.026 * skid);
      ramp(tyres, 0.24 * (motor?.scrape ?? 0) + 0.22 * skid + 0.09 * (motor?.brake ?? 0));
      ramp(road, 0.16 * (motor?.rolling ?? 0) + 0.12 * traffic + 0.18 * (motor?.spray ?? 0));
      ramp(city, 0.09 + 0.2 * traffic, 0.23);
    },
  };
}

export function drivingAudio(car, input, traffic) {
  if (!window.AudioContext) return;
  const ui = document.getElementById('sound');
  const toggle = document.getElementById('mute');
  const slider = document.getElementById('volume');
  let settings = soundSettings(null);
  try {
    settings = soundSettings(localStorage.getItem(key));
  } catch {
    /* private browsing */
  }
  const steps = new StepClock();
  const reverse = ['KeyS', 'ArrowDown'];
  const forward = ['KeyW', 'ArrowUp'];
  let ctx,
    audio,
    last,
    flashing = false,
    gear = 0,
    paused = false;
  function refresh() {
    const silent = settings.muted || settings.volume === 0;
    toggle.textContent = silent ? '🔇' : '🔊';
    toggle.title = silent ? 'Activar sonido' : 'Silenciar';
    toggle.setAttribute('aria-label', toggle.title);
    slider.value = Math.round(settings.volume * 100);
    audio?.volume(silent ? 0 : settings.volume);
  }
  function start() {
    if (paused || settings.muted || !settings.volume) return;
    try {
      if (!ctx) {
        ctx = new AudioContext();
        audio = synth(ctx);
        refresh();
      }
      ctx.resume().catch(() => {
        settings.muted = true;
        refresh();
      });
    } catch {
      ui.hidden = true;
      ctx?.close();
    }
  }
  function save() {
    try {
      localStorage.setItem(key, JSON.stringify(settings));
    } catch {
      /* session only */
    }
    refresh();
    if (!ctx || ctx.state !== 'running') start();
  }
  refresh();
  ui.hidden = false;
  toggle.addEventListener('click', (event) => {
    settings.muted = settings.volume > 0 && !settings.muted;
    if (!settings.volume) settings.volume = 0.45;
    save();
    if (event.detail) toggle.blur();
  });
  slider.addEventListener('input', () => {
    settings.volume = Number(slider.value) / 100;
    settings.muted = false;
    save();
  });
  slider.addEventListener('pointerup', () => slider.blur());

  // Trigger on key events so a short honk survives a slow render frame.
  const strokes = new WeakMap();
  const release = () => audio?.horn(false);
  addEventListener('keydown', (e) => {
    if (
      !paused &&
      e.code === 'KeyH' &&
      !e.repeat &&
      (car.mesh?.visible ?? car.audible) &&
      !car.parked &&
      !e.target.closest('input,select')
    )
      audio?.horn(true);
  });
  addEventListener('keyup', (e) => {
    if (e.code === 'KeyH') release();
  });
  addEventListener('blur', release);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      release();
      steps.reset();
      ctx?.suspend();
    } else if (ctx) start();
  });
  return {
    start,
    pause(value) {
      paused = value;
      release();
      if (paused) ctx?.suspend();
      else if (!document.hidden) start();
    },
    door(entering) {
      release();
      steps.reset();
      if (audio && ctx.state === 'running' && !document.hidden && !settings.muted && settings.volume) {
        audio.door(entering);
      }
    },
    update(player, dt, signal = false, bus) {
      if (!audio || ctx.state !== 'running' || document.hidden) return;
      const audible = bus ? !!bus.doors.lighting : player === car;
      if (audible && signal !== flashing) audio.relay(signal);
      flashing = audible && signal;
      if (bus?.doors.lighting) {
        for (const leaf of bus.doors.leaves) {
          const prev = strokes.get(leaf);
          const stopped = leaf.travel === Number(leaf.open);
          if (prev ? prev.open !== leaf.open : !stopped) audio.busDoor(leaf.open, false);
          if (prev && !prev.stopped && stopped) audio.busDoor(leaf.open, true);
          strokes.set(leaf, { open: leaf.open, stopped });
        }
      }
      let motor;
      if (!bus && player === car) {
        const { x, y } = car.pos;
        const slip =
          last && dt > 0
            ? ((y - last.y) * Math.cos(car.heading) - (x - last.x) * Math.sin(car.heading)) / dt
            : 0;
        const throttle = input.axis(reverse, forward);
        motor = drivetrain(
          car.v,
          throttle,
          input.down('Space'),
          car.pressure > 0.05 ? car.pressure : 0,
          slip,
          gear,
          car.wet,
          car.automatic,
          car.corners?.contacts
        );
        motor.impact = car.impact?.energy;
        motor.scrape = car.impact?.scrape;
        motor.bump = car.corners?.shock;
        gear = motor.gear;
        last = { x, y };
      } else if (last) {
        release();
        last = undefined;
        gear = 0;
      }
      const strength = steps.update(player, dt);
      if (strength && !settings.muted && settings.volume) {
        audio.footstep(stepSurface(car.ground, player.pos), strength);
      }
      // Walker z is survey elevation. Before the first walking tick the feet are on the street.
      const floor = !bus && player.onFoot ? (player.floorZ ?? player.pos.z) : 0;
      audio.mix(motor, trafficLevel(bus?.body ?? player.pos, traffic.cars, floor), bus?.transmission);
    },
  };
}
