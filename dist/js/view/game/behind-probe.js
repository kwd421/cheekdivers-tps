import * as THREE from "three";

// Whether the own player may stand behind something the behind-wall mark
// (player-occlusion-reveal.js) shows her through: asked of the GPU each frame
// with the mark's own test. A box round her body is drawn with nothing written;
// the driver counts whether any of it lies behind a surface whose stencil bit 1
// is set (a wall, a roof, a tree's leaves: occlusion-stencil.js). So the mark's
// draws (each body part twice) are made only while the box is behind one. The
// answer comes a frame or two late and covers more than the body.
export class BehindProbe {
  // render: the renderer facade (its `camera` is the main view); box: round the body, in its root's space.
  constructor(render, box) {
    this.render = render;
    this.gl = render.renderer.getContext();
    this.query = this.gl.createQuery();
    this.behind = true; // until the first answer
    this.asked = this.asking = false;
    const size = box.getSize(new THREE.Vector3()), centre = box.getCenter(new THREE.Vector3());
    const material = new THREE.MeshBasicMaterial({ side: THREE.BackSide, transparent: true, colorWrite: false, depthWrite: false });
    Object.assign(material, { depthFunc: THREE.GreaterDepth, stencilWrite: true, stencilWriteMask: 0, stencilFuncMask: 1, stencilRef: 1,
      stencilFunc: THREE.EqualStencilFunc });
    this.mesh = new THREE.Mesh(new THREE.BoxGeometry(size.x, size.y, size.z).translate(centre.x, centre.y, centre.z), material);
    this.mesh.name = "Own body behind probe";
    this.mesh.userData.playerOcclusionReveal = true;
    this.mesh.matrixAutoUpdate = this.mesh.matrixWorldAutoUpdate = false;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 98; // before the mark's own parts (99), after the world
    this.mesh.onBeforeRender = (renderer, scene, camera) => {
      if (this.asked || camera !== this.render.camera) return;
      this.gl.beginQuery(this.gl.ANY_SAMPLES_PASSED_CONSERVATIVE, this.query);
      this.asking = true;
    };
    this.mesh.onAfterRender = () => {
      if (!this.asking) return;
      this.gl.endQuery(this.gl.ANY_SAMPLES_PASSED_CONSERVATIVE);
      this.asking = false;
      this.asked = true;
    };
  }
  // Once a frame: follows the body (`root`) and takes the answer, if there is one.
  update(root) {
    this.mesh.matrixWorld.copy(root.matrixWorld);
    if (!this.asked || !this.gl.getQueryParameter(this.query, this.gl.QUERY_RESULT_AVAILABLE)) return this.behind;
    this.asked = false;
    return this.behind = Boolean(this.gl.getQueryParameter(this.query, this.gl.QUERY_RESULT));
  }
  dispose() {
    this.gl.deleteQuery(this.query);
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
