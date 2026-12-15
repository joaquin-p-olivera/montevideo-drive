import * as THREE from 'three';

// Synthetic Montevideo series for the simulator. No observed plates are copied.
const count=128;
export function preparePlates(material) {
  if(material.map) return;
  const canvas=document.createElement('canvas');
  canvas.width=2048; canvas.height=1024;
  const ctx=canvas.getContext('2d');
  ctx.textAlign='center';
  for(let i=0;i<count;i++){
    const x=i%8*256, y=Math.floor(i/8)*64;
    ctx.fillStyle='#f7f8f4'; ctx.fillRect(x,y,256,64);
    ctx.fillStyle='#17478a'; ctx.fillRect(x,y,256,14);
    ctx.fillStyle='white'; ctx.font='bold 12px sans-serif';
    ctx.fillText('URUGUAY',x+128,y+12);
    ctx.fillRect(x+223,y+2,22,11);
    ctx.fillStyle='#418ac5';
    for(let j=0;j<4;j++) ctx.fillRect(x+231,y+3+j*2,14,1);
    ctx.fillStyle='#12151a'; ctx.font='bold 52px sans-serif';
    const serial=String(1000+(i*4133+731)%9000);
    ctx.fillText('SMD '+serial,x+128,y+57,226);
  }
  material.map=new THREE.CanvasTexture(canvas);
  material.map.colorSpace=THREE.SRGBColorSpace;
  material.map.anisotropy=4;
  material.onBeforeCompile=shader=>{
    shader.vertexShader='#ifdef USE_INSTANCING\nattribute float plateIndex;\n#endif\n'+shader.vertexShader.replace('#include <uv_vertex>',`
      #include <uv_vertex>
      float tile = 0.;
      #ifdef USE_INSTANCING
        tile = mod(plateIndex,128.);
      #endif
      vMapUv = (vec2(mod(tile,8.),15.-floor(tile/8.)) + mix(vec2(.018),vec2(.982),uv)) / vec2(8.,16.);
    `);
  };
}

export function contactShade(){
  const material=new THREE.MeshBasicMaterial({color:0x070708,transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1});
  material.onBeforeCompile=shader=>{
    shader.vertexShader='varying vec2 contactUV;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\n contactUV = uv;');
    shader.fragmentShader='varying vec2 contactUV;\n'+shader.fragmentShader.replace('#include <opaque_fragment>',`
      vec2 d = abs(contactUV*2.-1.);
      diffuseColor.a *= .72 * (1.-smoothstep(.5,1.,d.x)) * (1.-smoothstep(.52,1.,d.y));
      #include <opaque_fragment>
    `);
  };
  return material;
}
