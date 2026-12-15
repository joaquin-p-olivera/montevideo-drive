// Serve the decoder shipped with the locked Three revision from the
// same origin, including under a GitHub Pages repository subpath.
import { copyFile } from 'node:fs/promises';

for (const extension of ['js', 'wasm']) {
  const file = 'basis_transcoder.' + extension;
  await copyFile('node_modules/three/examples/jsm/libs/basis/' + file, 'public/basis/' + file);
}
