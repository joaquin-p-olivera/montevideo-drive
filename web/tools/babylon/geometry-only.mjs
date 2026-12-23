import { fileURLToPath } from 'node:url';

// The remaining survey builders use CPU geometry, math and material descriptions.
// Resolve their bare imports (including utilities) to the same core so that
// WebGL programs, shader strings and renderer initialization stay out of Babylon.
const core = fileURLToPath(import.meta.resolve('three/src/Three.Core.js'));
export const geometryOnly = {
  name: 'geometry-only',
  setup(builder) {
    builder.onResolve({ filter: /^three$/ }, () => ({ path: core }));
  },
};
