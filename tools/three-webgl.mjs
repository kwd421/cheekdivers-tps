import { readFile } from "node:fs/promises";
import { dirname } from "node:path";

// Three r187's bundled WebGL backend. Keep the dependency untouched on disk
// and fail on an upstream layout change so these edits can be reviewed.
function replace(source, match, replacement) {
  if (!source.includes(match) || source.indexOf(match) !== source.lastIndexOf(match))
    throw new Error("Unexpected Three WebGL source: " + match);
  return source.replace(match, replacement);
}

function reuseUniformStorage(source) {
  source = replace(source, "if ( firstElem <= 0 || firstElem > 0 ) return array;",
    'if ( typeof firstElem === "number" ) return array;');
  const start = source.indexOf("function setValueV3f( gl, v ) {");
  const end = source.indexOf("function setValueV4f( gl, v ) {", start);
  if (start < 0 || end < 0) throw new Error("Missing Three vec3 uniform setter");
  // Keep exact inputs for Three's cache checks and round only the upload,
  // as WebGL's scalar float overload did.
  source = source.slice(0, start) + `const uniformVec3 = new Float32Array( 3 );
function setValueV3f( gl, v ) {
	const cache = this.cache;
	if ( v.x !== undefined || v.r !== undefined ) {
		const vector = v.x !== undefined;
		const x = vector ? v.x : v.r, y = vector ? v.y : v.g, z = vector ? v.z : v.b;
		if ( cache[ 0 ] === x && cache[ 1 ] === y && cache[ 2 ] === z ) return;
		uniformVec3[ 0 ] = cache[ 0 ] = x;
		uniformVec3[ 1 ] = cache[ 1 ] = y;
		uniformVec3[ 2 ] = cache[ 2 ] = z;
		gl.uniform3fv( this.addr, uniformVec3 );
	} else {
		if ( arraysEqual( cache, v ) ) return;
		gl.uniform3fv( this.addr, v );
		copyArray( cache, v );
	}
}

` + source.slice(end);
  for (const [dimension, count] of [[2, 4], [3, 9], [4, 16]]) {
    const setter = "function setValueM" + dimension + "( gl, v ) {";
    const start = source.indexOf(setter), end = source.indexOf("\n}\n", start);
    if (start < 0 || end < 0) throw new Error("Missing Three matrix uniform setter");
    const array = "mat" + dimension + "array";
    const old = source.slice(start, end);
    // Comparing elements through Three's generic arraysEqual can turn
    // every Matrix4 into a HOLEY array on V8 (see headless/perf-pose).
    // Keep the full-precision cache separate from the Float32 upload.
    const update = `let dirty = false;
		for ( let i = 0; i < ${count}; i++ ) {
			const v = elements[ i ];
			if ( cache[ i ] !== v ) {
				dirty = true;
				cache[ i ] = v;
			}
			${array}[ i ] = v;
		}
		if ( ! dirty ) return;`;
    let updated = replace(old, "if ( arraysEqual( cache, elements ) ) return;", update);
    updated = replace(updated, array + ".set( elements );", "");
    updated = replace(updated, "copyArray( cache, elements );", "");
    source = source.slice(0, start) + updated + source.slice(end);
  }
  return source;
}

function splitShadowMaterials(source) {
  // A shadow draw changes the shader for each geometry family. Giving each
  // family its own default material lets Three keep the selected program.
  // Each morph count has the same eight families and three sides. Warmup
  // draws the extra variants present in this raid before the seal opens.
  source = replace(source, "_depthMaterial = new MeshDepthMaterial(),",
    "_depthMaterials = Array.from( { length: 24 }, () => new MeshDepthMaterial() ),");
  source = replace(source, "result = ( light.isPointLight === true ) ? _distanceMaterial : _depthMaterial;", `
			const geometryKind = object.isSkinnedMesh ? 1 : object.isInstancedMesh ?
				( object.morphTexture !== null ? 4 : 2 ) + Number( object.instanceColor !== null ) :
				object.isBatchedMesh ? 6 + Number( object._colorsTexture !== null ) : 0;
			const side = material.shadowSide !== null ? material.shadowSide :
				type === VSMShadowMap ? material.side : shadowSide[ material.side ];
			const depthKey = 3 * geometryKind + side + 24 * ( object.morphTargetInfluences?.length || 0 );
			result = light.isPointLight === true ? _distanceMaterial : ( _depthMaterials[ depthKey ] ??= new MeshDepthMaterial() );`);
  return source;
}

function screenProgramTargets(source) {
  // A target flagged screenPrograms is drawn with the canvas's programs: the
  // screen's tone mapping and output colour space stay in the program key. The
  // frame target (engine/core/frame-passes.js) so holds the final display
  // colours, the ground projections' depth capture does not switch the same
  // materials' program twice a frame, and the warm-ups' scratch targets link
  // the canvas's programs.
  source = replace(source, "const colorSpace = ( _currentRenderTarget === null ) ? _this.outputColorSpace :",
    "const colorSpace = ( _currentRenderTarget === null || _currentRenderTarget.screenPrograms === true ) ? _this.outputColorSpace :");
  source = replace(source, "if ( _currentRenderTarget === null || _currentRenderTarget.isXRRenderTarget === true ) {",
    "if ( _currentRenderTarget === null || _currentRenderTarget.isXRRenderTarget === true || _currentRenderTarget.screenPrograms === true ) {");
  source = replace(source, "outputColorSpace: ( currentRenderTarget === null ) ? renderer.outputColorSpace :",
    "outputColorSpace: ( currentRenderTarget === null || currentRenderTarget.screenPrograms === true ) ? renderer.outputColorSpace :");
  source = replace(source, "if ( currentRenderTarget === null || currentRenderTarget.isXRRenderTarget === true ) {",
    "if ( currentRenderTarget === null || currentRenderTarget.isXRRenderTarget === true || currentRenderTarget.screenPrograms === true ) {");
  return source;
}

function screenUnlitColors(source) {
  // The same flag for the unlit colours three converts per target (fog,
  // clear colour): a target drawn as the screen (the frame target,
  // engine/core/frame-passes.js) gets them in the output colour space, as the
  // canvas does, not in the linear working space.
  const line = "const currentRenderTarget = renderer.getRenderTarget();" + "\n\n\t" + "if ( currentRenderTarget === null";
  return replace(source, line + " ) {", line + " || currentRenderTarget.screenPrograms === true ) {");
}

function twoSidedTransparency(source) {
  // A transparent double-sided material draws back faces, then front faces.
  // Three switches material.side and flags needsUpdate for each half, so every
  // such draw re-resolves its program twice and alternates two programs
  // (Allet's visor: 2 program switches and 2 getProgram per visor a frame).
  // Its DOUBLE_SIDED program already shades each face by gl_FrontFacing, so
  // keep that one program and pick the half with the cull face instead. Maps
  // whose uniforms Three negates for BackSide (bump, normal) and custom
  // shaders keep the stock path.
  source = replace(source, "\tlet currentCullFace = null;",
    "\tlet currentCullFace = null;\n\tlet currentTwoSidePass = CullFaceNone;");
  source = replace(source, `		material.side === DoubleSide
			? disable( gl.CULL_FACE )
			: enable( gl.CULL_FACE );`, `		const cullPass = material.side === DoubleSide ? currentTwoSidePass : CullFaceBack;
		if ( cullPass === CullFaceNone ) disable( gl.CULL_FACE );
		else setCullFace( cullPass );`);
  source = replace(source, "\t\tsetCullFace: setCullFace,",
    "\t\tsetCullFace: setCullFace,\n\t\tsetTwoSidePass: function ( face ) { currentTwoSidePass = face; },");
  const oneProgram = "material.isShaderMaterial !== true && ! material.bumpMap && ! material.normalMap && ! material.clearcoatNormalMap";
  source = replace(source, `			if ( material.transparent === true && material.side === DoubleSide && material.forceSinglePass === false ) {

				material.side = BackSide;
				material.needsUpdate = true;
				getProgram( material, scene, object );`, `			if ( material.transparent === true && material.side === DoubleSide && material.forceSinglePass === false && ${oneProgram} ) {

				getProgram( material, scene, object );

			} else if ( material.transparent === true && material.side === DoubleSide && material.forceSinglePass === false ) {

				material.side = BackSide;
				material.needsUpdate = true;
				getProgram( material, scene, object );`);
  return replace(source, `			if ( material.transparent === true && material.side === DoubleSide && material.forceSinglePass === false ) {

				material.side = BackSide;
				material.needsUpdate = true;
				_this.renderBufferDirect( camera, scene, geometry, material, object, group );`, `			if ( material.transparent === true && material.side === DoubleSide && material.forceSinglePass === false && ${oneProgram} ) {

				try {

					state.setTwoSidePass( CullFaceFront );
					_this.renderBufferDirect( camera, scene, geometry, material, object, group );
					state.setTwoSidePass( CullFaceBack );
					_this.renderBufferDirect( camera, scene, geometry, material, object, group );

				} finally {

					state.setTwoSidePass( CullFaceNone );

				}

			} else if ( material.transparent === true && material.side === DoubleSide && material.forceSinglePass === false ) {

				material.side = BackSide;
				material.needsUpdate = true;
				_this.renderBufferDirect( camera, scene, geometry, material, object, group );`);
}

// One slot both three files and the engine's creation seal
// (engine/render/creation-seal.js) share: three calls it as each Object3D,
// Material, BufferGeometry, Texture and shader program is made.
const CREATION_WATCH = "const CreationWatch = globalThis.__threeCreationWatch ||= { onCreate: null };\n";
const created = kind => ` if ( CreationWatch.onCreate !== null ) CreationWatch.onCreate( '${kind}', this );`;

function watchCoreCreation(source) {
  for (const [counter, kind] of [["_textureId", "Texture"], ["_object3DId", "Object3D"], ["_id$1", "BufferGeometry"], ["_materialId", "Material"]]) {
    const line = `Object.defineProperty( this, 'id', { value: ${counter} ++ } );`;
    source = replace(source, line, line + created(kind));
  }
  return CREATION_WATCH + source;
}

function programFallback(source) {
  // A program the driver is still linking (KHR_parallel_shader_compile) is
  // not waited on while renderer.programFallback is set: the draw uses the
  // material it returns (an already linked stand-in) or is skipped (null),
  // and the real program is used from the first frame it is ready. Godot's
  // ubershader fallback; three alone blocks on the link at first use.
  source = replace(source, "this.id = programIdCount ++;", "this.id = programIdCount ++;" + created("Program"));
  source = replace(source, "\t\t\tconst program = setProgram( camera, scene, geometry, material, object );\n",
    "\t\t\tconst program = setProgram( camera, scene, geometry, material, object );\n\n\t\t\tif ( program === null ) return;\n");
  source = replace(source, "\t\t\tlet refreshProgram = false;\n\t\t\tlet refreshMaterial = false;", `\t\t\tif ( _this.programFallback && program.isReady() === false ) {

				const fallback = _this.programFallback( material, object );
				if ( fallback === null || fallback === material ) return null;
				_currentMaterialId = - 1;
				return setProgram( camera, scene, geometry, fallback, object );

			}

			let refreshProgram = false;
			let refreshMaterial = false;`);
  return CREATION_WATCH + source;
}

function watchReselect(source) {
  // Each full program re-selection (getProgram: parameters, cache key and
  // lookup, 50-100 us of CPU even with no compile) goes to
  // renderer.programReselect(material, object, lights) when set; lights is
  // true when the lights state version changed (a pass with another light
  // list). The creation seal reports a material re-selected frame after frame.
  // Output colour space or tone mapping changes take three's cached variant
  // path instead (getProgramVariant) and are not reported.
  return replace(source, "\t\t\tif ( needsProgramChange === true || needsProgramVariant === true ) {\n\n\t\t\t\tprogram = ( needsProgramVariant === true )",
    `\t\t\tif ( needsProgramChange === true && _this.programReselect ) _this.programReselect( material, object,
				materialProperties.needsLights === true && materialProperties.lightsStateVersion !== lights.state.version );

			if ( needsProgramChange === true || needsProgramVariant === true ) {

				program = ( needsProgramVariant === true )`);
}

// A streaming data texture reserves the full height at allocation. Only
// its first rows are live. Three's per-range path sends each row separately
// and accepts RGBA only. Keep a single upload for this contiguous rectangle.
function streamRows(source) {
  const upload = "state.texSubImage2D( _gl.TEXTURE_2D, 0, 0, 0, image.width, image.height, glFormat, glType, image.data );";
  return replace(source, upload, upload.replace("image.height", "texture.userData.streamRows ?? image.height"));
}

// A warmup keeps its linked program but drops the one-use material.
// Shader stages are keyed by code. Looking them up for a material should
// not retain the material and all the textures reachable via its uniforms.
// Explicit material disposal still releases its stages and programs.
function weakMaterialKeys(source) {
  source = replace(source, "this.materialCache = new Map();", "this.materialCache = new WeakMap();");
  return replace(source, "this.materialCache.clear();", "this.materialCache = new WeakMap();");
}

export const threeWebGL = {
  name: "three-webgl",
  setup(context) {
    context.onLoad({ filter: /[\\/]three[\\/]build[\\/]three\.module\.js$/ }, async ({ path }) => {
      const source = (await readFile(path, "utf8")).replace(/\r\n/g, "\n");
      // Expose Three's own VAO reset, including on context restoration.
      // Releasing thousands of meshes and programs individually otherwise
      // walks the full binding table once for every one of them.
      const init = "bindingStates = new WebGLBindingStates( _gl, attributes );";
      const module = replace(weakMaterialKeys(source), init, init + "\n\t\t\t_this.releaseVertexArrays = bindingStates.dispose;");
      return { contents: watchReselect(programFallback(twoSidedTransparency(screenProgramTargets(splitShadowMaterials(reuseUniformStorage(streamRows(module))))))), resolveDir: dirname(path), loader: "js" };
    });
    context.onLoad({ filter: /[\\/]three[\\/]build[\\/]three\.core\.js$/ }, async ({ path }) => {
      const source = (await readFile(path, "utf8")).replace(/\r\n/g, "\n");
      return { contents: watchCoreCreation(screenUnlitColors(source)), resolveDir: dirname(path), loader: "js" };
    });
  },
};
