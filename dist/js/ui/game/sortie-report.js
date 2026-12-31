import fibres from "../../../assets/crayon-paper.png";
import { READY_MEDIA } from "../../content/ready-media.js";
import { CHAPTER_ORNAMENT } from "../story/dialog-scene.js";
import { setText } from "../../engine/ui/core/dom.js";
import { uiSound } from "../audio/ui-audio.js";

// The album is also the modal input owner during both camera moves.
// Early arrivals can still read the live manifest, or leave as before.
export function sortieScreen(kit, names, me, back, photos = {}) {
  const screen = document.createElement("dialog");
  screen.className = "sortie-report";
  screen.setAttribute("aria-labelledby","report-title");
  screen.tabIndex = -1;
  screen.style.setProperty("--fibres","url("+fibres+")");
  screen.style.setProperty("--log","url("+READY_MEDIA.flightLog+")");
  screen.style.setProperty("--stamp","url("+READY_MEDIA.stamp+")");
  screen.style.setProperty("--seal","url("+READY_MEDIA.seal+")");
  screen.innerHTML = `<div class="flight-cloud"></div><section>
    <div class="report-chapter">${CHAPTER_ORNAMENT}<b></b><h1 id="report-title"></h1></div>
    <div class="report-body">
      <div class="report-jobs"></div>
      <article>
        <header><h2>작전 결산</h2><span>작전 시간 <time></time></span></header>
        <div class="report-totals"><span>쓰러뜨린 적 <strong></strong></span><span>귀환 대원 <strong></strong></span></div>
        <div class="report-columns"><span>대원</span><span>쓰러뜨린 적</span><span>귀환 여부</span></div>
        <ul></ul>
      </article>
    </div>
    <footer><p role="status"></p><button type="button" disabled></button></footer>
  </section>`;
  screen.dataset.party=names.length;
  const $ = s => screen.querySelector(s);
  const button = $("button"), jobs = $(".report-jobs"), cloud = $(".flight-cloud");
  const total = $(".report-totals strong"), through = $(".report-totals span+span strong");
  const clock = $("time");
  const slots = names.map((name,i) => {
    const line = document.createElement("li");
    line.style.setProperty("--c",READY_MEDIA.colors[i]);
    line.innerHTML = `<i>${i+1}</i><span></span>${i===me?"<small>나</small>":""}<b></b><em></em>`;
    setText(line.querySelector("span"),name);
    $("ul").append(line);
    return {line, number:line.querySelector("b"), label:line.querySelector("em")};
  });
  const states = { extracted:"귀환", left:"연결 종료", lost:"미귀환", field:"작전 중" };
  let pending = false, elapsed = -1, last = -1, record, steady, unlock, stopScore, ride;
  function tally(t) {
    const {members,seconds} = record;
    let sum=0;
    for (let i=0;i<members.length;i++) {
      const amount=Math.floor(members[i].count*t);
      sum+=amount;
      setText(slots[i].number,String(amount));
    }
    setText(total,String(sum));
    const s=Math.floor(seconds*t);
    setText(clock,[Math.floor(s/60),s%60].map(n=>String(n).padStart(2,"0")).join(":"));
  }
  button.onclick = () => {
    if(button.disabled)return;
    button.disabled=true;
    stopScore?.();
    screen.dataset.pass="board";
    screen.focus({preventScroll:true});
    back(pending);
  };
  screen.oncancel = e => e.preventDefault();
  screen.onkeydown = e => {
    e.stopPropagation();
    if (e.code==="Enter" || e.code==="NumpadEnter") {
      e.preventDefault();
      if ((!pending || e.target===button) && !e.repeat) button.click();
    }
  };
  return {
    track(now) { ride?.(now); },
    show(data, follow) {
      const {objectives,members}=data;
      const done=objectives.filter(o=>o.done).length;
      pending=members.some(m=>m.result==="field");
      if (ride && pending && members.some((m,i)=>m.result==="extracted" && record.members[i].result==="field"))
        uiSound("readyLatch",.24);
      record=data;
      // A checked name and its headcount must agree even mid-roll.
      setText(through,members.filter(m=>m.result==="extracted").length+" / "+members.length);
      if (pending && !screen.open && members[me].result==="extracted") ride=follow?.();
      if (!pending && ride) {
        ride.release();
        ride=null;
      }
      if (ride) document.body.classList.add("returning");
      screen.dataset.pass=pending && !ride?"pending":"lift";
      setText($(".report-chapter b"),done+" / "+objectives.length);
      setText($("h1"),pending?"작전 진행 중":done===objectives.length?"임무 완수":"작전 종료");
      objectives.forEach(({id,done},i)=>{
        const job=kit.jobs.find(j=>j.id===id);
        if(!job)return;
        let photo=jobs.children[i];
        if(!photo){
          photo=document.createElement("figure");
          photo.innerHTML=`<img alt="" src="${READY_MEDIA.jobs[id]}"><i class="tape"></i>
            <div class="imprint"><span></span><i aria-hidden="true"></i></div>
            <figcaption><i class="flight-id" data-route="${i}">${i?"B":"A"}</i>${job.name}</figcaption>`;
          if (done && photos[id]) photo.firstElementChild.replaceWith(photos[id]);
          jobs.append(photo);
        }
        photo.classList.toggle("done",done);
        photo.classList.toggle("working",pending && !done);
        setText(photo.querySelector("span"),done?"완수":pending?"진행 중":"미완수");
      });
      slots.forEach(({line,label},i)=>{
        setText(label,states[members[i].result]);
        line.classList.toggle("out",members[i].result==="extracted");
      });
      tally(pending?1:0);
      setText($("p"),pending?(me?"남은 대원이 돌아오면 집계가 끝납니다.":"방을 닫으면 남은 대원의 작전도 종료됩니다."):"");
      button.innerHTML=pending&&!me?"<span>방 닫고 복귀</span>":(pending?"":"<kbd>Enter</kbd>")+"<span>갑판으로 복귀</span>";
      if(!screen.open){
        document.body.append(screen);
        screen.showModal();
        screen.focus({preventScroll:true});
        if(pending && !ride)unlock=setTimeout(()=>{button.disabled=false;},480);
      }
      if(!pending){
        clearTimeout(unlock);
        button.disabled=true;
        document.body.classList.add("returning");
        screen.focus({preventScroll:true});
      }
      return pending;
    },
    mist(value) {
      cloud.style.opacity=String(value);
    },
    playScore() { stopScore ??= uiSound("voyage",.82); },
    reveal(reduced) {
      if(elapsed>=0)return;
      steady=reduced;
      screen.classList.toggle("still",steady);
      screen.dataset.pass="album";
      elapsed=0;
      if(steady)tally(1);
      this.playScore();
      uiSound("album",.25);
    },
    advance(dt,ready) {
      if(elapsed<0 || !button.disabled || screen.dataset.pass!=="album")return;
      elapsed+=dt;
      if(!steady){
        // Audio and CSS share the first frame of each gesture, including
        // the peel after contact. Never play a burst for missed frames.
        for(let i=0;i<jobs.children.length;i++){
          const photo=jobs.children[i], at=.31+i*.382, stamp=1.44+i*.447;
          if(last<at && elapsed>=at){
            photo.classList.add("posted");
            uiSound(i?"printB":"printA",.31);
          }
          if(last<stamp && elapsed>=stamp){
            photo.classList.add("stamped");
            const stamped = photo.classList.contains("done") ? (i ? "sealB" : "sealA") : "heldStamp";
            uiSound(stamped,.427);
          }
        }
        if(last<2.27 && elapsed>=2.27){
          $("article").classList.add("ticking");
          uiSound("count",.23);
        }
        if(last<3.128 && elapsed>=2.27){
          const u=Math.min(1,(elapsed-2.27)/.858);
          tally(1-(1-u)**1.46);
        }
      }
      last=elapsed;
      if(ready && elapsed>=(steady?.38:3.14)){
        button.disabled=false;
        button.focus({preventScroll:true});
      }
    },
    unavailable(){
      cloud.style.opacity="0";
      screen.classList.add("still");
      screen.dataset.pass="album";
      tally(1);
      setText($("p"),"갑판을 불러오지 못했습니다. 작전 기록을 확인한 뒤 처음으로 돌아가십시오.");
      button.innerHTML="<kbd>Enter</kbd><span>처음으로</span>";
      button.disabled=false;
      button.focus({preventScroll:true});
    },
    close(){
      ride?.release();
      stopScore?.();
      clearTimeout(unlock);
      document.body.classList.remove("returning");
      screen.close();
      screen.remove();
    }
  };
}
