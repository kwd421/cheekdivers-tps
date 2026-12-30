import { test } from "node:test";
import assert from "node:assert/strict";
import { createCanvas } from "@napi-rs/canvas";
import { Group } from "three";
import { builtGround, groundCoverPlacements } from "../../dist/js/content/maps/ground-cover-rules.js";
import { WORLD_RECIPES } from "../../dist/js/content/maps/world-recipes.js";
import { Field, fieldFromDocument, random } from "../../dist/js/content/maps/mapgen/field-kit.js";
import { hd2FieldDocument } from "../../dist/js/content/maps/mapgen/hd2-field.js";
import { gradePads, paveSite } from "../../dist/js/content/maps/mapgen/hd2/site-pads.js";
import { TEMPLATES, rotateRows, visitParts } from "../../dist/js/content/maps/mapgen/hd2/stamps.js";
import { loadPhysics, PhysicsWorld } from "../../dist/js/engine/physics.js";
import { groundSurfaceHeight } from "../../dist/js/engine/world/landscape-rules.js";
import { decodeValue, encodeValue } from "../../dist/js/engine/world/recipes.js";
import { FLOOR_LIFT, WorldQueryRules } from "../../dist/js/engine/world/world-query-rules.js";
import { trackGround } from "../../dist/js/rules/simulation/track-suspension.js";
import { createField } from "../../dist/js/view/world/map-field.js";
import { hardstand } from "../../dist/js/view/world/geometry/yard-paving.js";

function close(a,b,tolerance=1e-5) {
  if (Math.abs(a-b) <= tolerance) return;
  assert.fail(a+" and "+b+" differ by more than "+tolerance);
}

function horizontal(field,x,z,w,d) {
  const h=field.h(x,z);
  for(let i=-w;i<=w;i++) for(let j=-d;j<=d;j++) close(field.h(x+i,z+j),h);
}

function thresholds(field) {
  const rooms=field.of("block").filter(b=>["booth","guardDeck","barracks","depot","service","fixture"].includes(b.look));
  assert.ok(rooms.length>5);
  for (const {x,z,w,d,rotation=0} of rooms) {
    const c=Math.cos(rotation),s=Math.sin(rotation),level=field.h(x,z);
    for (const u of [-w/2,0,w/2]) for(const v of [-d/2,0,d/2])
      close(field.h(x+c*u+s*v,z+c*v-s*u),level);
  }
}

test("posts with no paired missions also get level thresholds and flat courts",()=>{
  const doc=hd2FieldDocument(3), field=fieldFromDocument(doc);
  thresholds(field);
  const slabs=doc.terrain.surfaces.paving.flat();
  assert.ok(slabs.length>50);
  for (const [x,z] of slabs) horizontal(field,x,z,1,1);
});

test("a level shed leaves an adjacent bluff intact and partial grid cells keep their original heights",()=>{
  const field=new Field({id:"bank",width:20,depth:20,step:1,look:{terrain:{resolution:1}}});
  field.shape(x=>x<3?0:-4);
  const old=field.heights.slice();
  gradePads(field.heights,field.cols,field.rows,[{x:10,y:10,h:0,w:2,d:2}],true);
  assert.deepEqual(field.heights,old);
  const partial=new Field({id:"shore",width:12.5,depth:10,step:1,look:{terrain:{resolution:1}}});
  partial.shape((x,z)=>2*x-z);
  close(partial.h(3.35,1.1),5.6);
});

test("mirrored and rotated guard posts level the full slab and building footprints",()=>{
  for(const t of Object.values(TEMPLATES).filter(t=>t.grade)) {
    for(let quarter=0;quarter<4;quarter++) for(const mirror of [false,true]) {
      const field=new Field({id:"hillside",width:100,depth:100,step:1,look:{terrain:{resolution:1}}});
      field.shape((x,z)=>.14*x+.10*z+.115*Math.sin(x+z));
      const grid=rotateRows(t.rows,quarter,mirror), h=grid.length,w=grid[0].length;
      const s={...t,quarter,mirror,grid,w,h,x0:50-w,y0:50-h};
      paveSite(field,s,grid);
      visitParts(s,(ch,i,j,r,v)=>{
        if(!"=#JScs".includes(ch)) horizontal(field,2*i+r-w,2*j+v-h,r,v);
      });
      for(let j=0;j<h;j++) for(let i=0;i<w;i++) {
        if(grid[j][i]==="+") horizontal(field,2*i+1-w,2*j+1-h,1,1);
      }
    }
  }
});

test("mill terraces, paved approaches, characters, wheels and projectiles use the same triangles",async t=>{
  const doc=hd2FieldDocument(79,{job:"mill",faction:"machine",difficulty:5});
  const field=fieldFromDocument(doc), map=createField(doc,{only:new Set()});
  const {width,depth,terrain}=doc, yards=terrain.surfaces.paving;
  const vertex=i=>terrain.heights.values[i];
  const visible=(x,z)=>groundSurfaceHeight(x,z,width,depth,width,depth,vertex);
  const blobs=[],height=decodeValue(encodeValue(map.height,blobs),blobs,WORLD_RECIPES);
  const world=new WorldQueryRules({width,depth,height}), wheel=trackGround(world);
  await loadPhysics();
  const physics=new PhysicsWorld({map,records:[],moving:[]},{queries:{bullet:()=>true}});
  t.after(()=>physics.dispose());
  assert.ok(yards.flat().length>500);
  thresholds(field);
  const fort=field.of("landmark").find(b=>b.siteKind==="fort");
  assert.ok(field.h(fort.x,fort.z-32)-field.h(fort.x,fort.z+32)>3);
  // The short earth lane in front of the north booth used to dip 38 cm.
  close(field.h(-149,105),field.h(-149,106));
  close(field.h(-149,106),field.h(-149,107));
  for(const yard of yards) for(const [x,z] of yard) {
    horizontal(field,x,z,1,1);
    assert.equal(field.steep(x,z),false);
    for(const [u,v] of [[0,0],[.98,-.92],[1.32,2.5],[-2.26,-2.93],[3.62,-3.25]]) {
      const a=x+u,b=z+v,y=visible(a,b);
      close(field.h(a,b),y);
      close(map.height(a,b),y);
      close(world.floorHeightAt(a,b)-FLOOR_LIFT,y);
      close(wheel(a,b),y);
      const hit=physics.ray("bullet:static",{x:a,y:y+4,z:b},{x:a,y:y-4,z:b});
      assert.equal(hit?.record.kind,"terrain");
      close(4-8*hit.t,0,.002);
    }
  }
  const root=new Group(), saved=globalThis.document;
  t.after(()=>{ if(saved) globalThis.document=saved; else delete globalThis.document; });
  globalThis.document={createElement:()=>createCanvas(1,1)};
  hardstand(root,visible,yards);
  assert.equal(root.children.length,yards.length);
  for(const mesh of root.children) {
    const p=mesh.geometry.attributes.position;
    assert.ok(mesh.material.polygonOffset);
    for(let i=0;i<p.count;i++) {
      const dy=p.getY(i)-visible(mesh.position.x+p.getX(i),mesh.position.z+p.getZ(i));
      assert.ok(dy>=-1e-5 && dy<.027,"only joints and the inset axle scale can rise above the slab");
    }
  }
});

test("rotated sheds, open roofs and the edge of a slab exclude whole grass fans in both layers",()=>{
  const shed={kind:"service",x:8,z:8,w:10,d:3,rotation:Math.PI/4};
  const roof={kind:"fixture",x:-10,z:4,w:7,d:10};
  const woods={kind:"woods",x:0,z:-10,w:10,d:10,parts:[[0,-10,1]]};
  const blocks=[shed,roof,woods];
  const {reserved,pavedAt}=builtGround(blocks,[[[0,0,15]]]);
  assert.ok(pavedAt(.95,0) && !pavedAt(1.01,0));
  assert.ok(reserved(1.5,0,1) && !reserved(2.1,0,1));
  assert.ok(reserved(11,5,0) && !reserved(11,11,0));
  assert.ok(reserved(-10,4,0) && !reserved(0,-10,0));
  const base={width:60,depth:60,paths:[],clearings:[],buildings:[],height:()=>0,reserved};
  const paint={cells:new Uint8Array(3600),tiles:[],step:1};
  const damp={moisture:()=>.85,growth:{paint,surfaces:{},blocks}};
  for(const layer of [{},damp,{...damp,turf:true}]) {
    const plants=groundCoverPlacements({...base,...layer},()=>1e6,random(159));
    assert.ok(plants.length>50);
    for(const {x,z,scale,species} of plants) {
      const spread=scale*(!layer.moisture ? .7 : layer.turf || species ? 1.3 : 1.65);
      for(const b of [shed,roof,{x:0,z:0,w:2,d:2}]) {
        const c=Math.cos(b.rotation||0),s=Math.sin(b.rotation||0),dx=x-b.x,dz=z-b.z;
        const u=Math.max(0,Math.abs(c*dx-s*dz)-b.w/2),v=Math.max(0,Math.abs(c*dz+s*dx)-b.d/2);
        assert.ok(Math.hypot(u,v)>=spread);
      }
    }
  }
});
