import { VehicleLights } from '../vehicle-controls.mjs';
import { toggleDoor } from '../bus-doors.js';
import { driveTorino, transmission, services, approach, positionService } from '../torino-drive.mjs';

export function busControl(traffic, world) {
  let notice = '';
  function step(dt, keys) {
    if (current()?.transmission) {
      driveTorino(bus, world, dt, keys);
      bus.doors.lighting.advance(dt, { v: bus.v, heading: bus.heading, steer: bus.transmission.steer });
      bus.transmission.speed = bus.v;
      bus.transmission.cabin = angle === 1;
      bus.doors.lighting.cabin = angle === 1;
      if (Math.abs(bus.v) > 0.05) notice = '';
    }
  }
  let bus,
    angle = 0;
  function exit() {
    if (bus) {
      if (bus.transmission) {
        bus.v = 0;
        bus.wait = 0;
        bus.braking = true;
        bus.transmission = transmission();
      }
      bus.doors.manual = false;
      bus.doors.lamps = null;
      bus.doors.lighting = undefined;
      bus = null;
    }
  }
  function current() {
    if (bus && (!traffic.cars.includes(bus) || !bus.doors.manual)) exit();
    return bus;
  }
  function key(code) {
    if (code === 'KeyU') {
      const fleet = traffic.buses?.filter((b) => traffic.cars.includes(b)) ?? [];
      const next = fleet[fleet.indexOf(current()) + 1];
      exit();
      bus = next;
      angle = 0;
      notice = '';
      if (bus) {
        bus.doors.manual = true;
        if (bus.model === 'diesel') {
          bus.transmission ??= transmission();
          bus.service ??= 1;
          bus.doors.lighting = new VehicleLights();
        }
      }
      return true;
    }
    if (!current()) return false;
    if (bus.transmission) {
      if (code === 'KeyY') {
        bus.service ^= 1;
        notice = '';
        return true;
      }
      const lights = bus.doors.lighting;
      if (lights.press(code)) {
        bus.doors.lamps = lights.mode === 'auto' ? null : Number(lights.mode !== 'apagada');
        return true;
      }
      if (code === 'KeyZ') {
        bus.service = (bus.service + 1) % services.length;
        notice = '';
        return true;
      }
      if (code === 'KeyG') {
        notice = positionService(bus, world);
        return true;
      }
    }
    if (code === 'KeyC') {
      angle = (angle + 1) % (bus.transmission ? 4 : 3);
      return true;
    }
    if (code === 'KeyL') {
      const d = bus.doors;
      d.lamps = d.lamps === null ? 1 : d.lamps === 1 ? 0 : null;
      return true;
    }
    if (/^Digit[123]$/.test(code)) {
      toggleDoor(bus, Number(code.slice(-1)) - 1);
      return true;
    }
    return false;
  }
  function view() {
    if (!current()) return;
    const { x, y, heading: a } = bus.body,
      z = bus.mesh.position.y;
    const at = (f, s, h) => [
      x + 116 + f * Math.cos(a) + s * Math.sin(a),
      z - 15 + h,
      188 - y - f * Math.sin(a) + s * Math.cos(a),
    ];
    if (bus.transmission) {
      if (angle === 0) return { eye: at(-14, -2.35, 5.05), aim: at(3, 0, 1.28), fov: 0.84 };
      if (angle === 1) {
        const pitch = bus.mesh.rotation.z;
        return {
          eye: at(4.57, -0.65, 2.08 + 4.57 * pitch),
          aim: at(12, -0.65, 0.78 + 12 * pitch),
          fov: 1.27,
        };
      }
      if (angle === 2) return { eye: at(12, 5, 2.17), aim: at(1, 0, 1.63), fov: 0.65 };
    } else if (angle === 1) return { eye: at(11.6, 6.7, 2.18), aim: at(0.82, 0, 1.62), fov: 0.65 };
    if (!bus.transmission && angle === 2)
      return { eye: at(4.69, -0.65, 1.89), aim: at(7, -0.44, 0.66), fov: 1.49 };
    return { eye: at(0.05, 4.48, 1.84), aim: at(0.05, 1, 1.5), fov: 1.65 };
  }
  function hint() {
    const { leaves, lamps } = bus.doors;
    if (bus.transmission) {
      const i = bus.service;
      return (
        'Z ' +
        services[i].join(' ') +
        ' · Y Invertir · G ' +
        (notice || approach(i)) +
        ' · 1/2 Puertas · L Luces · U BYD'
      );
    }
    const labels = leaves.map((leaf, i) => i + 1 + ' ' + (leaf.open ? 'Cerrar' : 'Abrir')).join(' · ');
    return (
      labels +
      ' · L ' +
      (lamps === null ? 'Auto' : lamps ? 'Encendidas' : 'Apagadas') +
      ' · U Cambiar o salir'
    );
  }
  return { step, exit, current, key, view, hint };
}
