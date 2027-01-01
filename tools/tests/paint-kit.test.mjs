import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { appendFileSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { pathToFileURL } from "node:url";
import { exportPaint } from "../porting/export-paint.mjs";
import { createCanvas, Path2D } from "@napi-rs/canvas";
import { toonRamp, toonRampRow } from "../../dist/js/engine/render/actors/toon-ramp.js";
import { cloudField } from "../../dist/js/engine/render/cloud-field.js";
import { bakeShoreHeights } from "../../dist/js/engine/render/water/shore-heights.js";
import { CONTACT_CAPACITY, WAKE_CAPACITY } from "../../dist/js/view/world/river-wakes.js";

test("the exported field feeds the same texels and input slots to each replay", async t => {
  const out = mkdtempSync(join(tmpdir(), "paint-kit-"));
  t.after(() => rmSync(out,{recursive:true, force:true}));
  exportPaint(out);
  const read = file => readFileSync(join(out,file));
  const meta = JSON.parse(read("paint.json"));
  const client = await import(pathToFileURL(join(out,"inputs.mjs")));
  const {texture, data} = cloudField();
  const image = toonRamp.image, row = Math.floor(toonRampRow("surface")*image.height);
  for (const material of ["oak","pine","bark","stone"]) {
    const spec = meta.textures[meta.mesh[material].samplers.toonRamp.source];
    assert.equal(spec.width,image.width);
    assert.deepEqual(read(spec.file),Buffer.from(image.data.subarray(row*image.width*4,(row+1)*image.width*4)));
  }
  const noise = meta.textures.noise;
  assert.equal(noise.width, texture.image.width);
  assert.equal(noise.height, texture.image.height);
  assert.deepEqual(read(noise.file).subarray(0,data.byteLength), Buffer.from(data));
  assert.deepEqual(client.cloudPixels(), data);

  // A single upside-down atlas looks plausible until it is fitted to the
  // real stems. Check the upload bytes and mip chain, including wide strips.
  const stride = {rgba8:4, r16f:2, rgba16f:8};
  for (const spec of Object.values(meta.textures)) {
    let {width,height} = spec, bytes = 0;
    for (let i = 0; i < spec.levels; i++) {
      bytes += width*height*stride[spec.format];
      if (i + 1 < spec.levels) assert.ok(width > 1 || height > 1);
      width = Math.max(width>>1,1);
      height = Math.max(height>>1,1);
    }
    assert.equal(bytes,read(spec.file).length,spec.file);
  }
  for (const [spec,draw] of [[meta.textures.marks,client.drawMarks],[meta.textures.sprays,client.drawSprays]]) {
    const {width,height} = spec;
    const g = createCanvas(width,height).getContext("2d");
    draw(g,Path2D);
    const ink = Buffer.from(g.getImageData(0,0,width,height).data);
    const texels = read(spec.file);
    const row = (data,y) => data.subarray(y*width*4,(y+1)*width*4);
    for (let y = 0; y < height; y++)
      assert.ok(row(ink,y).equals(row(texels,height-1-y)),spec.file+" row "+y);
  }

  const elevation = (x,z) => Math.sin(z)-x;
  const bounds = [-2,3,-1,1];
  const shore = bakeShoreHeights(elevation,bounds);
  const sampled = client.sampleShore(elevation,bounds);
  assert.deepEqual([sampled.nx,sampled.nz,sampled.base],
    [shore.texture.image.width,shore.texture.image.height,shore.base]);
  const view = new Float16Array(shore.texture.image.data.buffer);
  for (let i = 0; i < view.length; i++)
    assert.ok(Math.abs(view[i]+shore.base-sampled.values[i]) <= Math.max(1,view[i]) / 1024);
  shore.texture.dispose();

  const inputs = new Set(Object.keys(meta.textures));
  function checkSlots(name, block, values) {
    const bindings = new Set([0]);
    for (const {binding,source} of Object.values(block.samplers)) {
      assert.ok(inputs.has(source), name+" missing texture "+source);
      assert.ok(!bindings.has(binding), name+" overlapping texture "+source);
      bindings.add(binding);
    }
    let end = 0;
    for (const [key, {type,width,count,offset}] of Object.entries(block.uniforms)) {
      assert.ok(offset >= end && offset % 16 === 0, key);
      end = offset + width*count*4;
      const data = [values[key]].flat();
      assert.ok(data.every(v => type === "bool" ? typeof v === "boolean" : Number.isFinite(v)),key);
      assert.ok(data.length === width*count || count > 1 && data.length % width === 0 && data.length < width*count,key);
    }
    assert.ok(end <= block.bytes);
  }
  const {specimen,meshValues} = await import(pathToFileURL(join(out,"examples/specimen.mjs")));
  const draws = specimen(meta,read);
  assert.deepEqual(new Set(draws.map(draw => draw.name)),new Set(Object.keys(meta.mesh)));
  for (const draw of draws) {
    const {vertices,widths,indices,locations} = draw;
    const count = vertices.length / widths.reduce((sum,value) => sum+value,0);
    assert.ok(Number.isInteger(count) && count>0 && vertices.every(Number.isFinite));
    assert.ok(indices.length && indices.length%3 === 0 && indices.every(i => i<count));
    const columns = meta.mesh[draw.name].instance;
    assert.equal(!!locations,!!columns,draw.name);
    if (locations) {
      assert.deepEqual(columns.map(([type]) => type),["vec4","vec4","vec4","vec4"]);
      assert.ok(locations.length);
      for (const matrix of locations) assert.ok(matrix.length === 16 && matrix.every(Number.isFinite));
    }
    assert.deepEqual(draw.targets,Object.keys(meta.mesh[draw.name].outputs));
  }
  for (const pass of [...meta.passes,...Object.values(meta.mesh)]) {
    for (const frame of Object.values(meta.frames)) {
      if (!pass.vertex) {
        checkSlots(pass.name,pass,{...meta.defaults,...frame,targetSize:pass.size});
        continue;
      }
      assert.notEqual(pass.set,pass.vertex.set);
      for (const metal of [false,true]) {
        const values = meshValues(meta,frame,metal);
        checkSlots(pass.name,pass,values);
        checkSlots(pass.name,pass.vertex,values);
        const p = values.viewToClip;
        assert.equal(Math.sign(p[5]),metal ? -1 : 1);
        const z = d => (p[14]-d*p[10])/d;
        assert.ok(Math.abs(z(.05)-(metal ? 0 : -1))<1e-6 && Math.abs(z(311)-1)<1e-6);
      }
    }
    for (const key of pass.targets ?? Object.keys(pass.outputs)) inputs.add(key);
  }
  for (const pass of [meta.mesh.water,meta.mesh.layer]) {
    assert.equal(pass.uniforms.riverWakes.count,WAKE_CAPACITY);
    assert.equal(pass.uniforms.riverContact.count,CONTACT_CAPACITY);
  }
  const compare = (a,b) => assert.ok(Math.abs(a-b) < 1e-7, a+" != "+b);
  for (const f of Object.values(meta.frames)) {
    compare(client.riverScroll(f.probeSeconds,meta.scene.flow),f.uRiverScroll);
    compare(client.riverPhase(f.probeSeconds),f.riverPhase);
    // The fractional phase and UV stay local even in a long session.
    compare(client.riverPhase(f.probeSeconds + 10000*client.CURRENT.period),f.riverPhase);
    for (const flow of [meta.scene.flow,0,-meta.scene.flow])
      assert.ok(Math.abs(client.riverScroll(1e8,flow)) < client.CURRENT.scroll);
  }
  const original = read("paint.json");
  assert.throws(() => exportPaint(out),/empty/);
  assert.deepEqual(read("paint.json"),original);
});

test("the host sample can draw each exported tree without depending on the game renderer", t => {
  const out = mkdtempSync(join(tmpdir(), "paint-grove-"));
  t.after(() => rmSync(out, {recursive:true, force:true}));
  const original = Object.getOwnPropertyDescriptor(globalThis, "document");
  const {scene,mesh,textures} = exportPaint(out);
  assert.deepEqual(Object.getOwnPropertyDescriptor(globalThis,"document"), original);
  const read = file => readFileSync(join(out,file));
  const grove = JSON.parse(read("grove/models.json"));
  const species = new Set(scene.shapes.filter(s => "pine" in s).map(s => s.pine ? "cedar" : "oak"));
  assert.deepEqual(new Set(Object.keys(grove)),species);
  for (const [kind,tree] of Object.entries(grove)) {
    const {leaves,wood,variants} = tree;
    const crown = kind === "cedar" ? mesh.pine : mesh.oak;
    const atlas = textures[crown.samplers.leafAtlas.source];
    assert.equal(atlas.file,leaves.file);
    for (const {columns} of variants) {
      for (const [type,attr] of crown.attributes) {
        if (attr === "sunMask") continue;
        assert.ok(columns[attr].size >= Number(type.slice(-1)),attr);
      }
    }
    const alpha = read(leaves.file).subarray(0,leaves.width*leaves.height*4);
    assert.ok(alpha.some((v,i) => i%4===3 && v===0) && alpha.some((v,i) => i%4===3 && v===255));
    assert.ok(variants.length);
    for (const part of [wood,...variants]) {
      const data = read(part.file);
      let start = 0;
      const {columns,count} = part;
      const sizes = {position:3,normal:3,color:3};
      if (part !== wood) {
        sizes.uv = 2;
        if (kind === "oak") Object.assign(sizes, {card:3,crownFork:4});
      }
      for (const [name,size] of Object.entries(sizes)) assert.equal(columns[name].size,size);
      for (const [name,col] of Object.entries(columns)) {
        assert.equal(col.offset,start);
        if (name === "index") {
          assert.equal(col.bytes%12,0);
          for (let i = start; i < start + col.bytes; i += 4) assert.ok(data.readUInt32LE(i)<count);
        } else {
          assert.equal(col.bytes,count*col.size*4);
          for (let i = start; i < start + col.bytes; i += 4) assert.ok(Number.isFinite(data.readFloatLE(i)));
        }
        start += col.bytes;
      }
      if (!columns.index) assert.equal(count%3,0);
      assert.equal(start,data.length);
    }
  }
});

test("the standalone compiler reproduces every file and edits water, sky and grove independently", t => {
  const root = mkdtempSync(join(tmpdir(),"paint-offline-"));
  t.after(() => rmSync(root,{recursive:true,force:true}));
  const kit = join(root,"export"), check = join(root,"copy"), edit = join(root,"river");
  const {profile} = exportPaint(kit);
  const compile = out => execFileSync(process.execPath,[join(kit,"rebuild.mjs"),"--out",out],{cwd:root});
  const files = dir => readdirSync(dir,{recursive:true,withFileTypes:true})
    .filter(f => f.isFile()).map(f => relative(dir,join(f.parentPath,f.name))).sort();
  const bytes = (dir,name) => readFileSync(join(dir,name));
  compile(check);
  assert.deepEqual(files(check),files(kit));
  for (const name of files(kit)) assert.ok(bytes(kit,name).equals(bytes(check,name)),name);

  appendFileSync(join(kit,"paint.js"),"\nSTREAM.deep = STREAM.shallow;\n");
  compile(edit);
  const changed = JSON.parse(bytes(edit,"paint.json"));
  assert.deepEqual(changed.profile.STREAM.deep,profile.STREAM.shallow);
  for (const file of ["mesh/webgl/water.frag","mesh/device/layer.frag","godot/river.gdshaderinc","godot/land.tres","index.html"])
    assert.ok(!bytes(edit,file).equals(bytes(check,file)),file);
  for (const file of ["mesh/webgl/water.vert","mesh/device/sky.frag",changed.textures.shore.file])
    assert.ok(bytes(edit,file).equals(bytes(check,file)),file);

  // Recomputing the palette should change both the cloud code compiled
  // into the water and the uniform values sent to the world at noon.
  const amber = join(root,"evening");
  appendFileSync(join(edit,"source/dist/js/engine/render/sky-paint.js"),
    "\nSKY_WASH.paper.reverse();\nPAPER.glow.reverse();\n");
  execFileSync(process.execPath,[join(edit,"rebuild.mjs"),"--out",amber],{cwd:root});
  const warm = JSON.parse(bytes(amber,"paint.json"));
  assert.notDeepEqual(warm.frames.noon.fogSunGlow,changed.frames.noon.fogSunGlow);
  assert.deepEqual(warm.frames.noon.viewMatrix,changed.frames.noon.viewMatrix);
  assert.deepEqual(warm.profile.STREAM.deep,changed.profile.STREAM.deep);
  assert.deepEqual(warm.profile.SKY_WASH.paper,changed.profile.SKY_WASH.paper.toReversed());
  for (const file of ["mesh/webgl/bank.frag","mesh/device/sky.frag","godot/land.tres"])
    assert.ok(!bytes(amber,file).equals(bytes(edit,file)),file);

  const shadow = join(root,"shadow");
  appendFileSync(join(amber,"source/dist/js/engine/render/actors/toon-tints.js"),
    "\nTOON_RAMP_ROWS.surface[0][1].reverse();\n");
  execFileSync(process.execPath,[join(amber,"rebuild.mjs"),"--out",shadow],{cwd:root});
  const woods = JSON.parse(bytes(shadow,"paint.json"));
  assert.deepEqual(woods.profile.SURFACE_STOPS[0][1],warm.profile.SURFACE_STOPS[0][1].toReversed());
  for (const file of [woods.textures.tints.file,"godot/land.tres","index.html"])
    assert.ok(!bytes(shadow,file).equals(bytes(amber,file)),file);
  for (const file of ["mesh/webgl/oak.frag","mesh/device/sky.frag","godot/water.gdshader",woods.textures.noise.file])
    assert.ok(bytes(shadow,file).equals(bytes(amber,file)),file);
});

test("a new river keeps the same material programs and carries its own map and motion", async t => {
  const root = mkdtempSync(join(tmpdir(),"river-host-"));
  t.after(() => rmSync(root,{recursive:true,force:true}));
  const out = join(root,"source"), target = join(root,"next river");
  const initial = exportPaint(out);
  execFileSync(process.execPath,[join(out,"examples/bend.mjs"),"--out",target],{cwd:root});
  const read = file => readFileSync(join(target,file));
  const map = JSON.parse(read("paint.json"));
  const {width:columns,height:rows} = map.textures.shore;
  assert.notEqual(columns,rows);
  assert.notEqual(map.defaults.probeWaterY,initial.defaults.probeWaterY);
  assert.ok(map.scene.flow * initial.scene.flow < 0);
  const {riverScroll} = await import(pathToFileURL(join(target,"inputs.mjs")));
  for (const frame of Object.values(map.frames)) {
    assert.equal(frame.uRiverScroll,riverScroll(frame.probeSeconds,map.scene.flow));
    assert.ok(frame.cameraPosition[1]>map.defaults.probeWaterY);
  }
  for (const key of ["landscape","shore","mask"]) {
    const spec = map.textures[key];
    assert.equal(spec.width,columns);
    assert.equal(spec.height,rows);
    assert.ok(!read(spec.file).equals(readFileSync(join(out,spec.file))));
  }
  for (const name of Object.keys(map.mesh)) for (const platform of ["device","webgl"]) {
    for (const stage of ["frag","vert"]) {
      const file = "mesh/"+platform+"/"+name+"."+stage;
      assert.ok(read(file).equals(readFileSync(join(out,file))),file);
    }
  }
  const {specimen} = await import(pathToFileURL(join(target,"examples/specimen.mjs")));
  const draws = specimen(map,read);
  for (const key of ["water","layer","bank"]) {
    const draw = draws.find(x=>x.name===key);
    const stride = draw.widths.reduce((a,b)=>a+b,0);
    for (let i=1;i<draw.vertices.length;i+=stride)
      assert.equal(draw.vertices[i],Math.fround(map.defaults.probeWaterY));
  }
  const field = draws.find(x=>x.name==="ground");
  assert.equal(field.indices.length,(columns-1)*(rows-1)*6);
  const heights = read(map.textures.shore.file);
  const bed = new Float16Array(heights.buffer, heights.byteOffset, columns*rows);
  const stride = field.widths.reduce((a,b)=>a+b,0);
  for (let i=0;i<bed.length;i++)
    assert.equal(field.vertices[stride*i+1],Math.fround(map.defaults.uShoreBase+bed[i]));
});

test("the offline grid preserves sample centres and both edges of a non-square mask", async () => {
  const {bakeRiver, motion} = await import("../porting/paint/terrain.mjs");
  const columns=7, rows=5, cell=.3;
  const last = (count, a) => a>(count/2-1)*cell;
  const grid = {
    columns, rows, cell, height:(x,z)=>x+2*z,
    mask:(x,z)=>[Number(last(columns,x)),Number(last(rows,z)),0,1],
  };
  const {textures,uniforms} = bakeRiver(grid);
  const {bytes} = textures.shore;
  const y = new Float16Array(bytes.buffer,bytes.byteOffset,bytes.length/2);
  assert.equal(y.length,columns*rows);
  for (let j=0; j<rows; j++) for (let i=0; i<columns; i++) {
    const h=grid.height((i-(columns-1)/2)*cell,(j-(rows-1)/2)*cell);
    assert.ok(Math.abs(y[j*columns+i]+uniforms.uShoreBase-h)<cell/100);
  }
  const lastPixel = textures.mask.bytes.subarray(-4);
  assert.ok(lastPixel[0]>0 && lastPixel[1]>0 && lastPixel[2]===0 && lastPixel[3]===255);

  assert.throws(()=>bakeRiver({...grid, cell:0}), /cell/);
  assert.throws(()=>bakeRiver({...grid, height:()=>NaN}), /height/);
  assert.throws(()=>bakeRiver({...grid, mask:()=>[1,2]}), /mask/);
  assert.throws(()=>bakeRiver({...grid, shapes:[{}]}), /Shape/);
  assert.throws(()=>motion(0,1,[],Array.from({length:WAKE_CAPACITY+1},()=>[0,0,0,0])),/water motion/);
});
