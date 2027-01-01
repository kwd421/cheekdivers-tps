import { meshValues, specimen } from "./specimen.mjs";
import { cloudSlide, riverPhase, riverScroll } from "./inputs.mjs";

// Dependency-free ES 3.00 replay. The kit embeds shader text and texels so
// this comparison can be opened offline even where file: fetch is disabled.
function createPreview(canvas, kit, source, encoded) {
  const gl = canvas.getContext("webgl2", {alpha: false, antialias: false, preserveDrawingBuffer: true});
  if (!gl || !(gl.getExtension("EXT_color_buffer_float") || gl.getExtension("EXT_color_buffer_half_float")))
    throw Error("WebGL 2와 16비트 부동소수점 렌더 타깃이 필요합니다.");
  gl.disable(gl.DITHER);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT,1);
  const formats = {
    rgba8: [gl.RGBA8,gl.RGBA,gl.UNSIGNED_BYTE,4], r16f: [gl.R16F,gl.RED,gl.HALF_FLOAT,1],
    rg16f: [gl.RG16F,gl.RG,gl.HALF_FLOAT,2], rgba16f: [gl.RGBA16F,gl.RGBA,gl.HALF_FLOAT,4],
  };
  const textures = {}, programs = [], targets = {};
  function texture(name, {width,height,levels = 1,format,repeat}, bytes) {
    const [internal, channels, type, count] = formats[format];
    const tex = textures[name] = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D,tex);
    const set = (key,value) => gl.texParameteri(gl.TEXTURE_2D,key,value);
    set(gl.TEXTURE_WRAP_S, repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE);
    set(gl.TEXTURE_WRAP_T, repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE);
    set(gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    set(gl.TEXTURE_MIN_FILTER,levels > 1 ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    gl.texStorage2D(gl.TEXTURE_2D,levels,internal,width,height);
    if (!bytes) return tex;
    const data = type === gl.HALF_FLOAT ? new Uint16Array(bytes.buffer) : bytes;
    let offset = 0;
    for (let i = 0; i < levels; i++) {
      gl.texSubImage2D(gl.TEXTURE_2D,i,0,0,width,height,channels,type,data,offset);
      offset += width*height*count;
      width = Math.max(1,width>>1);
      height = Math.max(1,height>>1);
    }
    if (offset !== data.length) throw Error("Unexpected texture size "+name);
    return tex;
  }

  const read = file => Uint8Array.from(atob(encoded[file]), c => c.charCodeAt(0));
  for (const [key, desc] of Object.entries(kit.textures)) texture(key,desc,read(desc.file));

  function link(pass,vertex,fragment) {
    const {name}=pass;
    const program = gl.createProgram();
    for (const [type,text] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader,text);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader,gl.COMPILE_STATUS)) throw Error(name+" "+gl.getShaderInfoLog(shader));
      gl.attachShader(program,shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program,gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
    const fields = Object.entries({...pass.uniforms,...pass.vertex?.uniforms}).map(([name,spec]) => {
      const key = spec.count > 1 ? name+"[0]" : name;
      const data = spec.count > 1 ? new Float32Array(spec.width*spec.count) : null;
      return {name, ...spec, location:gl.getUniformLocation(program,key), data};
    });
    gl.useProgram(program);
    const maps = Object.entries({...pass.samplers,...pass.vertex?.samplers}).map(([key,{source}],i) => {
      gl.uniform1i(gl.getUniformLocation(program,key),i);
      return textures[source];
    });
    return {program,fields,maps};
  }
  function bind({program,fields,maps}, values) {
    gl.useProgram(program);
    for (const {name,type,width,count,location,data} of fields) {
      const value = values[name];
      if (type === "mat4") gl.uniformMatrix4fv(location,false,value);
      else if (type === "bool" || type === "int") gl.uniform1i(location,+value);
      else if (width === 1) gl.uniform1f(location,value);
      else if (count > 1) {
        data.fill(0);
        data.set(value);
        gl.uniform4fv(location,data);
      } else gl["uniform"+width+"fv"](location,value);
    }
    for (let i = 0; i < maps.length; ++i) {
      gl.activeTexture(gl.TEXTURE0+i);
      gl.bindTexture(gl.TEXTURE_2D,maps[i]);
    }
  }

  for (const pass of kit.passes) {
    const {name,size:[width,height],outputs} = pass;
    const buffer = gl.createFramebuffer(), slots = [];
    gl.bindFramebuffer(gl.FRAMEBUFFER,buffer);
    for (const [key,format] of Object.entries(outputs)) {
      const slot = gl.COLOR_ATTACHMENT0+slots.length;
      const tex = texture(key,{width,height,format});
      gl.framebufferTexture2D(gl.FRAMEBUFFER,slot,gl.TEXTURE_2D,tex,0);
      slots.push(slot);
      targets[key] = {buffer,width,height,slot};
    }
    gl.drawBuffers(slots);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw Error("Framebuffer "+name);
    programs.push({pass,buffer,shader:link(pass,source.vertex,source[name])});
  }
  const materials = {};
  const shapes = specimen(kit,read).map(({name,size,offscreen,targets:slots,widths,vertices,indices,locations}) => {
    const shader=materials[name] ||= link(kit.mesh[name],...source.mesh[name]);
    const vao=gl.createVertexArray();
    gl.bindVertexArray(vao);
    for (const [kind,values] of [[gl.ARRAY_BUFFER,vertices],[gl.ELEMENT_ARRAY_BUFFER,indices]]) {
      gl.bindBuffer(kind,gl.createBuffer());
      gl.bufferData(kind,values,gl.STATIC_DRAW);
    }
    const stride=widths.reduce((x,y)=>x+y,0)*4;
    let offset=0;
    for (let i=0;i<widths.length;i++) {
      gl.vertexAttribPointer(i,widths[i],gl.FLOAT,false,stride,offset);
      gl.enableVertexAttribArray(i);
      offset+=4*widths[i];
    }
    if (locations) {
      const columns=kit.mesh[name].instance.length;
      gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER,Float32Array.from(locations.flat()),gl.STATIC_DRAW);
      for (let i=0;i<columns;i++) {
        const slot=widths.length+i;
        gl.vertexAttribPointer(slot,4,gl.FLOAT,false,columns*16,i*16);
        gl.enableVertexAttribArray(slot);
        gl.vertexAttribDivisor(slot,1);
      }
    }
    const target=offscreen ? targets[slots[0]].buffer : null;
    return {shader,vao,name,size,target,instances:locations?.length,count:indices.length};
  });
  gl.bindVertexArray(null);
  function landscape(values,direct) {
    gl.depthFunc(gl.LEQUAL);
    for (const {shader,vao,name,size,target,instances,count} of shapes) {
      if (target && direct) continue;
      gl.bindFramebuffer(gl.FRAMEBUFFER,target);
      gl.viewport(0,0,...size);
      if (target || name === "sky") gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
      if (target || name === "sky") gl.disable(gl.DEPTH_TEST);
      else gl.enable(gl.DEPTH_TEST);
      if (name === "water") {
        gl.depthMask(false);
        gl.enable(gl.BLEND);
        gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
      }
      bind(shader,values);
      gl.bindVertexArray(vao);
      if (instances !== undefined) {
        gl.drawElementsInstanced(gl.TRIANGLES,count,gl.UNSIGNED_INT,0,instances);
      } else gl.drawElements(gl.TRIANGLES,count,gl.UNSIGNED_INT,0);
    }
    gl.bindVertexArray(null);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
  }

  function probe(frame,output,values) {
    const {buffer,slot,width,height} = targets[output];
    for (const {pass,buffer,shader} of programs) {
      if ((pass.name === "materials") !== (output === "swatches")) continue;
      if (frame === "direct" && pass.name !== "channel" && output === "river") continue;
      values.targetSize = pass.size;
      bind(shader,values);
      gl.bindFramebuffer(gl.FRAMEBUFFER,buffer);
      gl.viewport(0,0,...pass.size);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.drawArrays(gl.TRIANGLES,0,3);
    }
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER,buffer);
    gl.readBuffer(slot);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,null);
    gl.blitFramebuffer(0,0,width,height,0,0,width,height,gl.COLOR_BUFFER_BIT,gl.NEAREST);
  }
  function render(frame,output,elapsed) {
    const {width,height} = targets[output === "field" ? "river" : output];
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    const values = meshValues(kit,kit.frames[frame]);
    if (elapsed) move(kit,values,elapsed);
    if (output === "field") landscape(values,frame === "direct");
    else probe(frame,output,values);
    const error = elapsed ? 0 : gl.getError();
    if (error) throw Error("Present GL "+error);
  }
  return {render};
}

function move(kit, frame, elapsed) {
  const seconds = frame.probeSeconds += elapsed;
  frame.grassTime = frame.foliageTime = seconds % kit.profile.SHADER_TIME_PERIOD;
  frame.riverPhase = riverPhase(seconds);
  frame.uRiverScroll = riverScroll(seconds,kit.scene.flow);
  const weather = {speed:kit.scene.cloudSpeed, wind:kit.scene.wind,
    scale:1/frame.cloudShadowShape[1], spread:1/frame.cloudShadowSpread[0]};
  frame.cloudShadowSlide = Object.values(cloudSlide({},weather,seconds));
  const age = elapsed / kit.profile.CURRENT.lifetime;
  frame.riverWakes = frame.riverWakes.slice();
  for (let i = 2; i < frame.riverWakes.length; i+=4) frame.riverWakes[i] = Math.min(1, frame.riverWakes[i]+age);
  if (age >= 1) frame.riverWakeCount = 0;
}

async function compare(canvas, file) {
  const image = await createImageBitmap(file,{colorSpaceConversion:"none"});
  const {width,height} = canvas;
  if (image.width !== width || image.height !== height) {
    image.close();
    return "비교할 그림의 크기가 다릅니다. "+width+" × "+height+" PNG를 고르세요.";
  }
  const scratch = document.createElement("canvas");
  scratch.width = width;
  scratch.height = height;
  const brush = scratch.getContext("2d",{willReadFrequently:true});
  brush.drawImage(image,0,0);
  image.close();
  const a = brush.getImageData(0,0,width,height).data;
  brush.drawImage(canvas,0,0);
  const b = brush.getImageData(0,0,width,height).data;
  let total = 0, peak = 0, close = 0;
  for (let i=0; i<a.length; i+=4) {
    const r = Math.abs(a[i]-b[i]), g = Math.abs(a[i+1]-b[i+1]), z = Math.abs(a[i+2]-b[i+2]);
    const d = Math.max(r,g,z);
    peak = Math.max(peak,d);
    total += r+g+z;
    if (d <= 1) close++;
  }
  const n = width*height;
  return "RGB 차이  ·  평균 "+(total/(3*n)).toFixed(5)+"  ·  최대 "+peak+"/255  ·  1 이내 "+close.toLocaleString()+" / "+n.toLocaleString()+"픽셀";
}

export function openPreview(kit, source, encoded) {
  const find = id => document.querySelector(id);
  const canvas = find("canvas"), note = find("output"), seek = find("#seek"), play = find("#play");
  const status = find("#result"), file = find("#file");
  let device, frame = "noon", output = "field", elapsed = 0, timer = 0, start, revision = 0;
  function stop() {
    cancelAnimationFrame(timer);
    timer = 0;
    play.textContent = "재생";
  }
  function show() {
    revision++;
    status.textContent = "";
    device.render(frame,output,elapsed);
    seek.value = elapsed;
    note.textContent = "WebGL 2  ·  "+canvas.width+" × "+canvas.height+"  ·  "+
      (kit.frames[frame].probeSeconds+elapsed).toFixed(2)+" s";
  }
  function select() {
    stop();
    elapsed = 0;
    for (const b of document.querySelectorAll("[data-frame]"))
      b.setAttribute("aria-pressed",String(frame === b.dataset.frame));
    for (const b of document.querySelectorAll("[data-output]"))
      b.setAttribute("aria-pressed",String(output === b.dataset.output));
    show();
  }
  function init() {
    try {
      device = createPreview(canvas,kit,source,encoded);
      select();
    } catch (error) {
      note.textContent = error.message;
      throw error;
    }
  }
  function step(now) {
    elapsed = Math.min(+seek.max, Math.max(0,(now-start)*.001));
    show();
    if (elapsed < +seek.max) timer = requestAnimationFrame(step);
    else stop();
  }
  for (const b of document.querySelectorAll("[data-frame]")) b.onclick = () => { frame = b.dataset.frame; select(); };
  for (const b of document.querySelectorAll("[data-output]")) b.onclick = () => { output = b.dataset.output; select(); };
  find("#save").onclick = () => {
    stop();
    const a = document.createElement("a");
    a.href = canvas.toDataURL();
    a.download = frame+"-"+output+(elapsed ? "-"+elapsed.toFixed(2) : "")+".png";
    a.click();
  };
  find("#reset").onclick = select;
  play.onclick = () => {
    if (timer) return stop();
    if (elapsed >= +seek.max) elapsed = 0;
    start = performance.now()-1000*elapsed;
    play.textContent = "정지";
    timer = requestAnimationFrame(step);
  };
  seek.oninput = () => { stop(); elapsed = +seek.value; show(); };
  find("#compare").onclick = () => { stop(); file.click(); };
  file.onchange = async () => {
    if (!file.files.length) return;
    const request = ++revision;
    try {
      const result = await compare(canvas,file.files[0]);
      if (request === revision) status.textContent = result;
    } catch {
      status.textContent = "그림을 열 수 없습니다.";
    } finally {
      file.value = "";
    }
  };
  canvas.addEventListener("webglcontextlost", e => { e.preventDefault(); stop(); note.textContent = "그래픽 장치를 기다리는 중"; });
  canvas.addEventListener("webglcontextrestored", init);
  init();
}
