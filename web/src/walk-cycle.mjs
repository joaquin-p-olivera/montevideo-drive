// P3D exports in metres, feet on Y=0, facing local +X. Each in-place
// clip supplies its own distance per full stride at the reference height.
export const pedestrianHeight = 1.76;
export const defaultStride = (2 * Math.PI) / 5.2;

export function gaitDistance(person) {
  return person.travel - 2 * (person.reverseTravel ?? 0);
}

export function walkPhase(person, stride = defaultStride) {
  return person.phase + (gaitDistance(person) / (stride * person.scale)) * (2 * Math.PI);
}

// Read the packed world pose, not the slot assigned to the previous walker.
export function walkPose(person, torso, feet, index, stride = defaultStride) {
  const k = index * 16;
  const cycles = walkPhase(person, stride) / (2 * Math.PI);
  return {
    phase: cycles - Math.floor(cycles),
    yaw: Math.atan2(-torso[k + 2], torso[k]),
    floor: Math.min(feet[2 * k + 13], feet[2 * k + 29]) - 0.073 * person.scale,
  };
}

// P3D #393 exports one metre-scale stride in one second. Invert the
// quadratic start clip using distance since the most recent departure.
export function pedestrianClip(distance, scale, stoppedSeconds, atCurb) {
  if (stoppedSeconds != null) return { name: atCurb ? 'wait' : 'idle', seconds: stoppedSeconds };
  const metres = Math.max(0, distance / scale);
  return metres < 0.3
    ? { name: 'start', seconds: Math.sqrt(metres / 1.2) }
    : { name: 'walk', seconds: (0.5 + (metres - 0.3) / 1.2) % 1 };
}
