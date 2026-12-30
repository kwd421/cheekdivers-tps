// A pad is a rigid rectangle in metres, w and d its half spans. First the
// plan grades cell centres. After erosion, smoothing and sampling, set the
// exact slab and threshold levels on the metre vertices used by the raid.
import { clamp, smoothstep } from "./util.js";
import { FLOOR, STAMP_CELL, visitParts } from "./stamps.js";

// An unpaved approach may use a little more of the original grade budget
// between the last slab and a sill. 3 m up in 8 m, at most.
const SOIL = .30, APPROACH = 3/8;

// Only open ground can carry a grade. A line of touching pads consumes
// the entire run, even if the first and last rectangles are far apart.
function gains(pads,grade) {
  const gaps=pads.map(a=>pads.map(b=>grade*Math.hypot(
    Math.max(0,Math.abs(a.x-b.x)-a.w-b.w),Math.max(0,Math.abs(a.y-b.y)-a.d-b.d)
  )));
  for(let k=0;k<pads.length;k++) for(const row of gaps)
    for(let j=0;j<row.length;j++) row[j]=Math.min(row[j],row[k]+gaps[k][j]);
  return gaps;
}

// Choose one level per connected court. Weight rooms and runs by area,
// with the central machine floor fixed. Split the cut and fill between
// neighbours, so a reflected or rotated plan gives the same result.
function levelCourts(pads,gaps) {
  const levels=gaps.map(row=>{
    let sum=0,area=0;
    for(let j=0;j<row.length;j++) if(row[j]===0) {
      const p=pads[j], a=p.w*p.d;
      sum+=a*p.h; area+=a;
    }
    const h=sum/area;
    return pads[0].fixed ? clamp(h,pads[0].h-row[0],pads[0].h+row[0]) : h;
  });
  // Both envelopes respect the available run, hence so does their mean.
  for(let i=0;i<pads.length;i++){
    let upper=Infinity, lower=-Infinity;
    for(let j=0;j<pads.length;j++) {
      lower=Math.max(lower,levels[j]-gaps[i][j]);
      upper=Math.min(upper,levels[j]+gaps[i][j]);
    }
    pads[i].h=(upper+lower)/2;
  }
}

// Clamp only the soil that needs cutting or filling, keeping the
// original grade of the unpaved approaches elsewhere.
export function gradePads(ground,width,rows,pads,finished=false) {
  const grade=finished ? APPROACH : SOIL, offset=finished ? 0 : .5;
  const gaps=gains(pads,grade);
  if(finished) levelCourts(pads,gaps);
  // On the original terrain plan, hold the first floor fixed and fit
  // the other foundations in plan order.
  else for(let i=1;i<pads.length;i++) for(let j=0;j<i;j++) {
    const h=pads[j].h, gain=gaps[i][j];
    pads[i].h=clamp(pads[i].h,h-gain,h+gain);
  }
  const reach=finished ? 7 : 13;
  // Only displace soil by the actual cut or fill. A level shed beside
  // a cliff must never pull the surrounding hillside up to its sill.
  if(finished) for(const pad of pads) {
    const {x,y,w,d,h}=pad;
    let delta=0;
    for(let j=y-d;j<=y+d;j++) for(let i=x-w;i<=x+w;i++)
      delta=Math.max(delta,Math.abs(ground[j*width+i]-h));
    pad.adjust=delta;
  }
  for(const {x,y,w,d,h,adjust} of pads) {
    const left=Math.max(0,Math.floor(x-w-reach)), right=Math.min(width,x+w+reach);
    for(let j=Math.max(0,Math.floor(y-d-reach));j<Math.min(rows,y+d+reach);j++) {
      const v=Math.max(0,Math.abs(j+offset-y)-d);
      for(let i=left;i<right;i++) {
        const u=Math.max(0,Math.abs(i+offset-x)-w), distance=Math.sqrt(u*u+v*v), r=grade*distance;
        const k=j*width+i;
        const target=clamp(ground[k],h-r,h+r);
        // Fade back to the old bank before reaching a neighbouring post.
        if(finished && distance>0){
          const amount=adjust*(1-smoothstep(1,reach,distance));
          ground[k]=clamp(target,ground[k]-amount,ground[k]+amount);
        } else ground[k]=target;
      }
    }
  }
}

// A flat apron can raise the edge of an existing ramp. Blend the
// unpaved run up to that edge so the van's nose cannot dig into the
// opposite slope. The gate's sill and every slab vertex stay fixed.
function gradeLanes(f,s,pads) {
  const stride=f.cols, ground=f.heights, local=new Set();
  for(const lane of s.lanes) for(let n=1;n<lane.length;n++) {
    const [x,z]=lane[n-1], [u,v]=lane[n], steps=Math.ceil(Math.hypot(x-u,z-v));
    for(let i=0;i<=steps;i++) {
      const a=Math.round(x+(u-x)*i/steps)+s.x0+s.w;
      const b=Math.round(z+(v-z)*i/steps)+s.y0+s.h;
      for(let j=-3;j<=3;j++) for(let k=-3;k<=3;k++) local.add((b+j)*stride+a+k);
    }
  }
  for(const {x,y,w,d} of pads) for(let j=y-d;j<=y+d;j++)
    for(let i=x-w;i<=x+w;i++) local.delete(j*stride+i);
  const scratch=new Float32Array(local.size);
  for(let pass=0;pass<6;pass++){
    let i=0;
    for(const k of local) {
      // The wheelbase crosses a sag before the suspension can follow it.
      // Fill the lowest section between the two tyre contacts first.
      scratch[i++]=pass===0 ? Math.min(ground[k-3*stride],ground[k+3*stride]) :
        (ground[k]*2+ground[k-1]+ground[k+1]+ground[k-stride]+ground[k+stride])/6;
    }
    i=0;
    for(const k of local) ground[k]=Math.max(ground[k],scratch[i++]);
  }
}

// Where a loaded truck has to turn immediately outside a gate, a
// natural bank can drop an entire floor within a wheelbase. Continue the
// approach gradient through the turning space. Taper into the old hillside.
function truckTurn(f,s) {
  const front=s.lanes?.find(([[,dz]])=>dz===s.h);
  if (!front) return;
  const [x,z]=front[0], cx=s.x0+s.w+x, cz=s.y0+s.h+z;
  const h=f.heights[cz*f.cols+cx];
  for(let dz=1;dz<28;dz++) for(let dx=-17;dx<=17;dx++) {
    const i=cx+dx,j=cz+dz;
    if(i<0 || i>=f.cols || j>=f.rows) continue;
    const k=j*f.cols+i, y=f.heights[k];
    const slope=.2*dz, across=Math.abs(dx);
    const amount=(1-smoothstep(5,18,across))*(1-smoothstep(13,28,dz))*
      (1-smoothstep(3,9,across)*(1-smoothstep(0,6,dz)));
    f.heights[k]=y+(clamp(y,h-slope,h+slope)-y)*amount;
  }
}

export function paveSite(f,s,grid,site) {
  const pads=[];
  const place=(x,y,w,d)=>pads.push({x,y,w,d,h:f.heights[y*f.cols+x]});
  if (s.keep || s.shelf) {
    const x=s.x0+s.w,y=s.y0+s.h;
    // Keep the core aisles horizontal. Include the outermost vertices
    // under each machine or roof, without levelling the whole precinct.
    place(x,y,13,10);
    pads[0].fixed=true;
    for (const [,dx,dz,w,d] of site?.blocks ?? []) {
      const a=x+dx,b=y+dz+(site.offsetZ??0);
      const x0=Math.floor(a-w/2),x1=Math.ceil(a+w/2),y0=Math.floor(b-d/2),y1=Math.ceil(b+d/2);
      pads.push({x:(x0+x1)/2,y:(y0+y1)/2,w:(x1-x0)/2,d:(y1-y0)/2,h:pads[0].h});
    }
  }
  visitParts(s,(ch,i,j,w,d)=>{
    // Wire, low cover and retaining walls follow the bank. The jambs,
    // load racks and wheel scale all have solid, horizontal foundations.
    if ("=#JScs".includes(ch)) return;
    place(s.x0+i*STAMP_CELL+w,s.y0+j*STAMP_CELL+d,w,d);
  });
  // Solve per run, not per tile. Grid rows include each job's extra
  // cargo apron and have already been mirrored and turned.
  for(let j=0;j<s.h;j++) for(let i=0;i<s.w;i++) {
    if(grid[j][i]!=="+") continue;
    const start=i;
    while(grid[j][i+1]==="+") i++;
    const w=i+1-start;
    place(s.x0+start*STAMP_CELL+w,s.y0+j*STAMP_CELL+1,w,1);
  }
  gradePads(f.heights,f.cols,f.rows,pads,true);
  // Across a single open lane, connect opposite slab edges directly.
  // Otherwise even two equal pads can leave a V-shaped rut in the middle.
  for(let j=0;j<s.h;j++) for(let i=0;i<s.w;i++) {
    if(!FLOOR.has(grid[j][i]) || grid[j][i]==="+") continue;
    const northSouth=grid[j-1]?.[i]==="+" && grid[j+1]?.[i]==="+";
    if(!northSouth && !(grid[j][i-1]==="+" && grid[j][i+1]==="+")) continue;
    const across=northSouth?1:f.cols, along=northSouth?f.cols:1;
    const centre=(s.y0+j*STAMP_CELL+1)*f.cols+s.x0+i*STAMP_CELL+1;
    for(let u=-1;u<=1;u++){
      const k=centre+u*across;
      f.heights[k]=(f.heights[k-along]+f.heights[k+along])*.5;
    }
  }
  if(s.lanes) gradeLanes(f,s,pads);
  if(site?.branch && s.keep) truckTurn(f,s);
}
