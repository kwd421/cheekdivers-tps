import * as THREE from "three";
import { box, mesh } from "../../engine/world/geometry/primitives.js";
import { MeshEffectBatch } from "../../engine/render/effect-batch.js";
import { createRiverWater } from "./river-water.js";
import { BASE } from "./geometry/factory-paint.js";

const OAK="#825a37", BARK="#543e2a", EARTH="#5c3925";
const foam=new THREE.Color("#fbfbe9");
const WIDTH=1.7;

// Share the field's wave textures with the mill. Keep fixed rows every
// 10 cm so the front can move under a gate even on a perfectly straight run.
const bed = ["#897b62", BARK, OAK, EARTH, OAK, BARK, "#897b62"].map(c => new THREE.Color(c));
function course(bank,dry,parent,points,depth,look,impact,gateZ) {
  const path=new THREE.CatmullRomCurve3(points.map(([x,z])=>new THREE.Vector3(x,0,z)));
  const length=path.getLength(), n=Math.ceil(length*10), chain=path.getSpacedPoints(n);
  // A single wetted surface all the way to the garden. Stop the fill on
  // the actual gate row so there is neither a seam nor a dry triangle.
  const stop=gateZ===undefined ? n : chain.findIndex(p=>p.z>=gateZ);
  if (stop<n) chain[stop].set(chain[n].x,0,gateZ);
  const pos=[], uv=[], faces=[];
  if (gateZ!==undefined) impact+=stop*length/n;
  let land, lengthAt=0;
  for (let i = 0; i <= n; i++) {
    const { x, z } = chain[i], d = chain[Math.min(i + 1, n)].clone().sub(chain[Math.max(i - 1, 0)]).normalize();
    if (gateZ!==undefined && i===0) d.set(Math.sign(d.x),0,0);
    if (gateZ!==undefined && i===stop) d.set(0,0,1);
    if(i) lengthAt+=chain[i].distanceTo(chain[i-1]);
    const a=Math.sin(i*.23+x), b=Math.sin(i*.37-z), end=Math.min(1,i/12,(n-i)/10);
    const fork=gateZ!==undefined && i<12;
    const inlet=x===0 && z< -2.45;
    const mouth=inlet ? -1 : fork ? Math.sign(d.x) : 0;
    const blend=gateZ===undefined ? 1 : THREE.MathUtils.smoothstep(i,9,22);
    const half=.65+(.17+.052*a+.032*b)*blend, centre=.036*b*blend;
    const row=(w,y)=>[x+(centre+w)*d.z,y+depth,z-(centre+w)*d.x];
    if (i % 4 === 0 || i === n) {
      // Lower the bed between sloping banks. The inner lip sits just
      // under the surface and stays visible through the clear shallows.
      const rim=.04+.148*end;
      // Recess the inner shoulder under the wheel return, even when
      // dry. A raised kerb here would cut straight across the inlet.
      const soil=[row(-half-.28,.013),row(-half-.12,inlet ? .01 : rim),row(-half+.08,inlet ? .01 : .082),
        row(-.28+.08*b,.014),row(.31+.08*a,.021),row(half-.08,.078),
        row(half+.12,rim),row(half+.28,.013)];
      if (i) for (let j=0;j<7;j++) {
        const tint=inlet && j<3 ? bed[3] : bed[j];
        dry.face(land[j],soil[j],soil[j+1],tint);
        dry.face(land[j],soil[j+1],land[j+1],tint);
      }
      land = soil;
    }
    const level=gateZ===undefined ? .122 : .024+.098*THREE.MathUtils.smoothstep(n-i,0,5);
    const run=lengthAt-impact;
    // A low standing wave around the entering paddles and below the lip.
    const swell=gateZ===undefined ? .089*(1-THREE.MathUtils.smoothstep(Math.abs(run),.095,.61)) : 0;
    for (const s of [-1,0,1]) {
      pos.push(...row(s*half, level+(s ? -.011 : .009+a*.006)*end+swell*(1-.84*Math.abs(s))));
      // Fold the far edges into the stones. Foam belongs to the
      // downstream faces of obstacles, not a white line on each wall.
      // Keep the plunge foam inside the stream even where the side
      // channel meets it at a right angle. The garden fork has no jet.
      const open=s!==mouth ? 0 : inlet ? .21*THREE.MathUtils.smoothstep(-2.45-z,0,.69)
        : THREE.MathUtils.smoothstep(1.2-Math.abs(x),0,.69);
      // U in 4..5 receives the jet. Signed V locates the impact along the bed.
      uv.push(4.5+s*(.407-.247*open),run/WIDTH);
    }
    if (i) for(let q=3*i; q<3*i+2; q++) faces.push(q-3,q,q-2, q-2,q,q+1);
    if (i < 6 || i > n - 5 || i % 6) continue;
    for (const s of [-1, 1]) {
      // Leave the three open mouths free where the streams meet.
      if (s===mouth) continue;
      const side=centre+s*(half+.103+.041*b*s);
      const c=[BASE, "#a2aa97", "#cfc9b4", "#95856b"][(i/6+(s+1))%4];
      const stone=box(bank,x+d.z*side,.112+.033*a*s,z-d.x*side,.32,.255,.57+.078*b*s,c,0);
      stone.rotation.set(.06*b,Math.atan2(d.x,d.z)+.117*a,.077*a*s);
    }
  }
  const strip = new THREE.BufferGeometry();
  strip.setAttribute("position",new THREE.Float32BufferAttribute(pos,3));
  strip.setAttribute("uv",new THREE.Float32BufferAttribute(uv,2));
  strip.setIndex(faces);
  strip.computeVertexNormals();
  const stream=mesh(strip,look.material,parent);
  stream.userData.water=true;
  look.attach(stream);
  stream.castShadow = false;
  return (amount, spray, clock, tail=0) => {
    const tip=stop*amount+(n-stop)*tail, i=Math.floor(tip);
    stream.visible = i > 0;
    strip.setDrawRange(0, i*12);
    if (tip>0 && i<n && (i!==stop || tail>0)) spray.front(chain[i],chain[i+1],tip-i,clock);
    if (stop<n && i>32) spray.wake(chain[30],chain[31],clock,.67);
    if (stop<n && i>85) spray.wake(chain[84],chain[85],clock,-.62);
  };
}

// A descending blade drags an arc of spray from the lip of the sluice.
function spill(live,water,wheel,impact) {
  const spray=new MeshEffectBatch(live,new THREE.IcosahedronGeometry(1,0),
    new THREE.MeshBasicMaterial({vertexColors:true,transparent:true,depthWrite:false}),96,{fixed:true,order:1});
  spray.mesh.userData.noOutline=true;
  spray.mesh.frustumCulled=true;
  spray.mesh.boundingSphere=new THREE.Sphere(new THREE.Vector3(-1,1,-1),16);
  const pos=new THREE.Vector3(), size=new THREE.Vector3(), q=new THREE.Quaternion();
  const axis=new THREE.Vector3(0,0,1), up=new THREE.Vector3(0,1,0);
  const froth=foam.clone().lerp(water,.48);
  const runoff=impact.clone();
  runoff.x+=1;
  function boil(x,z,n,t,opening,reach,surge=0) {
    for (let i=0;i<n;i++) {
      const u=(t*(1+.27*Math.sin(2.48*i))+i*.618034)%1;
      const side=Math.sin(i*4.1+u*.56), pulse=4*u*(1-u);
      const lift=.158+.101*Math.sin(i*2.9)+surge*(.38+.179*Math.sin(i*4.8));
      pos.set(x+side*(.27+.35*opening),.159+lift*pulse*opening,z+u*reach*(.36+surge*.31));
      q.setFromAxisAngle(axis,(.52+.72*surge)*side*(1-2*u));
      size.set(.023,.027+.043*Math.abs(1-2*u),.023).multiplyScalar(1+.89*surge);
      spray.add(pos,q,size,i%3 ? froth : foam,pulse*opening*.81);
    }
  }
  // A narrow wake on the lee side of a bank stone, following the bend.
  function wake(a,b,t,offset) {
    const yaw=Math.atan2(b.x-a.x,b.z-a.z), dx=Math.sin(yaw), dz=Math.cos(yaw);
    q.setFromAxisAngle(up,yaw);
    for(let i=0;i<3;i++){
      const u=(t*1.12+i*.31+offset+1)%1, side=offset*(1.-.25*u);
      pos.set(a.x+side*dz+dx*u*.86,.142,a.z-side*dx+dz*u*.86);
      size.set(.031+i*.011,.01,.19-.09*u);
      spray.add(pos,q,size,froth,u*(1-u)*1.6);
    }
  }
  // While filling, the current runs ahead of the banks. Roll a low lip of
  // water over the leading edge using the same spray batch as the wheel.
  function front(a,b,f,t) {
    const yaw=Math.atan2(b.x-a.x,b.z-a.z), dx=Math.sin(yaw), dz=Math.cos(yaw);
    q.setFromAxisAngle(up,yaw);
    for (let i=0;i<6;i++) {
      const u=(i-2.5)*.24, eddy=Math.sin(i*4.1+t*12);
      const lead=.08+.17*(1-u*u*1.6)+.043*eddy, x=a.x+f*(b.x-a.x)+dz*u, z=a.z+f*(b.z-a.z)-dx*u;
      pos.set(x+dx*lead*.36,.087,z+dz*lead*.36);
      size.set(.201,.067+.015*eddy,.127+lead*.46);
      spray.add(pos,q,size,water,.82);
      pos.set(x+dx*lead,.133+.018*eddy,z+dz*lead);
      size.set(.163+.033*eddy,.028,.043+.017*eddy);
      spray.add(pos,q,size,i%3 ? froth : foam,.48+.24*eddy);
    }
  }
  function start(time,amount,gate,filled){
    spray.clear();
    if (gate) {
      const surge=Math.sin(Math.PI*gate);
      boil(0,-3.57+.12*gate,14,time*1.24,Math.sqrt(gate),Math.min(1.17,filled*3.91-.74-.12*gate),surge);
    }
    if (amount>0) {
      // Each of the sixteen descending paddles sheds a thin fan at the
      // outer edge. The lower paddles disappear into the wheel pit.
      const r=wheel.scale.x*2.88;
      for (let i=0;i<16;i++) {
        const a=wheel.rotation.z+i*Math.PI/8, c=Math.cos(a), s=Math.sin(a);
        if(c<-.42 || s>.79 || c<0 && s>0) continue;
        const hit=Math.min(1,(.79-s)*7,(c+.42)*5)*amount;
        q.setFromAxisAngle(axis,a);
        for (let j=0;j<3;j++) {
          const u=(time*2.54+i*.259+j*.407)%1;
          // Shed the water past the cheeks of the wheel, not inside the rim.
          const edge=j===1 ? .15 : j===0 ? -.32 : .39;
          const lift=.23+.64*Math.max(0,-s);
          pos.set(wheel.position.x+c*(r+.145*u)+s*.41*u,
            Math.max(.155,wheel.position.y+s*r)+(.22-c*.8+lift)*u-.94*u*u,
            wheel.position.z+edge*(1+.72*u));
          size.set(.022+.026*(1-u),.048+.083*u,.054-.031*u);
          spray.add(pos,q,size,j===1 ? froth : foam,hit*(1-u*u)*.89);
        }
      }
      boil(impact.x,impact.z-.12,10,time*1.93,amount,.98);
      wake(impact,runoff,time,-.31);
    }
  }
  return { start, front, boil, wake, flush: () => spray.flush() };
}

// A closed jet has a top, an underside and two edges even when seen
// from downstream. The same river shader scrolls along the falling arc.
function waterfall(live, wet, path, width, thickness, across, freeFall=false) {
  const geometry=new THREE.BufferGeometry(), shape=[], closed=[], uv=[], indices=[];
  const n=path.length-1, edge=[-.5,-.27,0,.27,.5,.5,-.5], stride=edge.length;
  for(let i=0;i<=n;i++) {
    const t=i/n, k=stride*i, p=path[i];
    const out=path[Math.min(i+1,n)].clone().sub(path[Math.max(i-1,0)]).cross(across).normalize();
    for(let j=0;j<stride;j++) {
      const side=edge[j]*(freeFall && j>=5 ? .88 : 1);
      const w=side*width*(.95+(freeFall ? -.185 : .56)*t+.067*Math.sin(i*.85+side*3));
      const point=p.clone().addScaledVector(across,w);
      if (freeFall && j<5) {
        // The top of the sheet leaves the sill above the underside and
        // lands farther out. Both faces accelerate along their own arcs.
        const h=thickness*(1-1.64*side*side+.046*Math.sin(j*3));
        point.y+=h*(1-t*t);
        point.z+=h*t*(.28+.11*Math.sin(j*4));
      } else if (j<5) point.addScaledVector(out,thickness*(1-.47*t)*(1-.17*side*side+.19*Math.sin(i*.7+j*3)));
      shape.push(...point.toArray());
      closed.push(...p.clone().addScaledVector(across,w*.4).toArray());
      // Both sheets follow flight time. Keep the side of the narrow
      // jet visible between the gauge and the edge of the wheel.
      uv.push(2.5+side*(freeFall ? 1 : j<5 ? .91 : .51),t);
      if(i) {
        const a=k+j, b=k+(j+1)%stride;
        indices.push(a-stride,a,b-stride, b-stride,a,b);
      }
    }
  }
  geometry.setIndex(indices);
  const pos=new THREE.Float32BufferAttribute(shape,3);
  geometry.setAttribute("position",pos.setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute("uv",new THREE.Float32BufferAttribute(uv,2));
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  const sheet=mesh(geometry,wet.material,live);
  sheet.userData.water=true;
  sheet.castShadow=false;
  wet.attach(sheet);
  let last;
  return opening=>{
    if(last===opening) return;
    last=opening;
    sheet.visible=opening>0;
    if(!sheet.visible) return;
    for(let k=0;k<pos.array.length;k++) pos.array[k]=closed[k]+opening*(shape[k]-closed[k]);
    pos.needsUpdate=true;
  };
}

export function millCurrent(live,bank,dry,waves,data,arms,wheel) {
  const wet=createRiverWater({width:WIDTH,flow:1.45,waves});
  wet.material.opacity=.74;
  data.animated.push({object:live,type:"water",step:wet.step,dispose:wet.dispose});
  const lip=Array.from({length:15},(_,i)=>{
    const t=i/14;
    return new THREE.Vector3(0,1.08-1.025*t*t,-4.51+.96*t);
  });
  const drop=waterfall(live,wet,lip,1.65,.56,new THREE.Vector3(1,0,0),true);
  // In .54 s the sheet catches the upper blades, breaks free on the
  // outside of the rim and lands in the tailrace, clear of the axle.
  const rim=Array.from({length:22},(_,i)=>{
    const t=i/21;
    return new THREE.Vector3(-8.99+.605*t,2.85-1.34*t-1.44*t*t,wheel.position.z+.24*t);
  });
  const jet=waterfall(live,wet,rim,.68,.205,new THREE.Vector3(0,0,-1));
  const impact=rim.at(-1);
  const cascade=spill(live,wet.material.color,wheel,impact);
  const head=mesh(new THREE.PlaneGeometry(3.38,1.51),wet.material,live,[0,3.28,-5.54]);
  head.rotation.x=-Math.PI/2;
  const uv=head.geometry.attributes.uv;
  for(let i=0;i<uv.count;i++) uv.setY(i,1-uv.getY(i));
  head.userData.water=true;
  head.castShadow=false;
  wet.attach(head);
  // Close the exposed end of the wheel pit below the blade tips.
  box(bank,-10.96,.087,-6.31,.33,.22,.83,BASE,0);
  box(bank,-10.97,.078,-5.62,.34,.21,.59,"#95856b",0).rotation.y=.08;
  box(bank,-10.9,.106,-5.27,.52,.26,.32,"#a2aa97",0).rotation.y=-.06;
  const outlet=course(bank,dry,live,[[-10.96,-6.14],[-9.1,-6.14],[-5,-6.26],[-3.13,-5.56],
    [-2.17,-3.94],[-1.3,-3.37],[-.65,-3.37]],.002,wet,impact.x+10.96);
  const trunk=course(bank,dry,live,[[0,-4.31],[0,-2.2],[0,-.4]],.004,wet,.9);
  for(const a of arms) {
    const s=a.side;
    a.branch=course(bank,dry,live,[[0,.25],[1.1*s,.25],[3*s,.35],[6.45*s,.69],[8.39*s,1.94],
      [9*s,3.8],[9*s,4.5],[9*s,6.64],[9*s,9.85]],.004,wet,.34,4.5);
  }
  let started;
  return (clock,mask,fill,boost,gate,flow)=>{
    const reaches=fill===1;
    const selected=reaches ? mask&2 ? -1 : mask&4 ? 1 : 0 : 0;
    drop(gate);
    jet(flow);
    const filled=Math.min(1,.21*gate+.79*fill*3);
    cascade.start(clock,flow,gate,filled);
    if(!flow) started=undefined;
    else started??=clock;
    outlet(flow ? Math.min(1,Math.max(boost*3,(clock-started)/1.65)) : 0,cascade,clock);
    trunk(filled,cascade,clock);
    for(const a of arms) {
      if(a.side!==selected) a.start=Infinity;
      else if(a.start===Infinity) a.start=clock;
      const t=a.side===selected ? Math.min(1,Math.max(boost*3,.5*(clock-a.start))) : 0;
      const tail=Math.max(t,reaches ? a.open*.13 : 0);
      a.branch(Math.max(0,(fill*3-1)/2),cascade,clock,tail);
      if (tail) cascade.boil(a.side*9,4.55,8,clock*1.43,a.open,Math.min(1.17,tail*4),Math.sin(Math.PI*a.open));
      a.grow(Math.max(0,(t-.76)/.24)*Math.min(1,.12+1.04*boost));
    }
    cascade.flush();
  };
}
