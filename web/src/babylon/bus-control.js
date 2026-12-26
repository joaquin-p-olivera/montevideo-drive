import { toggleDoor } from '../bus-doors.js';

export function busControl(traffic) {
  let bus,
    angle = 0;
  function exit() {
    if (bus) {
      bus.doors.manual = false;
      bus.doors.lamps = null;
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
      if (bus) bus.doors.manual = true;
      return true;
    }
    if (!current()) return false;
    if (code === 'KeyC') {
      angle = (angle + 1) % 3;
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
    if (angle === 1) return { eye: at(11.6, 6.7, 2.18), aim: at(0.82, 0, 1.62), fov: 0.65 };
    if (angle === 2) return { eye: at(4.69, -0.65, 1.89), aim: at(7, -0.44, 0.66), fov: 1.49 };
    return { eye: at(0.05, 4.48, 1.84), aim: at(0.05, 1, 1.5), fov: 1.65 };
  }
  function hint() {
    const { leaves, lamps } = bus.doors;
    const labels = leaves.map((leaf, i) => i + 1 + ' ' + (leaf.open ? 'Cerrar' : 'Abrir')).join(' · ');
    return (
      labels +
      ' · L ' +
      (lamps === null ? 'Auto' : lamps ? 'Encendidas' : 'Apagadas') +
      ' · U Cambiar o salir'
    );
  }
  return { exit, current, key, view, hint };
}
