import { FILM_GATE, FRONT_PAGES, TOOL_HINT } from "../../content/campaign/field-jobs.js";
import plates from "../../../assets/ui-art/elfriday.webp";
import { actionKey } from "../../rules/settings/settings.js";
import { toolCount, onAxis, typeKey } from "../../rules/campaign/mission-rules.js";
import { readMoveCommand } from "../../rules/game/move-command.js";
import { angleDelta, clamp } from "../../engine/lib/math/scalar.js";
import { setStyle, setText, setHidden } from "../../engine/ui/core/dom.js";

// One reusable, non-modal instrument. Only the cursor is local. Checkpoints
// and meter readings come from the host, including in a four-person session.
export class WorkControl {
  constructor() {
    const root = this.root = document.createElement("div");
    root.className = "work-control";
    root.hidden = true;
    root.innerHTML = `<header><b></b><em></em></header>
      <div class="type-desk" hidden>
        <div class="type-proof">
          <div class="type-photo"><i></i></div>
          <div class="type-press"><i></i></div>
        </div>
        <div class="type-options"><em></em><em></em><em></em><i></i></div>
      </div>
      <svg width="176" height="176" viewBox="-80 -80 160 160" aria-hidden="true">
        <circle class="work-track" r="68"/>
        <circle class="work-fill" fill="none" stroke-width="4" stroke-linecap="round" pathLength="1" r="68" transform="rotate(-90)" />
        <path class="work-guide"/><path class="work-path"/><path class="work-zone"/><path class="work-mark"/>
        <g class="work-tick"><circle r="7.8"/><circle r="2.8" fill="#2d2640" stroke="none"/></g>
      </svg><span></span><small><kbd data-action-key="interact">${actionKey("interact")}</kbd> 놓기</small>`;
    document.body.append(root);
    this.title=root.querySelector("b");
    this.count=root.querySelector("em");
    this.options=root.querySelector(".type-options");
    this.desk=this.options.parentNode;
    this.proof=this.desk.firstElementChild;
    this.roller=this.proof.lastElementChild;
    this.film=this.proof.firstElementChild.firstElementChild;
    this.gate=this.options.lastElementChild;
    this.film.style.width=(100/FILM_GATE)+"%";
    this.gate.style.width=(100*FILM_GATE)+"%";
    this.desk.style.setProperty("--plate",'url("'+plates+'")');
    this.command={};
    this.note=root.querySelector("span");
    for (const name of ["fill","guide","track","zone","tick","mark"])
      this[name]=root.querySelector(".work-"+(name==="track"?"path":name));
  }
  // A circle turns its tangent once regardless of its centre or radius.
  // Read short chords, not the position of the locked camera cursor.
  crank(input) {
    const move=input.locked && (input.lockedCounts ?? input.lockedMove);
    const {x,y}=input.pointer;
    if (this.epoch!==(input.lockEpoch ?? 0)) {
      this.epoch=input.lockEpoch ?? 0;
      this.heading=this.px=this.py=undefined;
      this.dx=this.dy=0;
    }
    this.dx+=move ? move.x : x-(this.px ?? x);
    this.dy+=move ? move.y : y-(this.py ?? y);
    this.px=x; this.py=y;
    if (this.dx*this.dx+this.dy*this.dy<16) return;
    const a=Math.atan2(this.dy,this.dx);
    const sweep=angleDelta(this.heading ?? a,a);
    this.heading=a;
    this.dx=this.dy=0;
    // The first and last partial chords lose a little arc. Allow a small
    // overdrive, but never turn on an abrupt reversal across the handle.
    if (Math.abs(sweep)<1.75) this.turn=clamp(this.turn+sweep*1.06,-.6,Math.PI);
  }
  // The host still receives the absolute handle position, never raw deltas.
  move(input,dt) {
    if (this.point.yank) return;
    const {x,z}=readMoveCommand(input,this.command);
    const p=this.point, kind=p.gesture;
    const side=x!==this.lastX ? x : 0, row=z!==this.lastZ ? z : 0;
    this.lastX=x; this.lastZ=z;
    if (kind==="wheel") {
      // Accumulate changes of detent, not the shortest route from a
      // lagging handle. W D S A may arrive before it has moved halfway.
      if (x || z) {
        this.epoch=this.heading=undefined;
        const stop=Math.atan2(z,x), delta=angleDelta(this.stop,stop);
        if (Math.abs(delta)<Math.PI-.001) {
          this.turn=clamp(this.turn+delta,-2*Math.PI,p.laps*2*Math.PI);
          this.stop=stop;
        }
      } else this.crank(input);
      const limit=dt*(this.heading===undefined ? 4.3 : 9);
      const step=clamp(this.turn,-limit,limit);
      if (!step) return;
      this.turn-=step;
      const angle=Math.atan2(this.y,this.x)+step;
      this.x=Math.cos(angle); this.y=Math.sin(angle);
    } else if (p.mast) {
      this.x=clamp(this.x+x*dt*.79,-1,1);
      this.y=clamp(this.y+z*dt*.94,-1,1);
    } else if (kind==="polish") {
      this.x=clamp(this.x+x*dt*4.3,-1,1);
      this.y=clamp(this.y+row*.55,-.55,.55);
    } else if (kind==="balance") {
      this.x=clamp(this.x+x*dt*1.15,-1,1);
    } else {
      if (p.choices && this.y<.15) this.x=clamp(this.x+side*.68,-.68,.68);
      if (p.lanes) this.x=clamp(this.x+side*.65,-.65,.65);
      this.y=clamp(this.y+z*dt*(p.choices ? 1.15 : 2.5),p.choices ? 0 : -.8,.8);
    }
    this.place();
  }
  place() {
    if (this.point.choices || this.point.direct || this.point.impression) return;
    this.tick.setAttribute("transform", `translate(${this.x*58} ${this.point.gesture==="balance"?47:this.y*58})`);
  }
  // Follow the local grip immediately, but combine it with the OTHER
  // operator's latest choice. Only the host commits a pull at its stop.
  compose(point,edition,t) {
    let page=edition;
    if (point.choices) {
      const slot=Math.floor(edition/point.place)%3;
      if (this.y<=.19*.78) this.pick=typeKey(this.x);
      else if (t>0) this.pick=slot;
      page+=(this.pick-slot)*point.place;
    }
    if (page!==this.page) {
      this.page=page;
      const row=Math.floor(page/3);
      setStyle(this.proof,"backgroundPosition",(page%3*50)+"% "+(row*100/3)+"%");
      if (point.place===3) {
        // Pan the full negative across the page's aperture. The negative,
        // gate and the press share the same three stops, including the ends.
        const crop=row*.5*(1-FILM_GATE);
        setStyle(this.film,"transform","translateX("+(-100*crop)+"%)");
        setStyle(this.gate,"transform","translateX("+(100*crop/FILM_GATE)+"%)");
      } else if (point.choices) {
        for(let j=0;j<3;j++) {
          const label=this.options.children[j];
          setText(label,FRONT_PAGES[row].titles[j]);
          label.classList.toggle("selected",j===this.pick);
        }
      }
    }
    setStyle(this.roller,"transform","translateY("+Math.round(t*1000)/10+"%)");
  }
  update(point,work,p,clock) {
    const { root,track,zone,guide,mark }=this;
    setHidden(root,!point || !!point.yank);
    if (!point) { this.point=null; return; }
    if (point.yank) {
      // Frame the hand and winch for the automatic pull, with no input overlay.
      this.point=point; this.angle=point.overviewAngle; this.pitch=point.overlook;
      this.side=1; this.rise=-.8; this.back=-.46; this.x=this.y=0;
      return;
    }
    const kind=point.gesture, count=toolCount(point);
    const amount=(p[point.motion] ?? 0)*count;
    const i=Math.min(count-1,Math.floor(amount+.000001)), t=amount-i;
    if(this.point!==point) {
      this.point=point;
      // Look across the bench so the machine and the grip stay in shot.
      const wide=kind==="pull" || kind==="balance" || !!point.mast;
      // Look across a rubbing stroke at wrist height. The lift view is for
      // machinery that continues above the operator.
      const close=kind==="polish";
      this.rise=close ? -.62 : wide ? .76 : .05;
      this.back=close ? -.97 : wide ? 2.35 : .91;
      this.side=point.branch ? 0 : 1;
      this.angle=point.overviewAngle ?? .92;
      this.pitch=point.overlook ?? (wide ? 4 : 11);
      this.lastX=this.lastZ=0;
      this.stop=-Math.PI/2; this.turn=0; this.epoch=undefined;
      this.stage=-1;
      root.dataset.kind=point.impression ? "type" : point.ink ? "ink" : kind;
      guide.removeAttribute("transform");
      root.classList.toggle("direct",!!point.direct);
      setText(this.title,point.name);
      setHidden(this.desk,!point.choices && !point.impression);
      this.x=point.lanes ? (point.lanes[i]-1)*.65 : 0;
      if (kind==="balance") this.x=p.flow*2-1;
      if (point.choices || point.impression) {
        this.page=-1;
        this.desk.classList.toggle("film",point.place===3);
        setHidden(this.options,!!point.impression);
        if (point.choices) {
          this.pick=Math.floor(p.edition/point.place)%3;
          this.x=(this.pick-1)*.68;
        }
        setText(this.note,point.hint ?? TOOL_HINT[kind]);
      }
      this.y=kind==="polish" ? (i-1)*.55 :
        kind==="pull" && i%2 ? .8 : kind==="pull" || point.lanes || point.laps ? -.8 : 0;
      if (point.mast) {
        this.x=p[point.pan] ?? 0;
        this.y=p[point.tilt] ?? 0;
      }
      this.place();
    }
    if (point.direct) {
      let note=point.hint, live=t>.9;
      if (point.mast) {
        const x=point.targetX-this.x, y=point.targetY-this.y;
        const turn=onAxis(x) ? "" : x<0 ? "A ← " : "D → ";
        const lift=onAxis(y) ? "" : y<0 ? "W ↑" : "S ↓";
        live=!turn && !lift;
        note=live ? "접시 정렬 중" : "점멸등 조준  ·  "+turn+lift;
      }
      setText(this.note,note);
      root.classList.toggle("in-range",live);
      return;
    }
    if (point.choices || point.impression) {
      this.compose(point,p.edition,t);
      return;
    }
    setText(this.count,count===1?Math.round(t*100)+"%":(i+1)+" / "+count);
    this.fill.setAttribute("stroke-dasharray",amount/count+" 1");
    if(this.stage!==i) {
      this.stage=i;
      for(const path of [track,zone,guide,mark]) path.setAttribute("d","");
      setText(this.note, point.hint ?? TOOL_HINT[kind]);
      if (kind==="balance") {
        const a=Math.PI*work.dial.width/2, x=54*Math.sin(a), y=10-54*Math.cos(a);
        setText(this.title,work.dial.circuits[i]);
        track.setAttribute("d","M-54 10A54 54 0 0 1 54 10M-58 47H58");
        zone.setAttribute("d",`M${-x} ${y}A54 54 0 0 1 ${x} ${y}`);
        guide.setAttribute("d",Array.from({length:11},(_,k)=>{
          const angle=Math.PI*k/10, u=-Math.cos(angle), v=-Math.sin(angle);
          return `M${u*55} ${10+v*55}l${8*u} ${8*v}`;
        }).join(""));
      } else if (kind==="wheel") {
        track.setAttribute("d","M42 8A43 43 0 1 1 41-11M29-16L41-10L47-24");
        guide.setAttribute("d",point.ink ? "M0 -62V62M-54 -31L54 31M-54 31L54 -31" : "M0 -58v9M58 0h-9M0 58v-9M-58 0h9");
      } else if (kind==="polish") {
        guide.setAttribute("d","M-39 -32H39M-39 0H39M-39 32H39");
        zone.setAttribute("d","M-39 "+((i-1)*32)+"H39");
        track.setAttribute("d","M-19 "+(32*i-32)+"h38m-6 -6l6 6-6 6m-26 -12l-6 6 6 6");
      } else {
        const x=point.lanes ? (point.lanes[i]-1)*38 : 0, sign=i%2 && !point.lanes?-1:1;
        const h=sign*(point.lanes ? 38 : 45);
        track.setAttribute("d","M"+x+" "+(-h)+"V"+h+"m-9 "+(-sign*11)+"l9 "+sign*11+" 9 "+(-sign*11));
        zone.setAttribute("d","M"+(x-4)+" "+(-h)+"h8");
        if(kind==="pull" && sign<0)setText(this.note,"W  손잡이 올리기");
        if(point.lanes)guide.setAttribute("d",[-38,0,38].map(u=>"M"+(u-10)+" -37h20v74h-20Z").join(""));
      }
    }
    let live=!!p.grip;
    if (kind==="balance") {
      const a=Math.PI*p.rpm;
      mark.setAttribute("d",`M0 10l${-51*Math.cos(a)} ${-51*Math.sin(a)}M${116*p.flow-58} 35v24M-58 24h${116*t}`);
      live=live && Math.abs(p.rpm-.5)<=work.dial.width*.5;
    } else if (kind==="wheel") {
      const a=t*2*Math.PI;
      if (point.ink) guide.setAttribute("transform","rotate("+(t*360)+")");
      mark.setAttribute("d","M0 0L"+(42*Math.sin(a))+" "+(-42*Math.cos(a)));
    } else if (kind==="polish") {
      mark.setAttribute("d","M-39 "+(32*i-32)+"h"+(78*t));
    } else {
      const x=point.lanes ? (point.lanes[i]-1)*38 : 0;
      const y=(t*2-1)*(point.lanes?38:i%2?-45:45);
      mark.setAttribute("d","M"+(x-9)+" "+y+"h18");
    }
    root.classList.toggle("in-range",live);
  }
}
