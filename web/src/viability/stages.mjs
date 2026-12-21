export const stages = [
  ['A', 'Buceo base', 60],
  ['B', 'Fachadas y materiales', 60],
  ['C', 'Árboles y tránsito', 50],
  ['D', 'Luz y sombras', 40],
  ['E', 'Vidrieras y reflejos', 35],
  ['F', 'Detalle por sector', 30],
];

export function plan(mode, first) {
  const backends = ['webgl', 'webgpu'];
  if (!backends.includes(first)) throw Error('Motor desconocido');
  if (first === 'webgpu') backends.reverse();
  if (mode === 'long') return [{ stage: 'F', backend: first, laps: 30 }];
  const sequence = stages.filter(([id]) => mode === 'all' || mode === id);
  if (!sequence.length) throw Error('Etapa desconocida');
  return sequence.flatMap(([stage]) => backends.map((backend) => ({ stage, backend, laps: 1 })));
}
