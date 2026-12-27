// Left half of the sheet is the entrance, right half the exit. Draw from
// the hinge towards the meeting seal so the second leaf can mirror the UVs.
export function doorSkin(electric) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d');
  const rect = (x, y, w, h, fill, r = 0) => {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    ctx.fill();
  };
  const gradient = (h, ...stops) => {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    stops.forEach((c, i) => g.addColorStop(i / (stops.length - 1), c));
    return g;
  };
  for (const exit of [false, true]) {
    ctx.save();
    ctx.translate(exit ? 256 : 0, 0);
    const skin = electric
      ? gradient(1024, '#262e36', '#0f1720', '#182029', '#36383a', '#151617')
      : gradient(1024, '#c6c9c8', '#f5f5f0', '#edece8', '#d1d0c7', '#a1a29e');
    rect(0, 0, 256, 1024, '#0b0e12');
    rect(7, 8, 236, 994, skin, 7);
    const windows = electric
      ? [[75, exit ? 651 : 810]]
      : [
          [66, 504],
          [614, 312],
        ];
    for (const [y, h] of windows) {
      const r = electric ? 9 : 28;
      rect(17, y - 8, 212, h + 18, '#7d8284', r + 8);
      rect(16, y - 10, 214, h + 18, '#0c1015', r + 8);
      rect(21, y - 6, 204, h + 10, '#384049', r + 4);
      rect(24, y - 3, 198, h + 6, '#141920', r + 3);
      ctx.globalCompositeOperation = 'destination-out';
      rect(27, y, 192, h, 'black', r);
      ctx.globalCompositeOperation = 'source-over';
    }
    for (const x of [3, 9, 238, 247]) rect(x, 8, 2, 992, '#6a7074');
    for (const y of [114, 830]) {
      rect(1, y, 15, 58, '#0d1014', 3);
      rect(4, y + 5, 7, 48, '#858b90', 2);
    }
    if (electric) {
      for (const [x, colour] of [
        [153, '#be2c24'],
        [194, '#ede8df'],
      ]) {
        rect(x - 14, 234, 28, 28, colour, 14);
        rect(x - 9, 246, 18, 4, colour === '#be2c24' ? '#fff' : '#25455e');
      }
      rect(92, 921, 60, 19, '#51575d', 6);
      rect(94, 922, 56, 15, '#090e12', 6);
    } else if (!exit) {
      rect(41, 587, 165, 6, '#939797', 3);
    }
    for (let i = 0; i < 6; i++) rect(11, 963 + i * 7, 225, 6, i % 2 ? '#697178' : '#bbc1c4');
    for (const x of [26, 120, 215]) {
      rect(x, 949, 6, 6, '#25282b', 3);
      rect(x + 1, 949, 4, 4, '#cdd0cb', 2);
    }
    ctx.restore();
  }
  // White texel for unadorned edges and grab rails in the same batch.
  rect(0, 0, 12, 12, 'white');
  return canvas;
}

// Local wheel coordinates keep the valve, stud shadows and embossed rings
// registered to the rolling rim on all four instances.
export function wheelSkin() {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d');
  g.translate(256, 256);
  function circle(x, y, r, color) {
    g.beginPath();
    g.arc(x, y, r, 0, 2 * Math.PI);
    g.fillStyle = color;
    g.fill();
  }
  g.fillStyle = '#dadada';
  g.fillRect(-256, -256, 512, 512);
  for (const [r, t] of [
    [235, 122],
    [233, 209],
    [221, 168],
    [220, 232],
    [183, 144],
    [181, 238],
    [171, 138],
    [166, 182],
    [159, 53],
    [155, 255],
    [145, 137],
    [139, 228],
    [133, 156],
    [104, 240],
    [97, 128],
    [94, 242],
    [63, 90],
    [60, 251],
    [56, 143],
    [53, 236],
    [43, 182],
    [39, 218],
  ])
    circle(0, 0, r, 'rgb(' + t + ',' + t + ',' + t + ')');
  for (let j = 0; j < 10; j++) {
    g.rotate(Math.PI / 5);
    circle(0, 112, 19, '#f5f6f7');
    circle(0, 110, 18, '#474547');
    circle(0, 111, 15, '#101419');
    g.save();
    g.rotate(Math.PI / 10);
    circle(0, 72, 12, '#393838');
    circle(0, 72, 9, '#121414');
    circle(0, 71, 8, '#bebdb9');
    circle(0, 70, 5, '#fff');
    g.restore();
  }
  for (let i = 0; i < 180; i++) {
    g.rotate(Math.PI / 90);
    g.fillStyle = '#999';
    g.fillRect(-1, 236, 2, 10);
  }
  return c;
}

// A reflector bowl with fluted silver facets, a central projector and
// a narrow, warm filament. The emission mask leaves the bezel unlit.
export function reflectorSkin() {
  const lens = document.createElement('canvas'),
    filament = document.createElement('canvas');
  const paint = (canvas, emission) => {
    canvas.width = canvas.height = 192;
    const ctx = canvas.getContext('2d');
    ctx.translate(96, 96);
    function ring(radius, colour) {
      ctx.fillStyle = colour;
      ctx.beginPath();
      ctx.arc(0, 0, radius, 0, Math.PI * 2);
      ctx.fill();
    }
    if (emission) {
      const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, 89);
      for (const [at, tint] of [
        [0, 'white'],
        [0.31, '#fff8ec'],
        [0.46, '#ada79e'],
        [0.78, '#ffe9bd'],
        [0.94, '#191717'],
        [1, 'black'],
      ])
        glow.addColorStop(at, tint);
      ring(138, glow);
      return;
    }
    ring(138, '#11151b');
    const chrome = ctx.createLinearGradient(0, -96, 0, 96);
    for (const [at, c] of [
      [0, '#fff'],
      [0.16, '#a5b5c0'],
      [0.39, '#424d58'],
      [0.58, '#141820'],
      [0.8, '#c9d8dc'],
      [1, '#f3efe2'],
    ])
      chrome.addColorStop(at, c);
    ring(94, chrome);
    ring(87, '#171c21');
    ring(81, chrome);
    ctx.save();
    for (let i = 0; i < 36; i++) {
      ctx.rotate(Math.PI / 18);
      ctx.fillStyle = i % 2 ? '#ffffff55' : '#00000047';
      ctx.beginPath();
      ctx.moveTo(0, 31);
      ctx.lineTo(6, 80);
      ctx.lineTo(-1, 80);
      ctx.fill();
    }
    ctx.restore();
    ring(45, '#1b2227');
    ring(39, chrome);
    ring(30, '#24303e');
    ring(14, '#898373');
    ctx.translate(-12, -16);
    ring(10, '#ecf8ff');
  };
  paint(lens, false);
  paint(filament, true);
  return { lens, filament };
}
