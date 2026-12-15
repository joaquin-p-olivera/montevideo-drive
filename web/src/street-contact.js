import * as THREE from 'three';

// One top-down channel, in local east/north coordinates. Compose with max
// so shared triangle edges cannot make darker seams. No per-frame update.
export function streetContact(city, props) {
  const [w,h] = city.size;
  const scale = Math.min(4,4096/Math.max(w,h));
  const nx = Math.ceil(w*scale), ny = Math.ceil(h*scale);
  const field = new Uint8Array(nx*ny);
  function stamp(x,y,radius,strength) {
    const u = (x/w+.5)*nx-.5, v = (y/h+.5)*ny-.5, r = radius*scale;
    const maxX = Math.min(nx-1,Math.floor(u+r)), maxY = Math.min(ny-1,Math.floor(v+r));
    for (let j=Math.max(0,Math.ceil(v-r)); j<=maxY; j++) {
      for (let i=Math.max(0,Math.ceil(u-r)); i<=maxX; i++) {
        const d = 1-((i-u)**2+(j-v)**2)/(r*r);
        if (d>0) field[j*nx+i] = Math.max(field[j*nx+i],strength*d*d);
      }
    }
  }
  function segment(x,y,ex,ey,radius,strength) {
    const n = Math.max(1,Math.ceil(Math.hypot(ex-x,ey-y)*scale));
    for (let i=0;i<=n;i++) stamp(x+(ex-x)*i/n,y+(ey-y)*i/n,radius,strength);
  }
  const {curb_pos:c,wall_pos:p,wall_bld:ids} = city.arrays;
  // Each quad starts at the two lower corners. Use that edge even
  // when the elevation change along the street exceeds the curb height.
  for (let i=0;i<c.length;i+=12) segment(c[i],c[i+1],c[i+3],c[i+4],.55,108);
  // Only ground-level edges. A setback roof or overhang must not leave
  // a second dark outline across the pavement below it.
  for (let i=0;i<ids.length;i+=3) {
    const base=city.buildings[ids[i]][0];
    for (let j=0;j<3;j++) {
      const a=(i+j)*3, b=(i+(j+1)%3)*3;
      if (p[a+2]<=base+.25 && p[b+2]<=base+.25)
        segment(p[a],p[a+1],p[b],p[b+1],1.1,175);
    }
  }
  for (const [x,y,,angle] of props.containers) {
    const dx=.55*Math.cos(angle), dy=.55*Math.sin(angle);
    segment(x-dx,y-dy,x+dx,y+dy,1.12,222);
  }
  for (const {x,y,heading} of props.furniture.benches) {
    const dx=-.72*Math.sin(heading), dy=.72*Math.cos(heading);
    segment(x-dx,y-dy,x+dx,y+dy,.68,160);
  }
  for (const {x,y} of props.furniture.bins) stamp(x,y,.65,210);
  for (const [x,y] of props.lamps) stamp(x,y,.48,160);
  const texture=new THREE.DataTexture(field,nx,ny,THREE.RedFormat);
  texture.magFilter=THREE.LinearFilter;
  texture.minFilter=THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps=true;
  texture.needsUpdate=true;
  return texture;
}
