import * as THREE from "three";
import { placedAs } from "../../engine/render/placed-vertices.js";

const SIZE = 512;

// Either proxy pass needs distinct programs for a skinned body and a
// skinned face carrying blend shapes, even when both use the same side.
export const bodyProgram = source =>
  `${source.isSkinnedMesh}:${source.morphTargetInfluences?.length || 0}:${source.userData.placed ? source.uuid : ""}`;

// A proxy draws the same surface as its source. A skinned source gets a skinned
// proxy on the source's own skeleton, so it follows the current pose.
export function createBodyProxy(source, material) {
  const proxy = source.isSkinnedMesh ? new THREE.SkinnedMesh(source.geometry, material) : new THREE.Mesh(source.geometry, material);
  if (source.isSkinnedMesh) proxy.bind(source.skeleton, source.bindMatrix);
  if (source.morphTargetInfluences) proxy.morphTargetInfluences = source.morphTargetInfluences;
  return proxy;
}
export function syncBodyProxy(proxy, source) {
  proxy.matrixWorld.copy(source.matrixWorld);
  // Attached bind mode follows the mesh; proxies skip updateMatrixWorld.
  if (proxy.isSkinnedMesh) proxy.bindMatrixInverse.copy(source.bindMatrixInverse);
}

// Own-body geometry only. A pixel-aligned actor crop selects its actual nearest
// surface before UV/shading-dependent alpha is allowed to consume stencil bit 2.
export class PlayerBodyDepth {
  constructor(render, records) {
    this.render=render;
    this.records=records;
    this.scene=new THREE.Scene();
    this.scene.matrixWorldAutoUpdate=false;
    // Matrices are copied from the view camera at each capture; the type
    // only selects the shader's projection branch (isOrthographic).
    this.cameras={perspective:new THREE.PerspectiveCamera(),orthographic:new THREE.OrthographicCamera()};
    for (const camera of Object.values(this.cameras)) camera.matrixAutoUpdate=camera.matrixWorldAutoUpdate=false;
    this.camera=this.cameras.perspective;
    this.materials=new Map();
    this.target=new THREE.WebGLRenderTarget(SIZE,SIZE,{
      minFilter:THREE.NearestFilter,magFilter:THREE.NearestFilter,
      generateMipmaps:false,depthBuffer:true,stencilBuffer:false,
    });
    this.uniforms={
      reedRevealBodyDepth:{value:this.target.texture},
      reedRevealBodyPixels:{value:new THREE.Vector4()},
      reedRevealBodyValid:{value:0},
    };
    this.viewport=new THREE.Vector4();
    this.scissor=new THREE.Vector4();
    this.drawingViewport=new THREE.Vector4();
    this.color=new THREE.Color();
    this.point=new THREE.Vector3();
    this.matrix=new THREE.Matrix4();
    this.clip=new THREE.Matrix4();
    this.crop=new THREE.Matrix4();
    for (const record of records) {
      if (!record.source.geometry.boundingBox) record.source.geometry.computeBoundingBox();
      // Bind-pose bounds; a body its bones pose on the GPU gets slack for the limbs.
      record.bodyBounds=record.source.isSkinnedMesh || record.source.userData.placed
        ? record.source.geometry.boundingBox.clone().expandByScalar(0.3)
        : record.source.geometry.boundingBox;
      const proxy=createBodyProxy(record.source,this.material(record.source));
      proxy.matrixAutoUpdate=proxy.matrixWorldAutoUpdate=false;
      proxy.frustumCulled=false;
      this.scene.add(proxy);
      record.depthProxy=proxy;
    }
    this.prepare=warmup=>warmup?this.warm():this.capture();
    render.presentationPasses.add(this.prepare);
  }
  material(source) {
    const side = source.material.side, key = `${side}:${bodyProgram(source)}`;
    if (!this.materials.has(key)) this.materials.set(key,placedAs(new THREE.MeshDepthMaterial({
      side,depthPacking:THREE.RGBADepthPacking,toneMapped:false,
    }),source));
    return this.materials.get(key);
  }
  capture() {
    const {renderer,camera}=this.render;
    this.camera=this.cameras[camera.isPerspectiveCamera?"perspective":"orthographic"];
    this.uniforms.reedRevealBodyValid.value=0;
    renderer.getCurrentViewport(this.drawingViewport);
    const viewport=this.drawingViewport;
    if (viewport.z<=0 || viewport.w<=0) return;
    this.clip.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
    let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
    for (const record of this.records) {
      const {source,proxy,depthProxy,bodyBounds:bounds}=record;
      depthProxy.visible=proxy.visible;
      if (!proxy.visible) continue;
      syncBodyProxy(depthProxy,source);
      depthProxy.material=this.material(source);
      this.matrix.multiplyMatrices(this.clip,source.matrixWorld);
      for (let corner=0;corner<8;corner++) {
        this.point.set(corner&1?bounds.max.x:bounds.min.x,
          corner&2?bounds.max.y:bounds.min.y,corner&4?bounds.max.z:bounds.min.z)
          .applyMatrix4(this.matrix);
        x0=Math.min(x0,this.point.x);x1=Math.max(x1,this.point.x);
        y0=Math.min(y0,this.point.y);y1=Math.max(y1,this.point.y);
      }
    }
    if (x1<-1 || x0>1 || y1<-1 || y0>1 || !Number.isFinite(x0)) return;
    // Integer main-buffer pixels keep depth samples one-to-one at normal zoom.
    const px0=Math.max(viewport.x,Math.floor(viewport.x+(x0*.5+.5)*viewport.z)-1),
      py0=Math.max(viewport.y,Math.floor(viewport.y+(y0*.5+.5)*viewport.w)-1),
      px1=Math.min(viewport.x+viewport.z,Math.ceil(viewport.x+(x1*.5+.5)*viewport.z)+1),
      py1=Math.min(viewport.y+viewport.w,Math.ceil(viewport.y+(y1*.5+.5)*viewport.w)+1),
      width=px1-px0,height=py1-py0;
    if (width<=0 || height<=0) return;
    const capturedWidth=Math.min(SIZE,width),capturedHeight=Math.min(SIZE,height);
    this.uniforms.reedRevealBodyPixels.value.set(px0,py0,capturedWidth/width,capturedHeight/height);
    x0=(px0-viewport.x)/viewport.z*2-1;x1=(px1-viewport.x)/viewport.z*2-1;
    y0=(py0-viewport.y)/viewport.w*2-1;y1=(py1-viewport.y)/viewport.w*2-1;
    this.crop.set(2/(x1-x0),0,0,-(x1+x0)/(x1-x0),
      0,2/(y1-y0),0,-(y1+y0)/(y1-y0),0,0,1,0,0,0,0,1);
    this.camera.projectionMatrix.multiplyMatrices(this.crop,camera.projectionMatrix);
    this.camera.projectionMatrixInverse.copy(this.camera.projectionMatrix).invert();
    this.camera.matrixWorld.copy(camera.matrixWorld);
    this.camera.matrixWorldInverse.copy(camera.matrixWorldInverse);
    this.draw(capturedWidth,capturedHeight);
    this.uniforms.reedRevealBodyValid.value=1;
  }
  // The loading warmup draw (raid-render-warmup.js): every proxy once, in or
  // out of view, so each depth program links there. capture() draws only a
  // body in view: a map that opened with it out of view linked one in play
  // (butter-dream, 2026-12-08). The capture stays invalid until the next one.
  warm() {
    const {camera}=this.render;
    this.uniforms.reedRevealBodyValid.value=0;
    this.camera=this.cameras[camera.isPerspectiveCamera?"perspective":"orthographic"];
    this.camera.projectionMatrix.copy(camera.projectionMatrix);
    this.camera.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
    this.camera.matrixWorld.copy(camera.matrixWorld);
    this.camera.matrixWorldInverse.copy(camera.matrixWorldInverse);
    for (const {source,depthProxy} of this.records) {
      depthProxy.visible=true;
      syncBodyProxy(depthProxy,source);
    }
    this.draw(1,1);
  }
  draw(capturedWidth,capturedHeight) {
    const {renderer}=this.render;
    const target=renderer.getRenderTarget(),face=renderer.getActiveCubeFace(),level=renderer.getActiveMipmapLevel(),
      autoClear=renderer.autoClear,shadows=renderer.shadowMap.enabled,
      alpha=renderer.getClearAlpha(),scissorTest=renderer.getScissorTest();
    renderer.getViewport(this.viewport);renderer.getScissor(this.scissor);renderer.getClearColor(this.color);
    try {
      renderer.shadowMap.enabled=false;
      renderer.autoClear=false;
      // Render-target viewport coordinates are physical pixels. The renderer's
      // setViewport helper would multiply them by the default-buffer DPR.
      this.target.viewport.set(0,0,capturedWidth,capturedHeight);
      this.target.scissor.copy(this.target.viewport);
      this.target.scissorTest=false;
      renderer.setRenderTarget(this.target);
      renderer.setScissorTest(false);
      renderer.setClearColor(0xffffff,1);
      renderer.clear(true,true,false);
      renderer.render(this.scene,this.camera);
    } finally {
      try {
        renderer.setViewport(this.viewport);renderer.setScissor(this.scissor);renderer.setScissorTest(scissorTest);
        renderer.setRenderTarget(target,face,level);
        renderer.setClearColor(this.color,alpha);
      } finally {
        renderer.autoClear=autoClear;
        renderer.shadowMap.enabled=shadows;
        // Restore the renderer-owned boundary through its cache-aware setters.
        // No per-capture getParameter/isEnabled calls or guessed prior state.
        this.render.resetPresentationStencil();
      }
    }
  }
  dispose() {
    this.render.presentationPasses.delete(this.prepare);
    this.scene.clear();
    this.target.dispose();
    for (const material of this.materials.values()) material.dispose();
  }
}

export const PLAYER_BODY_DEPTH_SHADER = `
uniform sampler2D reedRevealBodyDepth;
uniform vec4 reedRevealBodyPixels;
uniform float reedRevealBodyValid;
`;

export const PLAYER_BODY_NEAREST_FRAGMENT = `
// Match the actual nearest-filtered capture texel's main-buffer sample center,
// including noninteger downsampling at the cap. At one-to-one pixels this
// displacement is zero. Derivatives precede any data-dependent discard.
vec2 reedBodyPixels=(gl_FragCoord.xy-reedRevealBodyPixels.xy)*reedRevealBodyPixels.zw;
vec2 reedBodySample=(floor(reedBodyPixels)+.5)/reedRevealBodyPixels.zw+reedRevealBodyPixels.xy;
vec2 reedBodyDisplacement=abs(reedBodySample-gl_FragCoord.xy);
float reedBodyTolerance=4.e-5+abs(dFdx(gl_FragCoord.z))*reedBodyDisplacement.x
 +abs(dFdy(gl_FragCoord.z))*reedBodyDisplacement.y;
if(reedRevealBodyValid<.5)discard;
vec2 reedBodyUV=reedBodyPixels/${SIZE}.;
if(any(lessThan(reedBodyUV,vec2(0.))) || any(greaterThan(reedBodyUV,vec2(1.))))discard;
float reedBodyDepth=unpackRGBAToDepth(texture2D(reedRevealBodyDepth,reedBodyUV));
// At the cap, account for a larger captured texel's sloped-surface footprint.
// A ~3 cm depth margin (of the ~750 m view range) absorbs skinning and packing
// drift while the body's far side, centimetres deeper, stays rejected.
if(abs(gl_FragCoord.z-reedBodyDepth)>reedBodyTolerance)discard;
`;
