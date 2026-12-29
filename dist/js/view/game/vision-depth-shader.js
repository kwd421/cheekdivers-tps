// GLSL for reading the world-aligned sight depth cube from the polar mask.
export const VISION_DEPTH_SIZE = 512;

export const VISION_DEPTH_SHADER = `
uniform samplerCube viewDepthCube;
uniform vec3 viewEye;
uniform float viewDepthFar;
float viewUnpack(vec4 rgba){return dot(rgba,vec4(255.0/256.0,255.0/65536.0,255.0/16777216.0,1.0/16777216.0));}
vec2 viewCompare(float depth,float receiver,vec3 ray){
 float shade=smoothstep(depth+.065,depth+.16,receiver);
 // Keep the occluded fraction and its weighted inverse horizontal depth.
 // Parallax is linear in inverse depth, so coverage weights carry through both filters.
 return vec2(shade,shade/max(depth*length(ray.xz),.5));
}
float viewReceiver(vec3 ray,vec3 normal,float plane,float fallback){
 float divisor=dot(ray,normal);
 // At eye-height or a floor-height discontinuity, adjacent texels can intersect
 // the extrapolated tangent plane metres beyond the actual visible point.
 // Never let that extrapolation turn a wall behind a receiver into a blocker.
 if(abs(divisor)<.025)return fallback;
 float distance=plane/divisor;
 float limit=.06+fallback*.005;
 return distance>.0 && abs(distance-fallback)<=limit?distance:fallback;
}
vec3 viewCubeTexel(vec3 direction){
 vec3 a=abs(direction);
 float major=max(a.x,max(a.y,a.z));
 vec3 q=direction/major;
 vec3 snapped=clamp((floor((q*.5+.5)*${VISION_DEPTH_SIZE}.)+.5)/${VISION_DEPTH_SIZE}.*2.-1.,vec3(-1.+1./${VISION_DEPTH_SIZE}.),vec3(1.-1./${VISION_DEPTH_SIZE}.));
 if(a.x>=a.y && a.x>=a.z)snapped.x=sign(q.x);
 else if(a.y>=a.z)snapped.y=sign(q.y);
 else snapped.z=sign(q.z);
 return normalize(snapped);
}
vec2 viewCubeTap(vec3 direction,vec3 normal,float plane,float distance){
 vec3 ray=viewCubeTexel(direction);
 float receiver=viewReceiver(ray,normal,plane,distance);
 float depth=viewUnpack(textureCube(viewDepthCube,ray))*viewDepthFar;
 return viewCompare(depth,receiver,ray);
}
vec2 viewOcclusion(vec3 world,vec3 normal){
 vec3 delta=world-viewEye;
 float distance=length(delta);
 if(distance<.1 || distance>=viewDepthFar)return vec2(0.);
 float plane=dot(delta,normal);
 vec3 absolute=abs(delta);
 int face=absolute.x>=absolute.y && absolute.x>=absolute.z?0:(absolute.y>=absolute.z?1:2);
 float major=max(absolute.x,max(absolute.y,absolute.z));
 vec3 q=delta/major;
 vec2 minor=face==0?q.yz:(face==1?q.xz:q.xy);
 vec2 pixel=(minor*.5+.5)*${VISION_DEPTH_SIZE}.-.5;
 vec2 cell=floor(pixel),fraction=fract(pixel);
 vec2 shade=vec2(0.);
 for(int y=0;y<2;y++)for(int x=0;x<2;x++){
  vec2 sampleMinor=(cell+vec2(float(x),float(y))+.5)/${VISION_DEPTH_SIZE}.*2.-1.;
  vec3 ray=face==0?vec3(sign(q.x),sampleMinor.x,sampleMinor.y):(face==1?vec3(sampleMinor.x,sign(q.y),sampleMinor.y):vec3(sampleMinor.x,sampleMinor.y,sign(q.z)));
  float weight=(x==0?1.-fraction.x:fraction.x)*(y==0?1.-fraction.y:fraction.y);
  shade+=viewCubeTap(ray,normal,plane,distance)*weight;
 }
 return shade;
}
`;
