import * as THREE from "three";

// A sky for a scripted shot (CinematicAtmosphere): a big inside-out sphere that
// follows the camera and draws first. A gradient (top, middle, low/horizon), a
// sun (halo, glare, disc) in a world direction, and a haze that turns the whole
// sky to the fog's colour. Colours are as shown (no tone mapping, like the
// rig actors). Made once; off (not visible) outside the shot.
const VERTEX = "varying vec3 vDir;void main(){vDir=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}";
const FRAGMENT = `uniform vec3 skyTop,skyMid,skyLow,sunDir,sunColor,hazeColor;uniform float glare,haze,alpha;varying vec3 vDir;
void main(){vec3 d=normalize(vDir);float h=d.y;
vec3 c=h>=0.?mix(skyMid,skyTop,pow(clamp(h*1.6,0.,1.),.6)):skyLow;
c=mix(c,skyLow,pow(1.-clamp(abs(h),0.,1.),5.));
float s=max(dot(d,normalize(sunDir)),0.);
c+=sunColor*(pow(s,5.)*glare*.28+pow(s,48.)*glare*.55+smoothstep(.99965,.99985,s)*glare*2.2);
c=mix(c,hazeColor,haze);
gl_FragColor=vec4(c,alpha);}`;
// The haze wall: a ring of the fog's colour round the camera, clear at its
// top and thick at the ground, drawn over what lies beyond it (the depth test
// keeps nearer things in front). Flat unlit materials take no fog; this is
// the distance haze they lack.
const WALL_VERTEX = "varying float vY;void main(){vY=position.y;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}";
const WALL_FRAGMENT = "uniform vec3 color;uniform float density,height;varying float vY;void main(){gl_FragColor=vec4(color,density*(1.-smoothstep(0.,height,vY)));}";
export class SkyDome {
  constructor(radius = 200, wall = [110, 45]) {
    const [wallRadius, wallHeight] = wall;
    this.wallUniforms = { color: { value: new THREE.Vector3() }, density: { value: 0 }, height: { value: wallHeight } };
    this.wall = new THREE.Mesh(new THREE.CylinderGeometry(wallRadius, wallRadius, wallHeight, 48, 1, true).translate(0, wallHeight / 2, 0),
      new THREE.ShaderMaterial({ vertexShader: WALL_VERTEX, fragmentShader: WALL_FRAGMENT, uniforms: this.wallUniforms, side: THREE.BackSide,
        transparent: true, depthWrite: false, fog: false }));
    this.wall.name = "Haze wall";
    this.wall.renderOrder = 2;
    this.wall.frustumCulled = false;
    const u = (v) => ({ value: v });
    this.uniforms = { skyTop: u(new THREE.Vector3()), skyMid: u(new THREE.Vector3()), skyLow: u(new THREE.Vector3()),
      sunDir: u(new THREE.Vector3(0, .3, -1)), sunColor: u(new THREE.Vector3(1, .8, .5)), hazeColor: u(new THREE.Vector3()),
      glare: u(0), haze: u(0), alpha: u(1) };
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 32, 16), new THREE.ShaderMaterial({
      vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms: this.uniforms, side: THREE.BackSide,
      depthWrite: false, depthTest: false, fog: false }));
    this.mesh.name = "Sky dome";
    this.mesh.renderOrder = -1000;
    this.mesh.frustumCulled = false;
    this.mesh.visible = true; // until its first frame off: the raid's shader compile sees it
  }
}
