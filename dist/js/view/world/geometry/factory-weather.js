import { TextureLoader, RepeatWrapping } from "three";
import { MEDIA } from "../../../content/fx/warp-media.js";

// Sampled from the ELF room, shop and transit backgrounds (1, 2, 8, 9)
// and the field barrier canvas. Packed finishes share these swatches.
export const YARD = {
  PINE:"#1f514d", JADE:"#3e8682", CLAY:"#b75c3f", STONE:"#a39b84",
  FLAX:"#ebbc60", OLIVE:"#869461", CANVAS:"#58798a", PLUM:"#b9646b", CREAM:"#f8dab6",
};

// The gate and stationary machinery share the same four ambientCG metal
// samples. Linear grain in the WebP, tangent XY / roughness / metal in RGBA.
let plates;
export function metalPlates() {
  if (!plates) {
    const loader=new TextureLoader();
    const surface=loader.load(MEDIA.gateSurface), grain=loader.load(MEDIA.gateGrain);
    surface.anisotropy=grain.anisotropy=4;
    surface.userData.shared=grain.userData.shared=true;
    const siding=loader.load(MEDIA.yardSheet);
    siding.wrapS=RepeatWrapping;
    siding.anisotropy=4;
    siding.userData.shared=true;
    plates={surface,grain,siding};
  }
  return plates;
}

// Retain distances to folded sheet edges in metres. The UV band above 96
// carries the two local distances, finish and relative height. This survives
// paint batching and rigid animation without another attribute or pass.
export function foldedFace(uv,i,geo,finish,height,corner) {
  const n=geo.attributes.normal, {width,depth:d,height:h}=geo.parameters;
  const w=Math.abs(n.getX(corner))>.5 ? d : width;
  const v=Math.abs(n.getY(corner))>.5 ? d : h;
  const x=(uv.getX(i)-.5)*Math.min(w,32), y=(uv.getY(i)-.5)*Math.min(v,32);
  uv.setXY(i,96+finish*8+.5+.026*x,Math.round(256*height)+.5+.026*y);
}
export const FOLDED_FACE = `
      if (uv.x>=96.) {
        vMapUv = vec2((floor(uv.x)-96.)*.125,floor(uv.y)/256.);
        vec2 offset = (fract(uv)-.5)/.026;
        vBay = vec4(offset,-3.-abs(offset.x),abs(offset.y));
      } else if (uv.x>=86.) {
        vMapUv=vec2(2.,(fract(uv.y)-.015)/.47);
        vBay.z=-.375;
      } else if (uv.x>=80.) {
        // Original asset UVs. The grain follows a rotating or carried log.
        vMapUv = vec2(.625,1.);
        float bay=floor(uv.x)-79.;
        vBay = vec4((fract(uv)-.015)/.47,0.,bay+(bay==4. && uv.y>1. ? .375 : 0.));
      } else`;

export const BASE_WEAR = `
        } else if (finish < 1.5) {
          // Dark, broken tide line at the foot, larger chalky flecks in
          // the concrete and a quieter grain in the gloss of the paint.
          weather = (1.-smoothstep(.03,.34,vMapUv.y)) * (.36 + patina.y);
          // A large batch can include an 18 m mast and a small desk.
          // Limit damp to the first metre instead of the height of the mast.
          weather *= .16+.84*(1.-smoothstep(.13,1.28,vPlant.w));
          float chips = smoothstep(.70,.83,patina.x + .16*(patina.y-.5));
          diffuseColor.rgb *= 1. - vec3(.19,.24,.26)*weather;
          if (finish < .5) {
            diffuseColor.rgb *= animeRealism ? .94+.14*patina.y-.046*chips : .83+.34*patina.y-(.14+.25*weather)*chips;
            if (finish < 0.) {
              float edge = fract(vMapUv.x*1.42)-.5;
              float aa = fwidth(vMapUv.x);
              float rib = 1.-smoothstep(.016,.037+aa,abs(edge));
              diffuseColor.rgb *= 1.+(.16*sign(edge)-.128)*rib*(1.-smoothstep(.05,.3,aa));
            } else if (finish < .125 && !animeRealism) {
              float panel = .68*u + .042*patina.x;
              float gap = fract(panel+.5)-.5;
              float aa = fwidth(panel);
              float seam = 1.-smoothstep(.003,.008+aa,abs(gap));
              diffuseColor.rgb *= 1. + (.17*sign(gap)-.12)*seam*(1.-smoothstep(.01,.04,aa));
            }
          } else diffuseColor.rgb *= .94 + .12*patina.y - (.045 + .22*weather)*chips;
        } else if (finish > 3.5) {
          float stripe = (u + .67 * vPlant.y) * 2.7;
          float aa = min(.5, fwidth(stripe));
          float tape = smoothstep(.25-aa*.5, .25+aa*.5+.002, abs(fract(stripe)-.5));
          diffuseColor.rgb = mix(vec3(.035,.042,.054), diffuseColor.rgb, tape);
        }
`;

// Ridges polished by handling, rust blooms beneath the upper seam and
// capillary dirt at lower edges. Do not project these over a window,
// indicator, dial, or the interior's textiles.
export const PLANT_WEAR = `
          if (finish == .625 && vBay.w>4.5) {
            // Poly Haven pressings. The folds follow authored UVs over
            // the eaves, but oxide and rain vary across the whole yard.
            bool fine = vBay.w>5.5;
            vec2 tex = vec2(vBay.x * (fine ? 12./2.7 : 6.), (fine ? .523 : .023) + .454*vBay.y);
            vec4 skin = texture2D(plantSiding,tex);
            float edge = min(vBay.y,1.-vBay.y);
            float damp = 1.-smoothstep(.0,.21,edge);
            float rim = 1.-smoothstep(.006,.036+fwidth(edge),edge);
            float close = 1.-smoothstep(.013,.062,fwidth(tex.x));
            // Water follows the pressing, even on a rotated or vaulted
            // roof. Vary the run length in both directions; diagonal noise
            // from a single world projection reads like painted stripes.
            vec2 fall = vec2(vBay.x*6.71,vBay.y*.16);
            vec4 sweep = texture2D(map,fall+.097*vPlant.xz+.058*patina.gr);
            vec2 drift = vec2(vPlant.x+.37*vPlant.y,vPlant.z-.52*vPlant.y);
            vec4 chalk = texture2D(map,.118*drift+.114*sweep.gr);
            float streak = smoothstep(.46,.84,sweep.g+.122*chalk.r);
            float oxide = smoothstep(.578,.804,.67*chalk.r+.31*sweep.g+.17*damp);
            float stain = (.104+.679*damp)*streak;
            // Rubber washers on alternate folds darken the leading edge.
            vec2 seat = vec2(fract(vBay.x*30.)-.5,edge*4.-.213);
            float aa = max(.006,fwidth(seat.x));
            float ring = (1.-smoothstep(.027,.04+aa,length(seat)))*(1.-smoothstep(.016,.136,aa));
            diffuseColor.rgb *= 1.+(.97*(skin.b-.5)+.24*(sweep.r-.5))*(.32+.68*close)-.41*stain-.24*rim;
            diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.259,.09,.04),oxide*(.31+.58*rim)*close);
            diffuseColor.rgb *= 1.-.61*ring;
            slope += seat*ring*13.;
            slope += (skin.xy-.5)*vec2(.85,.41)*close;
            toonR = clamp(.33+.67*skin.a+.147*stain,.48,.94);
            toonM = .061+.18*rim;
          } else if (finish == .625 && vBay.w>3.5) {
            vec2 thread = vBay.xy*vec2(334.,97.);
            vec2 weave = sin(6.28318*thread)*(1.-smoothstep(vec2(.1),vec2(.5),fwidth(thread)));
            float edge = min(vBay.y,1.-vBay.y);
            float stitch = abs(fract(vBay.x*95.)-.5);
            float seam = (1.-smoothstep(.002,.008+fwidth(edge),abs(edge-.044)))*(1.-smoothstep(.263,.417,stitch));
            diffuseColor.rgb *= 1.+.046*(weave.x+weave.y)-.346*seam;
            slope += weave*.016;
            if (vBay.w>4.25) {
              // Folded, waxed side flaps collect grime along the hem.
              // Fine turn-in seam above the coarse double stitching.
              float lip = 1.-smoothstep(.017,.072,edge);
              vec4 oil = texture2D(map,vec2(vBay.x*2.311,vBay.y*.29)+vPlant.xz*.174);
              float wash = smoothstep(.48,.87,.56*patina.r+.54*oil.g);
              float threadLine = 1.-smoothstep(.003,.009+fwidth(edge),abs(edge-.083));
              diffuseColor.rgb *= 1.+.53*(oil.r-.5)-.44*lip-.31*wash-.244*threadLine;
              diffuseColor.rgb += (.016+.041*lip)*wash;
              slope += (oil.ba-.5)*.126;
              toonM = .008;
              toonR = .862;
            }
          } else if (finish == .625 && vBay.w>0. && dot(vViewPosition,vViewPosition)<2500.) {
            vec2 face = vBay.w>2.5 ? vBay.yx : vBay.xy;
            bool bark = vBay.w<1.5, end = !bark && vBay.w<2.5;
            vec4 split = texture2D(map,face*vec2(bark ? 5.7 : 2.31,end ? 2.35 : .962));
            vec2 knot = (face-vec2(.497,.399))*vec2(1.,2.51);
            float eye = exp(-94.*dot(knot,knot));
            float grain = end ? length((face-vec2(.446,.52))*vec2(1.,.91))*18. + split.g*.292 :
              (face.x + .014*sin(7.4*face.y+face.x*5.) + .037*eye)*(bark ? 19. : 8.) + split.g*(bark ? 1.36 : .41);
            float aa = fwidth(grain);
            float close = 1.-smoothstep(.19,.87,aa);
            float line = abs(fract(grain)-.5);
            float dark = 1.-smoothstep(.023,.092+aa,line);
            float ridge = smoothstep(.23,.46,line);
            float cut = (bark ? .26+.56*split.r : .34)*dark;
            if (!end) cut += .331*eye*eye;
            diffuseColor.rgb *= 1.+(.42*(split.g-.5)+.173*ridge-cut)*close;
            slope += vec2(.31,.036)*(split.ba-.5)*close;
            if (end) diffuseColor.rgb *= 1.-.28*smoothstep(.413,.491,length(face-.5));
          } else if (finish < 1.5 && finish != .625 && dot(vViewPosition,vViewPosition)<3600.) {
            bool folded = vBay.z < -2.5;
            vec2 p = folded ? vBay.xy : abs(n.y)>.74 ? vPlant.xz
              : vec2(abs(n.x)>.7 ? vPlant.z : vPlant.x,vPlant.w);
            vec2 gap = folded ? vec2(-3.-vBay.z,vBay.w)-abs(p) :
              vBay.z>0. ? vBay.zw-abs(vBay.xy) : vec2(.42);
            float dist = min(gap.x,gap.y);
            float scale = max(fwidth(p.x),fwidth(p.y));
            float close = 1.-smoothstep(.019,.112,scale);
            float vertical = 1.-smoothstep(.32,.86,abs(n.y));
            if (finish < .5) {
              // Rough mortar and rain channels. Keep bare concrete quiet
              // away from the foot, lintel and leading edges of the bay.
              vec4 drip = texture2D(map,p*mix(vec2(.624),vec2(1.43,.194),vertical));
              float grime = smoothstep(.52,.85,drip.g+.25*patina.r);
              float edge = 1.-smoothstep(.071,.472,dist);
              float moss = grime*max(.758*weather,.56*edge)*close*(.11+.89*vertical);
              diffuseColor.rgb *= 1.-vec3(.39,.32,.52)*moss;
              toonR -= .26*moss;
              slope += (drip.ba-.5)*.045*close;
            } else {
              vec2 region = structural ? vec2(.5,0.) : finish>1.17 ? vec2(0.,.5)
                : accent ? vec2(0.) : vec2(.5);
              // Triangle repeat tapers the brush direction on each return,
              // with the same inset used on the gate's circular islands.
              vec2 tile = region+.03+.44*abs(fract(p*vec2(.32,.47)+.25)*2.-1.);
              vec4 plate = texture2D(plantSurface,tile);
              float shade = texture2D(plantGrain,tile).r-.776;
              float edge = 1.-smoothstep(.002,.018+scale,dist);
              float tip = smoothstep(.566,.773,.33*patina.r+.69*patina.g+.34*edge-1.53*shade);
              float exposed = tip*edge*close;
              vec2 verticalUV = vec2(abs(n.x)>.7 ? vPlant.z : vPlant.x,vPlant.w);
              float rain = texture2D(map,verticalUV*vec2(1.36,.297)+.051*patina.r).g;
              float bleed = smoothstep(.57,.82,rain*.68+.52*patina.r);
              float stain = bleed*(.424*weather+.32*exp(-9.*dist))*close*(.21+.79*vertical);
              vec3 oxide = vec3(.263,.085,.035)*(.79+shade);
              diffuseColor.rgb *= 1.+clamp(2.19*shade,-.31,.27)*close;
              diffuseColor.rgb = mix(diffuseColor.rgb,oxide,.337*stain);
              diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.42,.39,.302),.53*exposed);
              toonM = mix(toonM,plate.a,.16+.61*exposed);
              toonR = clamp(toonR+.62*(plate.b-(region.x>.1 && region.y>.1 ? .646 : .409))+
                .32*stain-.145*exposed,.16,.9);
              slope += (plate.xy-.502)*close*1.52;
              if (folded) slope += (1.-smoothstep(vec2(.0),vec2(.01+scale),gap))*.32*sign(p)*close;
            }
          }`;
