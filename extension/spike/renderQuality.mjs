// Keep fine pad/model edges sharp on high-density phones without allocating an
// unbounded full-resolution framebuffer on large monitors or foldables.
export function viewportPixelRatio(width, height, deviceRatio = 1, maxDimension = 4096) {
  const w = Number.isFinite(width) && width > 0 ? width : 1;
  const h = Number.isFinite(height) && height > 0 ? height : 1;
  const dpr = Number.isFinite(deviceRatio) && deviceRatio > 0 ? deviceRatio : 1;
  const dimension = Number.isFinite(maxDimension) && maxDimension > 0 ? maxDimension : 4096;
  return Math.min(dpr, 3, Math.sqrt(4_000_000 / w / h), dimension / w, dimension / h);
}

export function qualityName(value){return ['low','balanced','sharp','high'].includes(value)?value:'balanced';}
// Touch input says nothing about GPU capacity. Use reported capabilities and
// memory only; unknown devices retain the normal, bounded allocation policy.
export function graphicsProfile({maxTextureSize=4096,maxRenderbufferSize=maxTextureSize,deviceMemory,hardwareConcurrency=0,floatTargets=false,android=false}={}){
 const dimension=Math.min(...[maxTextureSize,maxRenderbufferSize].map(value=>Number.isFinite(value)&&value>0?value:4096));
 const memory=Number.isFinite(deviceMemory)&&deviceMemory>0?deviceMemory:null;
 const constrained=dimension<=4096||memory!==null&&memory<=2;
 const premium=!constrained&&floatTargets&&dimension>=8192&&(memory!==null?memory>=6:dimension>=16384&&hardwareConcurrency>=8);
 return{tier:constrained?'constrained':premium?'premium':'standard',constrained,premium,maxDimension:dimension,defaultQuality:'sharp',highMaxPixels:constrained?1_000_000:premium?3_000_000:2_000_000};
}
// Includes HDR ping-pong buffers, G-buffer/depth, AO/denoise, SMAA buffers,
// canvas and the cached shadow maps. This is a conservative allocation bound,
// not a claim about a particular driver's private memory accounting.
export function qualityViewport(width,height,deviceRatio=1,maxDimension=4096,quality='balanced',constrained=false){
 const mode=qualityName(quality),w=Number.isFinite(width)&&width>0?width:1,h=Number.isFinite(height)&&height>0?height:1;
 const profile=constrained&&typeof constrained==='object'?constrained:null,limited=profile?profile.constrained:constrained;
 const maxPixels=mode==='sharp'?(limited?2_000_000:4_000_000):mode==='high'?(profile?profile.highMaxPixels:limited?1_000_000:2_000_000):mode==='low'?1_000_000:limited?3_000_000:4_000_000;
 const ratio=Math.min(viewportPixelRatio(w,h,deviceRatio,maxDimension),Math.sqrt(maxPixels/w/h));
 const pixels=Math.floor(w*ratio)*Math.floor(h*ratio),bytesPerPixel=mode==='high'?96:mode==='sharp'?64:mode==='low'?12:24;
 return {quality:mode,ratio,width:Math.max(1,Math.floor(w*ratio)),height:Math.max(1,Math.floor(h*ratio)),pixels,maxPixels,estimatedBytes:pixels*bytesPerPixel+(mode==='low'?0:2*1024*1024*4)};
}
export function boardOcclusion(thickness=1.6){
 const t=Number.isFinite(thickness)&&thickness>0?thickness:1.6;
 return {radius:Math.max(.35,Math.min(3,t*.85)),thickness:Math.max(.12,Math.min(1,t*.3)),distanceExponent:2,distanceFallOff:1,scale:1,samples:12,screenSpaceRadius:false};
}
export function padHasMaskOpening(pad,layer){const mask=layer==='B.Cu'?'B.Mask':'F.Mask';return Array.isArray(pad?.layers)&&(pad.layers.includes(mask)||pad.layers.includes('*.Mask'));}
export const physicalColors=Object.freeze({coatedCopper:0x164631,exposedCopper:0xc5aa6c});

// Avoid a kilometre-scale far plane for millimetre-scale boards. Updating this
// on orbit/zoom preserves thin copper depth precision and close inspection.
export function boardClipRange(distance, radius, orthographic = false) {
  const d = Number.isFinite(distance) && distance > 0 ? distance : 1;
  const r = Number.isFinite(radius) && radius > 0 ? radius : 1;
  if (orthographic) {
    // Orthographic depth is linear, so a symmetric negative near plane never
    // slices tilted/zoomed boards while preserving sub-micrometre depth precision.
    const span = Math.max(10, d + r * 4);
    return { near: -span, far: span };
  }
  const far = Math.max(10, d + r * 4);
  // Outside the enclosing sphere, clip empty space ahead of the board for 24-bit
  // depth precision; when close to or inside the sphere, pull near plane tight so
  // angled board edges are never sliced off.
  const margin = d - r;
  const near = margin > r * 0.08
    ? Math.max(.005, d / 20, margin * .9)
    : Math.max(.005, Math.min(d / 120, margin > 0 ? margin * .5 : d / 120), far / 1800);
  // At extreme zoom, the precision floor can exceed the target distance on a
  // large board. Keep the target inside the perspective frustum.
  return { near: Math.min(near, d * .5), far };
}

// Neutral studio lighting is paired about the board plane, so turning a PCB
// over does not leave the back in darkness. Intensities are intentionally
// modest: environment reflections reveal metal without bleaching fine traces.
export const studioLights=Object.freeze([
  {x:.65,y:-.45,z:1,intensity:1.25,color:0xfff5e8},
  {x:.65,y:-.45,z:-1,intensity:1.25,color:0xfff5e8},
  {x:-.8,y:.35,z:.6,intensity:.65,color:0xe5efff},
  {x:-.8,y:.35,z:-.6,intensity:.65,color:0xe5efff}
].map(Object.freeze));
export const studioMaterials=Object.freeze({
  solderMask:Object.freeze({color:0x0d4935,roughness:.46,metalness:.04,clearcoat:.3,clearcoatRoughness:.5}),
  substrateEdge:Object.freeze({color:0xa8986e,roughness:.92,metalness:0}),
  copper:Object.freeze({metalness:.62,roughness:.38}),
  proxy:Object.freeze({color:0x353d49,metalness:.06,roughness:.66})
});

// Direct miniature rendering keeps MSAA/HiDPI detail without HDR/AO buffers.
export function probeViewportPlan(width,height,deviceRatio=1){
 const w=Number.isFinite(width)&&width>0?width:1,h=Number.isFinite(height)&&height>0?height:1,dpr=Number.isFinite(deviceRatio)&&deviceRatio>0?deviceRatio:1;
 const ratio=Math.min(Math.max(1,dpr),2,1024/w,1024/h,Math.sqrt(500000/(w*h)));
 return {ratio,width:Math.max(1,Math.floor(w*ratio)),height:Math.max(1,Math.floor(h*ratio)),maxPixels:500000};
}

export {copperDepthPolicy, copperCapMaterials, configureCopperDepth, createLinearCopperMaterials, registerCopperDepthPrecision} from './copperDepth.mjs';

/** GTAO and its denoiser reconstruct projection depth from the normal target. */
export function configureOcclusionDepth(material) {
  const inheritedCompile = material.onBeforeCompile;
  const baseKey = material.customProgramCacheKey();
  const chunk = '#include <logdepthbuf_fragment>';
  material.onBeforeCompile = function(shader, renderer) {
    inheritedCompile?.call(this, shader, renderer);
    if (!shader.fragmentShader.includes(chunk)) throw Error('Unsupported occlusion depth shader.');
    shader.fragmentShader = shader.fragmentShader.replace(chunk, '');
  };
  material.customProgramCacheKey = () => baseKey + '|perspective-occlusion-depth-v1';
}

// Temporarily render only the outline and selected copper. Keep visibility
// state intact for picking, snapshots and other shared views.
export function renderNetMotion(renderer,scene,camera,context,outline){
  const contextVisible=context.visible,outlineVisible=outline?.visible;
  context.visible=false;if(outline)outline.visible=true;
  try{renderer.render(scene,camera);}
  finally{context.visible=contextVisible;if(outline)outline.visible=outlineVisible;}
}
