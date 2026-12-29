// Materials and built-in graphics of the 빵주. Distances are metres.
import * as THREE from "three";
import { READY_MEDIA } from "../../../content/ready-media.js";
import { canvasTexture } from "../../../engine/world/materials.js";
import { mesh } from "../../../engine/world/geometry/primitives.js";
import { ParticleBatch } from "../../../engine/particles.js";
import { random } from "../../../engine/lib/math/scalar.js";

export const INK="#222741", STEEL="#596887", FOG="#afb8d0", MILK="#fff1dc",
  CHINA="#fffbf3", SUN="#ffb543", JAM="#ef7533", TEA="#9c482e", ICE="#afffff", SKY="#53c8ff";
export const TAU=Math.PI*2;
export function group(parent,x=0,y=0,z=0,yaw=0){
  const g=new THREE.Group();
  parent.add(g);g.position.set(x,y,z);g.rotation.y=yaw;
  return g;
}

// The seat pedestals, drawer blocks and all four pairs of boots share
// one flat batch. Only the broad shadow follows the window light.
export function deckShadows(root,sun) {
  const map=canvasTexture(128,128,c=>{
    const soft=c.createRadialGradient(64,64,0,64,64,64);
    soft.addColorStop(0,"white");
    soft.addColorStop(.32,"#ffffffee");
    soft.addColorStop(.69,"#ffffff51");
    soft.addColorStop(1,"#ffffff00");
    c.fillStyle=soft;c.fillRect(0,0,128,128);
  });
  const material=new THREE.MeshBasicMaterial({map,transparent:true,depthWrite:false,toneMapped:false,fog:false});
  const batch=new ParticleBatch(root,material,6+4*3,{flat:true,fixed:true});
  const at=new THREE.Vector3(),size=new THREE.Vector3(),ink=new THREE.Color(INK).multiplyScalar(.26);
  const up=new THREE.Vector3(0,1,0),yaw=a=>new THREE.Quaternion().setFromAxisAngle(up,a);
  const light=yaw(Math.atan2(-sun.x,-sun.z)),fall=new THREE.Vector3(0,0,.14).applyQuaternion(light);
  // Footprints on Plating, matching chair() and desk() in the bridge model.
  for(const side of [-1,1]){
    batch.add(at.set(side*3.53,.009,-7.62),light,size.set(2.54,1,2.77),ink,.76);
    const turn=yaw(-side*1.044);
    for(const end of [-1,1]){
      const narrow=side>0 && end>0;
      at.set(narrow?2.755:end*2.455,.009,.881).applyQuaternion(turn);
      at.x+=side*7.984;at.z-=.229;
      batch.add(at,turn,size.set(narrow?2.36:3.35,1,3.79),ink,.7);
    }
  }
  const fixed=batch.count;
  return {
    tick(seats){
      batch.count=fixed;
      for(const seat of seats){
        if(!seat?.shown || !seat.actor?.root.visible)continue;
        const {position,quaternion,matrixWorld}=seat.actor.root;
        const floor=Math.min(.093,position.y-.004);
        const airborne=position.y>.112;
        at.copy(position).add(fall).y=airborne?.019:floor;
        if(airborne)at.z+=matrixWorld.elements[6]*.94;
        batch.add(at,light,size.set(1.54,1,airborne?2.5:1.67),ink,.47/(1+position.y-floor));
        if(airborne)continue;
        for(const foot of seat.feet){
          if(!foot)continue;
          at.setFromMatrixPosition(foot.matrixWorld);
          const contact=1-THREE.MathUtils.smoothstep(at.y-floor,.11,.3);
          if(!contact)continue;
          at.x+=.036*matrixWorld.elements[8];at.z+=.036*matrixWorld.elements[10];
          at.y=floor;
          batch.add(at,quaternion,size.set(.42,1,.57),ink,.91*contact);
        }
      }
      batch.flush();
    },
    dispose(){batch.dispose();map.dispose();},
  };
}

// Light falling through the canopy, small lamps, and the steam from the
// counter are one of the engine's billboard batches, also on low settings.
export function cabinLight(root) {
  const map=canvasTexture(96,96,c=>{
    const g=c.createRadialGradient(48,48,0,48,48,48);
    g.addColorStop(0,"white");g.addColorStop(.23,"#ffffffab");
    g.addColorStop(.56,"#ffffff35");g.addColorStop(1,"#ffffff00");
    c.fillStyle=g;c.fillRect(0,0,96,96);
  });
  const material=new THREE.MeshBasicMaterial({map,transparent:true,blending:THREE.AdditiveBlending,
    depthWrite:false,toneMapped:false,fog:false});
  const batch=new ParticleBatch(root,material,96,{fixed:true,order:5,near:true});
  const at=new THREE.Vector3(),sz=new THREE.Vector3(),q=new THREE.Quaternion();
  const cream=new THREE.Color("#ffe5b0"),honey=new THREE.Color("#ffaf60"),ice=new THREE.Color("#61eafe");
  const glint=(x,y,z,w,h,color,alpha)=>batch.add(at.set(x,y,z),q,sz.set(w,h,1),color,alpha);
  const lamps = [[-4.694,3.853,9.617],[-6.583,4.246,9.617],[-8.472,3.853,9.617],
    [5.141,3.747,10.366],[7.973,3.747,10.366]];
  const rng=random(928),motes=Array.from({length:42},()=>[rng()*5-2.2,rng()*4,rng()*10-8,rng()*TAU,.022+rng()*.057]);
  return {
    tick(t,active,spin) {
      batch.clear();
      for(const [x,y,z] of lamps)glint(x,y,z,2.41,1.89,honey,.286);
      glint(-6.12,3.69,-.16,3.18,1.1,honey,.14);
      glint(6.021,2.91,.613,3.1,3.9,ice,.103);
      glint(-4.7,4.887,-10.6,7.89,5.9,cream,.107);
      for(const x of [-9.792,9.792]){
        glint(x,2.987,4.239,1.24,1.85,honey,.237);
        glint(x,2.987,-3.699,1.24,1.85,honey,.237);
      }
      for(let i=0;i<10;i++){
        const a=(i*.1+t*.562)%1;
        glint(-4.59+.142*a*Math.sin(a*8.+t*2),2.007+.997*a,9.496,
          .147+a*.276,.251+.2*a,cream,.329*Math.sin(Math.PI*a));
      }
      for(const [x,y,z,phase,r] of motes) {
        const v=phase+t*.863;
        glint(x+z*.492+.19*Math.cos(v),y+.32*Math.sin(v*.7),z+.279*Math.sin(v*.5),
          r,r,cream,.51+.4*Math.sin(v*2.5));
      }
      for(let i=0;i<4;i++){
        const a=i*TAU/4+spin;
        // The hatch lights skim the deck. A tall camera-facing glow cuts
        // across the crew's knees when the light passes between their feet.
        glint(2.44*Math.cos(a),.105,-4.65-2.44*Math.sin(a),.96+active*.46,.092+.028*active,ice,.21+active*.09);
      }
      batch.flush();
    },
    dispose(){batch.dispose();map.dispose();},
  };
}

export function crest(c,x,y,r,ink,ground) {
  c.save();c.translate(x,y);c.scale(r/33,r/33);c.translate(-33,-25);
  c.lineWidth=2.8;c.lineJoin="round";c.lineCap="round";
  for(const item of READY_MEDIA.crest.matchAll(/<path ([^>]*?)d="([^"]+)"/g)) {
    const p=new Path2D(item[2]);c.strokeStyle=item[1].includes("crust")?ground:ink;
    if(item[1].includes("fill=")){c.fillStyle=ink;c.fill(p);}
    c.stroke(p);
  }
  c.restore();
}
// One atlas for all seven bridge instruments and the large chart. Only
// repaint the chart when the pair of destinations actually changes.
export function instruments() {
  const rng=random(4363), gold="#ffc673", teal="#66dfc9", ink="#092433";
  const ring=(c,x,y,r,col,w=2,start=0,end=TAU)=>{
    c.strokeStyle=col;c.lineWidth=w;c.beginPath();c.arc(x,y,r,start,end);c.stroke();
  };
  const dash=(c,x,y,u,v,col,w=2)=>{
    c.beginPath();c.moveTo(x,y);c.lineTo(u,v);c.strokeStyle=col;c.lineWidth=w;c.stroke();
  };
  const points=(c,x,y,r,count,col)=>{
    c.save();c.translate(x,y);c.fillStyle=col;
    for(let i=0;i<count;i++){
      c.fillRect(-1,r,2,i%5?4:12);
      c.rotate(TAU/count);
    }
    c.restore();
  };
  const atlas=canvasTexture(1536,1024,(c,w,h)=>{
    c.fillStyle=ink;c.fillRect(0,0,w,h);
    for(let i=0;i<7;i++){
      c.save();c.translate(i===6?1024:(i%3)*512,i===6?512:Math.floor(i/3)*256);
      c.beginPath();c.roundRect(5,5,502,246,28);c.clip();
      const wind=c.createRadialGradient(207,98,16,243,128,271);
      wind.addColorStop(0,i===5?"#603635":"#134950");wind.addColorStop(1,"#071521");
      c.fillStyle=wind;c.fillRect(0,0,512,256);
      for(let j=20;j<500;j+=24){
        dash(c,j,0,j,256,"#83adb31c",1);
        if(j<256)dash(c,0,j,512,j,"#83adb31c",1);
      }
      c.fillStyle=gold;c.font="700 16px monospace";
      c.fillText(["PORT","SCAN","LAT","N","TILT","HEAT","LINK"][i],24,37);
      if(i===3||i===4) {
        // Cabin attitude and heading, with a fixed reference aircraft.
        c.save();c.translate(256,128);c.rotate(i===3?-.107:.209);
        c.fillStyle="#56c5c928";c.fillRect(-175,-102,350,102);
        for(let j=-3;j<=3;j++){
          const l=j?j%2?34:62:161;
          dash(c,-l,j*25,l,j*25,j?teal:ICE,j?2:4);
        }
        c.restore();
        ring(c,256,128,94,gold,3);
        points(c,256,128,98,60,teal);
        for(const s of [-1,1]){
          dash(c,256+s*76,128,256+s*24,128,gold,8);
          dash(c,256+s*24,128,256,147,gold,6);
          for(let j=-4;j<=4;j++){
            const x=256+s*192;
            dash(c,x,j*19+128,x+s*(j%3?16:32),j*19+128,j===0?gold:teal,5);
          }
        }
      } else if(i===1||i===6) {
        for(let j=1;j<5;j++)ring(c,174,132,j*23,teal);
        points(c,174,132,98,48,teal);
        if(i===6)crest(c,174,132,47,gold,ink);
        else for(let j=0;j<14;j++){
          c.fillStyle=j%3?gold:ICE;c.fillRect(116+rng()*116,78+rng()*114,6,6);
        }
        for(let j=0;j<6;j++){
          c.fillStyle=j<2?gold:teal;c.fillRect(317,j*30+47,49+106*rng(),j<2?11:5);
        }
      } else if(i===2||i===5) {
        for(let j=0;j<3;j++){
          c.beginPath();
          for(let k=0;k<91;k++){
            const y=i===2?44*Math.sin(k/13+j*2):12*Math.sin(k*.49+j)+rng()*19;
            c.lineTo(30+k*5,109+j*21+y);
          }
          c.lineWidth=4;c.strokeStyle=[teal,gold,ICE][j];c.stroke();
        }
        for(let j=0;j<42;j++)dash(c,31+j*11,215,31+j*11,j%5?221:229,gold);
      } else for(let j=0;j<3;j++){
        const x=111+145*j;
        ring(c,x,142,56,"#54787a",13,2.42,TAU+.72);
        ring(c,x,142,56,j===2?gold:teal,13,2.42,4.72+j*.79);
        points(c,x,142,36,32,teal);
        c.fillStyle=CHINA;c.fillText("0"+(j+1),x-10,153);
      }
      c.fillStyle="#cfffff10";for(let y=2;y<254;y+=4)c.fillRect(4,y,505,1);
      c.restore();
    }
    // The free corner under the last instrument holds the port-side slate.
    // Loose chalk lines show a route around the little sun seen ahead.
    c.save();c.translate(1024,768);
    c.fillStyle="#203e43"; c.fillRect(0,0,512,256);
    for(let n=0;n<680;n++) {
      c.fillStyle=n%2?"#fdebb610":"#03182329";
      c.fillRect(rng()*512,rng()*256,rng()*32+1,1);
    }
    c.lineCap="round"; c.lineJoin="round";
    const chalk=(color,w,d)=>{
      c.lineWidth=w;c.strokeStyle=color;c.stroke(new Path2D(d));
    };
    chalk("#ffdb83",7,"M74 146 Q48 124 69 118 C69 47 183 36 199 102 Q230 114 205 138 C189 202 97 197 74 146");
    for(const x of [112,158])ring(c,x,117,3,gold,6);
    chalk(gold,5,"M127 134 l9 10 9 -11 z M117 40 l-6 -16 M54 83 l-19 -8 M192 50 l15 -16 M94 193 l-11 14");
    c.setLineDash([9,13]);
    chalk("#b6efe2",5,"M51 197 C135 259 347 216 299 132 C251 65 191 187 342 147 Q386 140 418 96");
    c.setLineDash([]);
    chalk(MILK,5,"M399 99 l21 -9 1 24 M387 70 q31 -43 67 -34 Q442 73 387 70 M395 58 l-24 0 43 -13 M418 69 l1 20 17 -29");
    chalk(gold,4,"M361 154 q3 17 18 20 q-16 0 -18 22 q-3 -18 -18 -22 q15 -4 18 -20 M258 48 l0 25 M246 61 l23 -2");
    c.restore();
  });
  const material = new THREE.MeshBasicMaterial({map:atlas,toneMapped:false});
  function panel(g,x,y,z,w,h,k=0,tilt=0) {
    const geo=new THREE.PlaneGeometry(w,h),uv=geo.attributes.uv;
    const a=k<6?k%3*512:k===6?0:1024,b=k<6?Math.floor(k/3)*256:k===8?768:512;
    for(let i=0;i<4;i++)uv.setXY(i,(a+4+uv.getX(i)*(k===6?1016:504))/1536,
      1-(b+4+(1-uv.getY(i))*(k===6?504:248))/1024);
    const m=mesh(geo,material,g,[x,y,z]);m.rotation.x=tilt;
    return m;
  }
  function print(pair) {
    const c=atlas.image.getContext("2d"), stars=random(7331);
    c.save();c.translate(0,512);
    c.fillStyle="#051b24";c.fillRect(0,0,1024,512);
    c.beginPath();c.roundRect(10,10,1004,492,30);c.clip();
    const wash=c.createRadialGradient(539,260,47,536,255,592);
    wash.addColorStop(0,"#15515b");wash.addColorStop(1,"#07232e");
    c.fillStyle=wash;c.fillRect(0,0,1024,512);
    for(let i=0;i<670;i++){
      const r=i%29===0?3.3:i%5?.87:1.71;
      c.fillStyle=i%13?"#99dacdb3":gold;
      c.fillRect(stars()*1024,stars()*512,r,r);
    }
    // Etched meridians, a compass rose and a pair of orbital tracks.
    for(let i=0;i<18;i++){
      const x=i*64;
      c.beginPath();c.moveTo(x,0);c.quadraticCurveTo(512+(x-512)*1.31,256,x,512);
      c.strokeStyle="#73cad031";c.lineWidth=1.4;c.stroke();
      if(i<9)dash(c,0,x,1024,x,"#8cd2b323",1.4);
    }
    for(let i=0;i<8;i++){
      c.beginPath();c.ellipse(510,251,161+47*i,39+26*i,i*.175-.82,0,TAU);
      c.strokeStyle=i===2||i===6?"#ffe49a8c":"#61d2bd83";
      c.lineWidth=i===6?2.2:1.3;c.stroke();
    }
    points(c,852,116,52,32,gold);
    ring(c,852,116,49,"#ffd17ea6");ring(c,852,116,38,teal);
    for(let i=0;i<4;i++){
      c.save();c.translate(852,116);c.rotate(i*TAU*.25);
      c.beginPath();c.moveTo(-7,0);c.lineTo(0,-41);c.lineTo(7,0);
      c.fillStyle=i?teal:gold;c.fill();c.restore();
    }
    c.lineCap="round";
    c.beginPath();c.moveTo(268,177);c.bezierCurveTo(467,33,637,420,742,299);
    c.lineWidth=5;c.strokeStyle="#ffe296";c.stroke();
    for(let i=0;i<2;i++){
      const x=i?742:268,y=i?299:177,col=i?teal:gold;
      c.fillStyle=ink;c.beginPath();c.arc(x,y,57,0,TAU);c.fill();
      points(c,x,y,66,36,col);
      ring(c,x,y,57,col,5);
      ring(c,x,y,42,col,1.3);
      c.font="900 56px 'ONE Mobile POP', Pretendard,sans-serif";c.fillStyle=col;c.textAlign="center";
      c.fillText(i?"B":"A",x,y+21);
      c.font="700 34px 'ONE Mobile POP', Pretendard,sans-serif";
      c.strokeStyle=ink;c.lineWidth=12;c.lineJoin="round";c.fillStyle=CHINA;
      const title=pair[i]?.name??"";
      c.strokeText(title,x,y+118,397);c.fillText(title,x,y+118,397);
    }
    c.restore();atlas.needsUpdate=true;
  }
  return {panel,print};
}
