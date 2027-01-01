// Shared geometry and camera for the WebGL and Metal mesh samples. Only
// raw buffers and the public manifest cross the host boundary here.
const quad = [0,1,2,1,3,2];
const identity = place(0,0,0,0,1);
function place(x,y,z,angle,s,up=s,v=s) {
  const c=Math.cos(angle), b=Math.sin(angle);
  return [s*c,0,s*b,0, 0,up,0,0, -v*b,0,v*c,0, x,y,z,1];
}

function mesh(attributes, vertices, indices, locations=null) {
  const widths = attributes.map(([type]) => type === "float" ? 1 : Number(type.slice(-1)));
  const count = vertices.length / widths.reduce((a,b)=>a+b,0);
  if (!Number.isSafeInteger(count) || indices.some(k => k < 0 || k >= count)) throw Error("Sample mesh layout");
  return {widths,vertices:Float32Array.from(vertices),indices:Uint32Array.from(indices),locations};
}

// The binary mesh uses a column per attribute. Interleave once, and add a
// visibility value where the host renderer would usually sample a shadow.
function model(read, spec, attributes) {
  const raw=read(spec.file), columns={};
  for (const [key,col] of Object.entries(spec.columns)) {
    const ArrayType = col.type === "i32" ? Int32Array : Float32Array;
    columns[key] = new ArrayType(raw.buffer,raw.byteOffset+col.offset,col.bytes/4);
  }
  const vertices = [];
  for (let i=0; i<spec.count; i++) for (const [type,key] of attributes) {
    if (key === "sunMask") {
      vertices.push(.95);
      continue;
    }
    const start = i*spec.columns[key].size;
    vertices.push(...columns[key].subarray(start,start+Number(type.slice(-1))));
  }
  const indices = columns.index ? Array.from(columns.index) : Array.from({length:spec.count},(_,i)=>i);
  return {vertices,indices};
}

function bridge(shape) {
  const vertices=[], indices=[];
  const {x,y,z,cos:c,sin:s,slope,length,width} = shape, t=1/Math.hypot(1,slope);
  const axes=[[c*t,slope*t,-s*t],[-slope*t*c,t,s*slope*t],[s,0,c]];
  function cube(pos,dims) {
    for (let k=0;k<3;k++) for (const side of [1,-1]) {
      const first=vertices.length/10, a=(k+1)%3, b=(k+2)%3;
      for (const j of [-.5,.5]) for (const i of [-.5,.5]) {
        const p=pos.slice();
        p[k]+=dims[k]*side*.5;
        p[a]+=i*dims[a];
        p[b]+=j*dims[b];
        const world=[x,y,z].map((v,n)=>v+p[0]*axes[0][n]+p[1]*axes[1][n]+p[2]*axes[2][n]);
        vertices.push(...world,.94,...axes[k].map(v=>v*side),1,.91,.84);
      }
      for (const i of quad) indices.push(first+i);
    }
  }
  for (const side of [-1,1]) {
    const at=side*width*.455;
    cube([0,.69,at],[length,.11,.13]);
    for (let i=0;i<7;i++) cube([length*(i/6-.5),.24,at],[.11,.97,.11]);
    cube([0,-.27,at],[length,.41,.21]);
  }
  for (let i=0;i<34;i++) cube([length*((i+.5)/34-.5),0,0],[length/35,.17,width]);
  return {vertices,indices};
}

function rock() {
  const vertices=[], indices=[], slices=11, rows=9;
  for (let j=0;j<=rows;j++) {
    const t=j/rows*Math.PI;
    for (let i=0;i<=slices;i++) {
      const p=i/slices*2*Math.PI, x=Math.sin(t)*Math.sin(p), y=Math.cos(t), z=Math.sin(t)*Math.cos(p);
      vertices.push(x,y,z,1,x,y,z);
      if (i===slices || j===rows) continue;
      const k=(slices+1)*j+i;
      indices.push(k,k+1,k+slices+1,k+slices+1,k+1,k+slices+2);
    }
  }
  return {vertices,indices};
}

// Decode finite R16F heights on browsers without Float16Array.
function height(bits) {
  const exponent=(bits>>10)&31, m=bits&1023;
  return (bits & 32768 ? -1 : 1) * (exponent ? (1024+m)*2**(exponent-25) : m*2**-24);
}

function terrain(kit,read) {
  const spec=kit.textures.shore, {width:w,height:h}=spec;
  const {uShoreSize:[ex,ez],uShoreOrigin:[ox,oz],uShoreBase:base}=kit.defaults;
  const dx=ex/w, dz=ez/h, raw=read(spec.file);
  const samples=Float32Array.from(new Uint16Array(raw.buffer,raw.byteOffset,w*h),height);
  const sample=(i,j)=>base+samples[Math.min(h-1,Math.max(0,j))*w+Math.min(w-1,Math.max(0,i))];
  const vertices=[], indices=[];
  for (let j=0;j<h;j++) for (let i=0;i<w;i++) {
    const x=ox+dx*(i+.5), z=oz+dz*(j+.5), y=sample(i,j);
    const a=(sample(i-1,j)-sample(i+1,j))/(2*dx), b=(sample(i,j-1)-sample(i,j+1))/(2*dz);
    const r=Math.hypot(a,b,1), t=Math.sin(x*.41-z*.71);
    const visibility=.57+.43*Math.min(1,Math.max(0,Math.hypot(x+1,z)-.61));
    vertices.push(x,y,z,visibility,a/r,1/r,b/r,.51+.18*t,.3+.21*t,.11,.5,0,.91,.93,.95);
    if (i+1<w && j+1<h) {
      const k=j*w+i;
      indices.push(k,k+1,k+w,k+1,k+w+1,k+w);
    }
  }
  return {vertices,indices,at:(x,z)=>sample(Math.floor((x-ox)/dx),Math.floor((z-oz)/dz))};
}

export function specimen(kit,read) {
  const {defaults,mesh:materials}=kit, {uShoreSize:[ex,ez]}=defaults;
  const level=defaults.probeWaterY;
  const scene=[], soil=terrain(kit,read);
  const modelData=JSON.parse(new TextDecoder().decode(read("grove/models.json")));
  function add(name,geometry,locations) {
    if (locations?.length === 0) return;
    const {attributes,outputs}=materials[name];
    const size=name==="bank" ? kit.mirror : name==="layer" ? kit.layer : kit.size;
    const buffers=mesh(attributes,geometry.vertices,geometry.indices,locations);
    scene.push({name,size,targets:Object.keys(outputs),offscreen:size!==kit.size,...buffers});
  }
  function surface(name) {
    const vertices=[];
    for (const z of [-ez*.5,ez*.5]) for (const x of [-ex*.5,ex*.5]) {
      vertices.push(x,level,z);
      if (name!=="bank") vertices.push(.5+x/defaults.uWidth,-z/defaults.uWidth);
      if (name==="water") vertices.push(1);
    }
    add(name,{vertices,indices:quad});
  }
  surface("bank");
  surface("layer");
  const sky=[];
  for (const y of [-170,170]) for (const x of [-125,125]) sky.push(x,y+level,-75);
  add("sky",{vertices:sky,indices:quad});
  add("ground",soil);

  let seed=1123;
  const random=()=>(seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296;
  const trees=kit.scene.shapes.filter(t=>"pine" in t);
  const transforms=trees.map(t=>place(t.x,t.y,t.z,random()*6.28319,t.s));
  add("bark",model(read,modelData.oak.wood,materials.bark.attributes),transforms);
  for (const item of kit.scene.shapes) if (item.length) add("bark",bridge(item),[identity]);
  for (const [key,kind] of [["oak","oak"],["pine","cedar"]]) {
    const crown=model(read,modelData[kind].variants[0],materials[key].attributes);
    add(key,crown,transforms.filter((_,i)=>trees[i].pine===(key==="pine")));
  }

  const turf=[], stones=[];
  for (let i=0;i<2100;i++) {
    const x=(random()-.5)*22, z=random()*17-13, y=soil.at(x,z);
    if (Math.abs(x)>ex*.5 || Math.abs(z)>ez*.5 || y<level+.025 || y>level+.48) continue;
    const s=.35+random()*.45;
    if (random()<.07) stones.push(place(x,y-.04,z,random()*6,s,.19*s,.79*s));
    else turf.push(place(x,y-.03,z,random()*3-1.5,s,.53*s,s));
  }
  add("stone",rock(),stones);
  add("grass",{vertices:[-.5,0,0,1,0,1, .5,0,0,1,1,1, -.5,1,0,1,0,0, .5,1,0,1,1,0],indices:quad},turf);
  surface("water");
  return scene;
}

// Clip depth is 0..1 for Metal. For both backends render texture row 0
// represents the lower edge. Flip only at native presentation/readback.
export function meshValues(kit, frame, metal=false) {
  const [fx,fy]=frame.probeFocal, near=.05, far=311, k=far/(near-far);
  const viewToClip=[fx,0,0,0, 0,metal?-fy:fy,0,0, 0,0,metal?k:2*k+1,-1, 0,0,(metal?k:2*k)*near,0];
  return {...kit.defaults,...frame,viewToClip,worldToView:frame.viewMatrix,
    sunIrradiance:frame.probeBeam,skyIrradiance:frame.probeSky};
}
