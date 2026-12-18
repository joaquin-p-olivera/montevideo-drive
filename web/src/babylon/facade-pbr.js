// Integral-only surface response. Texture inputs are the CC0 scans already
// credited in public/textures/CREDITS.md. Keep roughness in linear space.
export const panelTextures=new WeakMap();

export function finishFacade(mat,kind,texture,image){
  if(kind.startsWith('panel-')){
    const layers=panelTextures.get(image);
    if(!layers)return;
    mat.bumpTexture=texture(layers.normal);
    mat.bumpTexture.gammaSpace=false;
    mat.invertNormalMapY=true;
    mat.metallicTexture=texture(layers.orm);
    mat.metallicTexture.gammaSpace=false;
    mat.useRoughnessFromMetallicTextureAlpha=false;
    mat.useRoughnessFromMetallicTextureGreen=true;
    mat.useMetallnessFromMetallicTextureBlue=true;
    mat.useAmbientOcclusionFromMetallicTextureRed=true;
    mat.metallic=mat.roughness=1;
    return;
  }
  if(kind==='gate-bars'){
    mat.albedoTexture.hasAlpha=true;
    mat.transparencyMode=1;
    mat.alphaCutOff=.5;
    mat.metallic=.52;
    mat.roughness=.48;
  }else if(kind==='garage'){
    mat.roughness=.54;
    mat.metallic=.38;
  }else if(kind==='hedge'||kind==='boundary'){
    mat.roughness=.92;
  }else if(kind==='plinth'||kind==='wall'){
    mat.metallicTexture=texture('./textures/concrete_pavement_rough_1k.jpg');
    mat.metallicTexture.gammaSpace=false;
    mat.useRoughnessFromMetallicTextureAlpha=false;
    mat.useRoughnessFromMetallicTextureGreen=true;
    mat.metallic=0;
    mat.roughness=1;
  }else if(kind==='roof'){
    mat.albedoTexture=texture('./textures/gravel_concrete_diff_1k.jpg');
    mat.albedoColor.set(1.26,1.18,1.12);
  }else if(kind==='brick'){
    mat.albedoColor.set(3.4,4.1,4.4);
    mat.roughness=.87;
    mat.bumpTexture.level=.79;
  }else if(kind==='plaster'){
    // Neutralise the warm clay wall scan while retaining its surface grain.
    mat.albedoColor.set(4.76,7.52,17.5);
    mat.bumpTexture.level=.58;
  }else if(kind==='columns'){
    mat.albedoColor.set(1.48,1.44,1.39);
    mat.roughness=.86;
  }else if(kind==='tower'){
    mat.roughness=.57;
    mat.metallic=.09;
    mat.albedoColor.set(1.08,1.07,1.06);
  }else if(kind==='window'||kind==='residential-pane'){
    // Broad rather than point-like glints on the terrace doors.
    mat.roughness=.265;
    mat.metallic=.26;
    mat.specularIntensity=.65;
    mat.environmentIntensity=.89;
    if(kind==='residential-pane')mat.albedoColor.set(1.04,1.07,1.1);
  }else if(kind==='shop-glass'){
    mat.alpha=.26;
    mat.roughness=.135;
    mat.metallic=.36;
  }else if(kind==='shop-recess'){
    // A diffuse back plane receives muted light from inside; the surveyed
    // glass, ironwork and cards sit in front as separate physical layers.
    mat.roughness=.8;
    mat.metallic=0;
    mat.emissiveTexture=mat.albedoTexture;
    mat.emissiveColor.set(.27,.26,.24);
    mat.directIntensity=.57;
  }
}
