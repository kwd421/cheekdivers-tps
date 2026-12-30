import * as THREE from "three";
import { box, cylinder, mesh } from "../../engine/world/geometry/primitives.js";
import { material } from "../../engine/world/materials.js";
import { tote, carton } from "./geometry/market-packing.js";
import { smooth } from "../../engine/lib/math/scalar.js";
import { assembly } from "./geometry/props.js";
import { marketEntry } from "./geometry/market-entry.js";
import { marketFront, displayRail } from "./geometry/shop-fronts.js";
import { chilledStock } from "./geometry/chilled-stock.js";
import { IVORY, STEEL, INSET, GLASS, EDGE, LAMP, PAD } from "./geometry/factory-paint.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import wrappers from "../../../assets/ui-art/eldmart-wrappers.webp";
import cooler from "../../../assets/ui-art/eldmart-cooler.webp";
import shopSign from "../../../assets/ui-art/eldmart-sign.webp";
import { AISLES, STORE_ROOF } from "../../content/campaign/field-jobs.js";
import { units } from "../../rules/campaign/job-cargo.js";
import { chassisPoint } from "../../rules/game/vehicle-drive.js";
import { returnGate, drawGate } from "../combat/warp-gate.js";
import { cargoDisplay } from "./site-cargo.js";

const GREEN="#187861", WHITE="#fffdec", MILK="#fff5da", MELON="#76dbaf", RED="#eb5542", YELLOW="#ffb632";
const HALF=Math.PI/2, PACKS=["#f3a328","#c72734","#88c742","#238cdb"];
const TILLS=[-1.056,1.056], NAME_BASE=[.53,.39,.628,.58];
const plain=(g,x,y,z,w,h,d,c)=>box(g,x,y,z,w,h,d,c,0);

function printed(geo,row) {
  const uv=geo.attributes.uv;
  for (let i=0;i<uv.count;i++) uv.setXY(i,
    ((row&1)+.014+.972*uv.getX(i))*.5,((1-(row>>1))+.014+.972*uv.getY(i))*.5);
  return geo;
}

function productName(w,h,row) {
  const sign=new THREE.PlaneGeometry(w,h), uv=sign.attributes.uv;
  for(let i=0;i<4;i++) uv.setY(i,NAME_BASE[row]+uv.getY(i)*(1-NAME_BASE[row]));
  return printed(sign,row);
}

function storeFront(g,fixed,ads,packs) {
  const block=(...args)=>plain(fixed,...args);
  block(0,3.1,-13,25,6.5,1,"#4c5666");
  block(0,3.65,-12.46,24,.93,.11,MILK);
  // Clear panes on the forecourt. The glazed centre panel is a real
  // barrier, with an open walk-through on each side.
  const panes=[];
  for (const s of [-1,1]) {
    block(s*12.25,3.21,-4.235,.5,6.64,16.53,GREEN);
    for (let j=0;j<5;j++) {
      const z=-10.84+3.27*j;
      block(s*11.992,2.9,z,.05,5.68,3.13,MILK);
      block(s*12.51,2.43,z,.062,3.91,3.13,GLASS);
      block(s*12.525,3.82,z,.13,.18,3.17,MELON);
    }
    for (const x of [4,9.29]) {
      block(s*x,2.1,3.75,.18,4.29,.66,GREEN);
      block(s*x,2.31,4.1,.135,3.38,.074,YELLOW);
    }
    for(const z of [-10.11,-1.33]) {
      block(s*11.927,1.723,z,.112,3.37,2.42,"#4c4a5a");
      for (const dz of [-.56,.56]) {
        block(s*11.851,1.6,z+dz,.094,3.12,1.067,"#9b9da5");
        block(s*11.803,2.013,z+dz,.076,.662,.862,INSET);
        block(s*11.752,2.013,z+dz,.033,.537,.732,"#585475");
        block(s*11.789,1.171,z+dz,.105,.211,1.036,EDGE);
      }
      block(s*11.775,3.576,z,.197,.384,1,GREEN);
      block(s*11.741,3.576,z,.211,.169,.593,MILK);
    }
    for (let j=0;j<2;j++) {
      const x=s*(10.025+1.31*j);
      panes.push(new THREE.PlaneGeometry(1.31,3.61).translate(x,2.31,3.777));
      if (!j) block(s*10.68,2.156,3.79,.093,4.16,.272,GREEN);
      ads.push(printed(new THREE.PlaneGeometry(1.193,1.193),s<0?j:j+2).translate(x,2.27,3.798));
    }
    block(s*10.91,.237,3.75,3.24,.541,.5,GREEN);
    block(s*10.91,1.53,3.77,3.24,.119,.107,YELLOW);
    block(s*6.64,4.235,3.75,5.45,.23,.91,GREEN);
    block(s*6.64,4.12,3.72,4.71,.04,.55,LAMP);
    block(s*6.64,.078,3.74,4.84,.045,1.18,GREEN);
    // Fine ridges in the entry mats and the jamb weatherstrip make the
    // two open paths visible from the back, where the till obscures the truck.
    for(let k=-4;k<=4;k++) block(s*6.64,.107,3.74+k*.11,4.84,.013,.03,"#315450");
    block(s*10.91,4.036,3.75,3.3,.22,.49,GREEN);
    // Painted bay. No invisible barrier behind the tailgate.
    block(s*1.86,.06,11.1,.1,.036,6.2,WHITE);
    block(s*1.36,.06,8.05,.9,.036,.1,WHITE);
  }
  block(0,.258,3.75,8,.573,.5,GREEN);
  block(0,.567,3.75,8,.085,.573,"#dddbc8");
  for(let i=-2;i<=2;i++) {
    panes.push(new THREE.PlaneGeometry(1.58,3.62).translate(i*1.58,2.371,3.773));
    if (i!==-2) block(i*1.58-.79,2.331,3.75,.068,3.667,.246,GREEN);
  }
  for(const [y,h,c] of [[3.19,.11,GREEN],[.94,.148,"#70d5ad"],[1.066,.066,YELLOW]])
    block(0,y,3.773,7.98,h,.06,c);
  marketEntry(fixed,panes,GREEN,MILK,MELON,YELLOW);
  chillers(g,fixed,panes);
  const glass=mesh(mergeGeometries(panes),new THREE.MeshStandardMaterial({
    roughness:.16,metalness:.05,color:0x8cdeed,transparent:true,opacity:.24,
    depthWrite:false,side:THREE.DoubleSide,forceSinglePass:true}),g);
  glass.castShadow=false;
  // Full-width light coves and a green fascia projecting over the doors.
  for (const [,x,z,w,d,h,bottom] of STORE_ROOF) block(x,bottom+h*.5,z,w,h,d+.184,MILK);
  marketFront(fixed,GREEN,MILK,MELON,YELLOW);
  displayRail(fixed);
  box(fixed,0,5.69,4.442,10.93,3.102,1.114,MILK,.144);
  box(fixed,0,5.69,4.958,10.768,2.934,.193,"#008868",.091);
  const logo=new THREE.TextureLoader().load(shopSign);
  logo.colorSpace=THREE.SRGBColorSpace;
  logo.anisotropy=4;
  logo.repeat.set(.988,.668);logo.offset.set(.006,.151);
  const fascia=new THREE.PlaneGeometry(10.64,2.823).translate(0,5.69,5.062);
  const signs=TILLS.map(x=>new THREE.PlaneGeometry(.426,.113).rotateY(Math.PI).translate(x,1.645,1.097));
  mesh(mergeGeometries([fascia,...signs]),new THREE.MeshStandardMaterial({
    map:logo,emissiveMap:logo,emissive:0x555555,roughness:.69}),g).castShadow=false;
  for(let k=0;k<6;k++){
    const z=-10.88+k*2.602;
    for(let i=-2;i<=2;i++) {
      if(i===0 && k>=2) continue;
      block(i*4.742,6.244,z,4.695,.109,2.555,"#b1b9ba");
      if(i%2===0) {
        block(i*4.742,6.183,z,2.859,.098,1.76,STEEL);
        block(i*4.742,6.166,z,2.74,.082,1.642,PAD);
      }
    }
  }
  block(0,.017,-4.51,24.1,.077,16.26,"#d4cfba");
  for(let i=-7;i<=7;i++) block(i*1.58,.057,-4.5,.022,.003,16,EDGE);
  for(let i=-7;i<=2;i++) block(0,.057,i*1.58,24,.004,.022,EDGE);
  checkout(fixed,ads,packs);
}

// Operator side. The product image and the three other presets come from
// the same wrappers as the goods. The short customer display faces the aisle.
function register(p,x,ads) {
  const side=Math.sign(x), block=(...args)=>plain(p,...args);
  box(p,x,1.282,1.47,.722,.112,.648,STEEL,.016);
  block(x,1.282,1.798,.639,.065,.014,INSET);
  block(x,1.282,1.811,.294,.019,.024,EDGE);
  block(x,1.433,1.205,.127,.211,.094,INSET);
  box(p,x,1.55,1.25,.684,.411,.105,INSET,.04).rotation.x=-.183;
  block(x,1.561,1.309,.613,.336,.022,"#183e48").rotation.x=-.183;
  block(x,1.645,1.142,.488,.159,.082,INSET);
  const picked=side>0?1:0;
  const display=(face,u,v)=>ads.push(face.translate(u,v,.073).rotateX(-.183).translate(x,1.55,1.25));
  display(printed(new THREE.PlaneGeometry(.292,.292),picked),-.139,0);
  for(let i=0;i<3;i++) display(productName(.227,.089,(picked+i+1)%4),.157,.101-i*.101);
  // Raised register keys follow the slope of the base, including a long total key.
  box(p,x,1.354,1.676,.637,.064,.229,INSET,.016).rotation.x=.133;
  for(let i=0;i<9;i++) for(let j=0;j<3;j++) {
    if(i===8&&j===1) continue;
    const total=i===8&&j===2, z=total?.031:(j-1)*.062;
    const key=total?YELLOW:i===8?RED:i>4?WHITE:j===0?MELON:EDGE;
    block(x+(i-4)*.065+(i<5?-.012:.012),1.392-.133*z,1.676+z,.057,.021,total?.116:.054,key).rotation.x=.133;
  }
  const printer=x-side*.524, scanner=x+side*.499;
  box(p,printer,1.351,1.586,.265,.251,.338,STEEL,.028);
  block(printer,1.461,1.665,.225,.046,.061,INSET);
  block(printer,1.52,1.67,.18,.099,.007,WHITE).rotation.x=.243;
  block(printer,1.577,1.714,.18,.067,.007,WHITE).rotation.x=1.284;
  block(printer,1.386,1.758,.057,.02,.013,MELON);
  block(scanner,1.248,1.055,.269,.047,.402,STEEL);
  block(scanner,1.27,1.055,.213,.016,.328,INSET);
  block(scanner,1.279,1.055,.153,.01,.216,"#8e2332");
  block(scanner,1.285,1.055,.146,.004,.012,RED);
}

function checkout(p,ads,packs) {
  const block=(...args)=>plain(p,...args);
  for (const [y,h,r,tone] of [[.154,.22,.544,INSET],[.674,.931,.576,"#56bca4"],[1.08,.109,.619,GREEN],[1.174,.104,.679,MELON]]) {
    // Roll the end and the long face from one continuous strip. The
    // guards and payment terminals share its semicircular centre.
    const shape=new THREE.Shape();
    shape.absarc(1.845,0,r,-Math.PI/2,Math.PI/2);
    shape.absarc(-1.845,0,r,Math.PI/2,3*Math.PI/2);
    const shell=new THREE.ExtrudeGeometry(shape,{depth:h,bevelEnabled:false,curveSegments:5});
    mesh(shell.rotateX(-Math.PI/2),material(tone),p,[0,y-h*.5,1.34]);
  }
  block(0,.649,.766,3.49,.81,.101,INSET);
  for(const y of [.319,.692]){
    block(0,y,.662,3.64,.045,.326,MILK);
    block(0,y,.499,3.61,.037,.017,YELLOW);
    for(let i=0;i<11;i++) {
      const row=y<.5?(i<5?3:1):(i<7?0:3), scale=row===1?.88:.746;
      ads.push(packs[row].clone().scale(scale,scale,scale).rotateY(Math.PI+.073*Math.sin(i))
        .translate((i-5)*.307,y+.0225,.601+.015*Math.cos(i)));
    }
  }
  for(const x of TILLS) {
    register(p,x,ads);
    plain(p,x,.69,1.929,1.416,.684,.083,GREEN);
    plain(p,x,.795,1.987,1.175,.063,.061,STEEL);
    plain(p,x,.796,2.016,.839,.044,.072,EDGE);
    const s=Math.sign(x);
    for(const [offset,z,yaw] of [[1.838,1.057,-2.39],[1.98,1.294,-.73],[1.868,1.531,.07]])
      ads.push(packs[1].clone().rotateY(s*yaw).translate(s*offset,1.226,z));
  }
  box(p,0,1.31,1.379,.622,.164,.522,"#ad8354",.019);
  for(let i=0;i<6;i++) block(0,1.396+.031*i,1.368,.503,.025,.392,i%2?IVORY:"#d2a675");
}

// Share the shop windows' glass pass. The chilled display stays behind
// the doors, separate from the collectable stock in the aisles.
function chillers(g,p,panes) {
  const map=new THREE.TextureLoader().load(cooler);
  map.colorSpace=THREE.SRGBColorSpace;
  map.anisotropy=4;
  const shelves=[.336,.858,1.527,2.188];
  plain(p,0,1.5,-12.28,21,3,.429,INSET);
  mesh(chilledStock(shelves),new THREE.MeshStandardMaterial({
    map,vertexColors:true,emissiveMap:map,emissive:0x797979,roughness:.39}),g).castShadow=false;
  plain(p,0,2.97,-11.49,21.11,.126,.2,LAMP);
  plain(p,0,3.146,-11.601,21.19,.245,.861,GREEN);
  plain(p,0,3.283,-11.651,21.22,.054,.967,MELON);
  plain(p,0,3.076,-11.164,21.04,.048,.046,YELLOW);
  for (const y of shelves) {
    plain(p,0,y,-11.755,20.98,.04,.621,STEEL);
    plain(p,0,y+.012,-11.452,21,.067,.029,EDGE);
  }
  for(let j=-6;j<=6;j++) {
    const x=1.75*j;
    plain(p,x,1.56,-11.387,.09,2.71,.193,STEEL);
    if(!(j%3)) plain(p,x,1.56,-11.771,.061,2.69,.604,INSET);
    if(!(j%2)) plain(p,x,1.615,-11.483,.03,2.542,.033,LAMP);
    if(j===6) continue;
    const hand=x+(j%2?.115:1.635);
    panes.push(new THREE.PlaneGeometry(1.68,2.58).translate(x+.875,1.61,-11.347));
    plain(p,hand,1.36,-11.194,.053,.729,.064,EDGE);
    for(const y of [1.036,1.684]) plain(p,hand,y,-11.276,.07,.077,.178,STEEL);
    plain(p,x+.875,.196,-11.435,1.716,.235,.41,STEEL);
    for(const y of [.158,.215]) plain(p,x+.875,y,-11.222,1.524,.024,.024,INSET);
  }
}

function shelf(p,x,row,ads) {
  const tint=PACKS[row];
  plain(p,x,.191,-5,1.22,.32,9.36,"#35414a");
  plain(p,x,.998,-5,.064,1.685,9.31,"#71858a");
  for(let i=-3;i<=3;i++) {
    const z=-5+i*1.5;
    plain(p,x,1,z,1.104,1.65,.033,"#8fa29e");
    for(const s of [-1,1]) plain(p,x+s*.559,1,z,.034,1.644,.046,STEEL);
  }
  for(const y of [.37,.86,1.34,1.84]){
    mesh(new THREE.BoxGeometry(1.216,.06,9.24,4),material("#bdcbc7"),p,[x,y,-5]);
    for(const s of [-1,1]) {
      plain(p,x+s*.614,y,-5,.017,.082,9.251,y===1.84?tint:STEEL);
      plain(p,x+s*.625,y+.035,-5,.026,.019,9.245,EDGE);
      for(let j=0;j<6;j++)
        plain(p,x+s*.624,y-.007,-8.75+j*1.5,.014,.049,.329,j%2?WHITE:YELLOW);
    }
  }
  for (const s of [-1,1]) {
    plain(p,x,.979,-5+s*4.617,1.225,1.73,.17,GREEN);
    plain(p,x,.936,-5+s*4.718,1.138,1.261,.052,MILK);
    ads.push(printed(new THREE.PlaneGeometry(1.039,1.039),row)
      .rotateY(s<0?Math.PI:0).translate(x,1.004,-5+s*4.749));
    plain(p,x,.409,-5+s*4.75,1.02,.065,.051,tint);
    plain(p,x,1.688,-5+s*4.721,.818,.076,.083,YELLOW);
  }
  for (const dx of [-.632,.632]) plain(p,x+dx,5.19,-1.14,.027,2.23,.027,STEEL);
  box(p,x,3.642,-1.14,1.712,1.094,.136,MILK,.043);
  for (const s of [-1,1])
    ads.push(productName(1.586,.979,row).rotateY(s<0?Math.PI:0).translate(x,3.644,-1.14+s*.073));
}

// Shade from the lip to the spine on the baked fixture. The ceiling uses
// the factory lamp finish with a pearl diffuser instead of a signal tint.
function interior({geometry}) {
  const {position:q,color,uv,normal}=geometry.attributes;
  for(let i=0;i<q.count;i++) {
    const x=q.getX(i), y=q.getY(i), z=q.getZ(i);
    if(y>6.11&&uv.getX(i)===3) color.setXYZ(i,.89,.915,.88);
    if (z < -11.45 && y < 2.8 && normal.getY(i) > .9) {
      const falloff=.21+.77*smooth(-12.06,-11.45,z);
      color.setXYZ(i,color.getX(i)*falloff,color.getY(i)*falloff,color.getZ(i)*falloff);
    }
    if(y<.15||y>1.88||z< -9.66||z>-.34) continue;
    let dx=10;
    for(const lane of AISLES) dx=Math.min(dx,Math.abs(x-lane));
    if(dx>.609) continue;
    const ambient=normal.getY(i)<-.7?.26:.29+.71*(dx/.61)**2;
    color.setXYZ(i,color.getX(i)*ambient,color.getY(i)*ambient,color.getZ(i)*(.04+ambient));
  }
}

// Neutral inks sampled from the existing wrapper sheet. Keep the lid,
// shoulder and seams in the same batch as the printed face.
const PAPER=[.881,.032], ALLOY=[.716,.662], INK=[.854,.092];
function solid(geo,[u,v]){
  const uv=geo.attributes.uv;
  for(let i=0;i<uv.count;i++) uv.setXY(i,u,v);
  return geo;
}

function pouch() {
  const bag=new THREE.BoxGeometry(.376,.353,.219,1,3,1);
  const {position:q,uv,normal}=bag.attributes;
  for (let i=0;i<q.count;i++) {
    const y=q.getY(i);
    q.setZ(i,q.getZ(i)*(y>.16?.07:y<-.16?.69:1)-y*.21);
    if (normal.getZ(i)<.9) uv.setXY(i,.97,.96);
  }
  bag.computeVertexNormals();
  return mergeGeometries([
    printed(bag,0).translate(0,.1765,0),
    solid(new THREE.BoxGeometry(.387,.032,.027),[.013,.947]).translate(0,.365,-.037),
    solid(new THREE.PlaneGeometry(.376,.009),PAPER).translate(0,.359,-.022),
  ]);
}

function tray() {
  const base=new THREE.BoxGeometry(.393,.121,.373), q=base.attributes.position;
  for(let i=0;i<q.count;i++) if(q.getY(i)<0) q.setXYZ(i,q.getX(i)*.82,q.getY(i),q.getZ(i)*.84);
  base.computeVertexNormals();
  const rim=new THREE.BoxGeometry(.402,.016,.384), lid=new THREE.BoxGeometry(.401,.036,.384);
  for(const part of [base,rim,lid]) {
    const hidden=part===lid?-1:1;
    part.setIndex([...part.index.array].filter(k=>part.attributes.normal.getY(k)!==hidden));
  }
  return mergeGeometries([
    solid(base,[.325,.226]).translate(0,.0605,0),
    solid(rim,INK).translate(0,.113,0),
    solid(lid,ALLOY).translate(0,.139,0),
    printed(new THREE.PlaneGeometry(.38,.365),2).rotateX(-HALF).translate(0,.158,0),
    productName(.212,.083,2).translate(0,.115,.193),
  ]);
}

function tub(row) {
  const can=row===1, h=can?.325:.258, r=can?.111:.17, b=can?r:.124, top=can?.098:.179;
  const wall=start=>{
    const geo=new THREE.CylinderGeometry(r,b,h,5,start<0?2:1,true,start,Math.PI).translate(0,h/2,0);
    // Only the printed half needs a rounded lower seam. The endpoints
    // lie on the same straight edge as the back panel.
    if(start>0) return geo;
    const {position:q,uv}=geo.attributes;
    for(let i=0;i<q.count;i++) {
      const v=uv.getY(i);
      if(v===1) continue;
      const t=v?.067:0, inset=Math.abs(q.getZ(i))<.0001?1:.926;
      const scale=(v?b+(r-b)*t:inset*b)/(b+(r-b)*v);
      q.setXYZ(i,q.getX(i)*scale,t*h,q.getZ(i)*scale);
      uv.setY(i,t);
    }
    geo.computeVertexNormals();
    return geo;
  };
  const lid=new THREE.CircleGeometry(top,10).rotateX(-HALF).translate(0,h+.035,0);
  const parts=[
    printed(wall(-HALF),row),
    printed(wall(HALF),row),
    solid(new THREE.CylinderGeometry(top,r,.035,10,1,true,-HALF),can?ALLOY:PAPER).translate(0,h+.0175,0),
    can?solid(lid,ALLOY):printed(lid,row),
  ];
  if(can) parts.push(solid(new THREE.RingGeometry(.016,.032,6).scale(.72,1.5,1),INK)
    .rotateX(-HALF).translate(0,h+.037,0));
  return mergeGeometries(parts);
}

// Occlusion belongs to the package's lower fold, not a decal left behind
// on an emptied shelf. A soft highlight follows the curved side of each tin.
function wrapLight(geo,pack=false) {
  const {normal:n,position:q}=geo.attributes;
  const colors=new THREE.BufferAttribute(new Float32Array(q.count*3),3);
  for(let i=0;i<q.count;i++) {
    const face=n.getY(i)>.65?1.05:.61+.49*Math.max(0,n.getZ(i))-.135*n.getX(i);
    const k=pack?face*(.19+.81*smooth(0,.019,q.getY(i))):1;
    colors.setXYZ(i,k,k,k);
  }
  return geo.setAttribute("color",colors);
}

// One flag empties a double-sided bay. Change the facing, stack height and
// depth of stock within it without splitting any of the four instanced draws.
function product(pack,row,instanceMaterial) {
  const section=[], angle=[.104,.566,.064,.372][row], front=[.398,.451,.337,.36][row];
  for(const s of [-1,1]) for(const [level,y] of [.4,.89,1.37].entries()) {
    const count=row===1?4:3;
    for(let j=0;j<count;j++) {
      const n=j*11+level*17.3+s*11+row*13, a=Math.sin(n), b=Math.cos(n*1.4);
      const column=j-(count-1)/2;
      const z=column*(row===1?.334:.453)+.012*b;
      const turn=s*HALF+a*angle;
      const depth=front-.034*b;
      const stack=row===2&&a>-.24;
      const put=(x,height,angle)=>section.push({x:s*x,y:height-1.17,z,angle,
        lag:.052*(2-level)+.066*(1+a)*.5,arc:.61+.18*(1+b),spin:a*5.3});
      if(row===1&&b>.475) put(.167,y,turn-.41);
      if(level!==2&&a<-.88) continue;
      put(depth,y,turn);
      if(stack) put(depth-.013,y+.158,turn-.051*b);
    }
  }
  return {geometry:pack,section,instanceMaterial};
}

// The lorry is the map's drivable vehicle. Its live root already follows
// suspension, steering and buffered guest movement. Cargo rides that root.
function freight(site, cargo, warp, terrain) {
  const bed=new THREE.Group(), target=new THREE.Vector3();
  site.userData.workLive.add(bed);
  const radius=1.81, gate=returnGate(site.userData.workLive,radius);
  if (warp) {
    gate.rotation.set(0,warp.angle,0);
    gate.position.set(warp.x,terrain(warp.x,warp.z)+cargo.escape.height,warp.z).sub(site.position);
    site.userData.warp=gate;
    gate.updateMatrix();
  }
  const boxes=Array.from({length:cargo.escape.boxes},(_,i)=>{
    const p=new THREE.Group();
    carton(p,PACKS[i%4],GREEN,MILK);
    const crate=assembly(bed,p);
    // Keep the first metre free for the two riders. Six shallow cartons
    // sit behind their heels, inside the bed's 1.60 × 2.84 m rails.
    crate.position.set(i%2?.38:-.38,1.011,-1.08-Math.floor(i/2)*.56);
    crate.scale.z=.64;
    return crate;
  });
  let count=boxes.length;
  bed.visible=false;
  return (time,p,mode)=>{
    const v=mode?.query.vehicles[p.truck];
    if (!v) return target;
    if (bed.parent===site.userData.workLive) mode.query.vehicleViews?.get(v)?.add(bed);
    const loaded=units(p.saved), remaining=loaded-units(p.unloaded);
    const n=Math.ceil(remaining*boxes.length/cargo.goal);
    const end=boxes[Math.min(n,boxes.length-1)].position;
    chassisPoint(v.displayPose??v,end.x,1.21,end.z,target).sub(site.position);
    bed.visible=n>0 && (!v.broken || p.parked);
    for(let i=0;i<boxes.length;i++) {
      const b=boxes[i];
      if (!(b.visible=i<n)) continue;
      if (i>=count) b.userData.landed=time+.029*(i-count);
      const u=time-b.userData.landed;
      if (!(u>=0)) continue;
      b.scale.y=u>.6 ? 1 : 1-.193*Math.sin(27*u)*Math.exp(-9*u);
      b.position.y=1.011+.285*(b.scale.y-1)+.074*(1-smooth(0,.08,u));
      b.updateMatrix();
      if(u>.6) b.userData.landed=undefined;
    }
    count=n;
    if (warp && !p.done && loaded===cargo.goal) {
      const open=1-smooth(.67,2.14,p.finish??0);
      drawGate(gate,time,open,open*(.16+.84*units(p.sent)/cargo.goal),p.sent);
    } else gate.visible=false;
    return target;
  };
}

export function eldmart(root,r,y,cargo,origin,ctx,warp) {
  const g=new THREE.Group(), f=new THREE.Group(), live=g.userData.workLive=new THREE.Group();
  g.position.set(origin.x,y,origin.z);
  root.add(g);g.add(live);
  const ads=[];
  const map=new THREE.TextureLoader().load(wrappers);
  map.colorSpace=THREE.SRGBColorSpace;
  map.anisotropy=4;
  const packs=[pouch(),tub(1),tray(),tub(3)].map(pack=>wrapLight(pack,true));
  storeFront(g,f,ads,packs);
  AISLES.forEach((x,i)=>shelf(f,x,i,ads));
  for(const panel of ads) if(!panel.attributes.color) wrapLight(panel);
  const decals=new THREE.MeshStandardMaterial({map,roughness:.85,vertexColors:true});
  mesh(mergeGeometries(ads),decals,g).castShadow=false;
  const load=freight(g,cargo,warp,ctx?.h);
  const lamps=[-1,1].map(s=>cylinder(live,s*6.64,4.8,4.54,.235,.374,RED,10));
  interior(assembly(g,f,6.6));
  const stock=new THREE.MeshStandardMaterial({map,roughness:.48,vertexColors:true});
  const bag=tote(packs,decals,YELLOW,RED,MILK);
  cargoDisplay(g,cargo,packs.map((pack,i)=>product(pack,i,stock)),()=>bag.clone(),load);
  g.userData.workUpdate=(clock,mask,turn,progress,p)=>{
    for (const lamp of lamps)
      lamp.visible=!!p.taken && !(mask & (cargo.alarm|cargo.bit)) && Math.sin(10*clock)>-.42;
  };
  g.userData.workUpdate(0,0,0,0,{});
  return g;
}
