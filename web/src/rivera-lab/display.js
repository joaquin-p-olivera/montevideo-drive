import * as THREE from 'three';

// Normalised bands measured on the rectified Rivera pane. This public
// proxy uses only the shelf layout, not pixels from the private survey.
export function displayAtlas() {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 512;
  const c = canvas.getContext('2d');
  let seed = 724;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  c.fillStyle = '#152223';
  c.fillRect(0, 0, 1024, 512);
  const palette = ['#627e72', '#b2593e', '#8f996c', '#b3b79e', '#465c70', '#a89270', '#875139'];
  for (const y of [60, 115]) {
    c.fillStyle = '#ffe9af';
    c.fillRect(y === 60 ? 0 : 405, y, 1024, 4);
  }
  for (const [top, bottom] of [
    [137, 237],
    [291, 355],
    [364, 428],
    [436, 501],
  ]) {
    let tint;
    for (let i = 0; i < 48; i++) {
      if (!tint || random() < 0.23) tint = palette[Math.floor(random() * palette.length)];
      if (random() < 0.07) continue;
      const x = i * 21.5,
        h = (bottom - top) * (0.53 + 0.39 * random());
      c.fillStyle = tint;
      c.fillRect(x + 5, bottom - h, 8, 14);
      c.fillRect(x, bottom - h + 10, 18, h - 10);
      c.fillStyle = 'rgba(246,238,209,.38)';
      c.fillRect(x + 2, bottom - h * 0.62, 14, 12);
      c.fillRect(x + 2, bottom - h + 14, 2, h * 0.55);
      c.fillStyle = 'rgba(0,0,0,.35)';
      c.fillRect(x + 13, bottom - h + 10, 5, h - 10);
    }
    c.fillStyle = '#747164';
    c.fillRect(0, bottom, 1024, bottom === 237 ? 47 : 6);
  }
  return new THREE.CanvasTexture(canvas);
}

export function displayBays(openings) {
  return openings.map(({ position: [x, , z], height, display }) => {
    const s = -(x + 33.72234) * 0.59271852 + (-z - 116.12997) * 0.80540968;
    const t = (x + 33.72234) * 0.80540968 + (-z - 116.12997) * 0.59271852;
    return (
      !!display &&
      Math.abs(height - 2.3) < 0.01 &&
      ((Math.abs(s - 94) < 0.15 && t > -21 && t < -11) || (Math.abs(t + 11) < 0.15 && s > 85 && s < 94))
    );
  });
}

export function installDisplay(mesh, local) {
  const panes = displayBays(mesh.userData.shopOpenings);
  if (panes.filter(Boolean).length !== 6) throw Error('Rivera glazing changed, recheck the six panes');
  const attr = new THREE.Float32BufferAttribute(
    panes.flatMap((hit, i) => Array(4).fill(hit ? 1 + (i % 3) : 0)),
    1
  );
  mesh.geometry.setAttribute('labPane', attr);
  const texture = local || displayAtlas();
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = local ? THREE.MirroredRepeatWrapping : THREE.RepeatWrapping;
  texture.anisotropy = 4;
  const mat = mesh.material,
    compile = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    compile.call(mat, shader, renderer);
    shader.uniforms.labDisplay = { value: texture };
    // Public shelf lighting exceeded the March reference by 18 RGB
    // levels in daylight. Keep the separate night exposure unchanged.
    shader.uniforms.labGain = { value: local ? new THREE.Vector2(3.4, 3.4) : new THREE.Vector2(0.45, 1.2) };
    shader.vertexShader =
      'attribute float labPane; varying float labIndex;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n labIndex=labPane;');
    shader.fragmentShader =
      'uniform sampler2D labDisplay; uniform vec2 labGain; varying float labIndex;\n' +
      shader.fragmentShader.replace(
        'totalEmissiveRadiance += vLamp.rgb * light',
        `
      if(labIndex>.5){
        // Behind the glazing but ahead of the existing reflection mix.
        vec2 at=vPane+.14*slope/vSize;
        vec2 edge=min(vPane,1.-vPane)*vSize;
        vec3 goods=texture2D(labDisplay,vec2(at.x*.83+labIndex*.41,clamp(at.y,.012,.988))).rgb;
        float reveal=smoothstep(.0,.15,min(edge.x,edge.y));
        totalEmissiveRadiance+=min(goods*mix(labGain.x,labGain.y,shopNight),vec3(1.45))*reveal*(.4+.6*facing)*(.61+.77*shopNight);
        light*=.12;
      }
      totalEmissiveRadiance += vLamp.rgb * light`
      );
  };
}
