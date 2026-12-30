import * as THREE from "three";
import { createCourier } from "../actors/courier.js";
import { createWeaponModel } from "../actors/weapon-models.js";
import { modelPropsReady } from "../world/model-props.js";
import { shotPose } from "../../rules/combat/combat-actions.js";
import { stridePhase } from "../../rules/simulation/character-motion.js";
import { EMOTES, LIMBS, STANCE } from "../../content/anim/chibi-humanoid.js";
import { uiSound } from "../../ui/audio/ui-audio.js";
import { DeckLaunch } from "./deck-launch.js";
import { Homecoming } from "./homecoming.js";
import { flightDeck } from "../world/geometry/flight-deck.js";
import { deckShadows, FOG } from "../world/geometry/deck-surfaces.js";
import { clamp } from "../../engine/lib/math/scalar.js";
import { WorldQuery } from "../../rules/game/world-query.js";
import { Navigation } from "../../engine/game/navigation.js";
import { intersectVolumeSegmentT } from "../../engine/lib/geometry/volume-query.js";
import { shapeOverlaps } from "../../engine/areas.js";
import { SHOULDER_GAME } from "../../content/games/shoulder.js";
import { hipGain, settings } from "../../rules/settings/settings.js";
import { TPS_CAMERA } from "../../content/camera/tps.js";
import { paceStep, limitPace } from "../../rules/simulation/player-stamina.js";
import { readMoveCommand, sprintIntent } from "../../rules/game/move-command.js";
import { READY_MEDIA, DECK_STOPS, DECK_LINEUP, DECK_LAYOUT } from "../../content/ready-media.js";
import { WEAPONS } from "../../content/weapons.js";
import { stagedPrepare } from "../../engine/render/staged-prepare.js";

// The same seat rigs can stand on the ship or in a card's own window.
const PAD = { shape:"round",x:0,z:-4.65,radius:2.7 };
const RADIUS=.605;
const cabin = new WorldQuery({width:25,depth:35,height:()=>0});
for(const shape of DECK_LAYOUT)cabin.addCollider(shape);
cabin.indexSurfaces();
const aisles = new Navigation(cabin,{radius:RADIUS,height:2.06,cell:.39,now:()=>performance.now()});
const ENTRY = [0,-1.86,1.86,3.72];
const FOV_HALF = THREE.MathUtils.degToRad(15); // engine camera: 30 degrees
// Keep the hair and boots clear of the name strip and character selector.
const BODY = 2.34, HEAD = 2.045; // vertical metres per card and height above the feet
const PICTURE = 0.72; // the backdrops' width over height
const SKIP = () => null;
const BACK = 0.9, DIM = 0.16, POSE = { gunPose: shotPose(Infinity, 0) };

export class ReadyStage {
  // Resolve each occupied card's player ID through the game's own looks.
  constructor(render, appearance, deck, album) {
    this.render = render;
    this.appearance = appearance;
    this.root = new THREE.Group();
    this.seats = [];
    render.scene.add(this.root);
    render.environment(deck ? { sky:"#101644",fog:"#174da2",sun:"#fff8ea",ambient:"#ffeede",
      sunIntensity:3.14,ambientIntensity:2.39,fillIntensity:1.32,shadowBounds:9,sunOffset:[-4.73,7.6,-32] } : { sky: "#0b0f13", fog: "#0b0f13", sun: "#fff1d6", ambient: "#c9d8e4", sunIntensity: 2.6,
      ambientIntensity: 2.2, fillIntensity: 1.1, shadowBounds: 4, sunOffset: [-3, 5, 6] }, render.scene);
    this.fog = { near: render.scene.fog.near, far: render.scene.fog.far };
    if (!deck) Object.assign(render.scene.fog, { near: 1e4, far: 2e4 });
    this.view = { target: render.target.clone(), size: render.size, yaw: render.yaw, elevation: render.elevation };
    if (deck) {
      this.owner = {x:0,y:0,z:3.96,yaw:Math.PI,speed:0,emoteAt:null};
      this.boomStart=new THREE.Vector3();
      this.boomEnd=new THREE.Vector3();
      this.pitch=this.tilt=.087; this.orbitYaw=0; this.velocity={x:0,z:0};this.command={};this.distance=5.35;
      this.view.projection=render.projection;
      this.view.fov = render.cameras.perspective.fov;
      this.view.near = render.nearClear;
      render.setNearClear(null);
      render.size=this.distance;
      render.setProjection("perspective");
      render.camera.fov=66;
      render.yaw=0;render.elevation=this.pitch;
      render.resize();
      render.setHorizon({fog:[1e4,2e4],sky:{rise:.43,glow:[.38,16]}});
      render.setSunHour(10,0);
      render.applyLightBudget({sky:"#eff8ff",bounce:FOG,strength:.84,sun:.92,rigHighlights:.82});
      this.deck=flightDeck(this.root,deck,render.renderer);
      this.launch=new DeckLaunch(this.root,PAD);
      if (album) this.returning=new Homecoming(render,this.root,album);
      this.shadow=deckShadows(this.root,render.sunOffset);
    }
    this.backdrops = this.deck ? [] : READY_MEDIA.backdrops.map(url => {
      const map = new THREE.TextureLoader().load(url);
      map.colorSpace = THREE.SRGBColorSpace;
      return map;
    });
  }
  // A card's window: its backdrop at once; its character (a whole rig, about
  // 0.3 s to build) only where a player sits, one a frame and not on the first
  // drawn one, so the room shows at once (user 2026-12-19: it came ~1.4 s
  // after the title, the old raid's last frame showing meanwhile; an actor was
  // built for every empty seat too).
  seat(index) {
    if (this.seats[index]) return this.seats[index];
    const back = this.deck ? null : new THREE.Mesh(new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ map: this.backdrops[index], toneMapped: false, fog: false }));
    if (back) this.root.add(back);
    return this.seats[index] = { actor: null, back, guns: new Map(), gun: null, phase: index * 1.7, stance: {},
      speed: 0, motion: { direction: { x: 0, z: 1 }, stride: STANCE.stride } };
  }
  clearActor(seat) {
    seat.work?.cancel();
    if (seat.actor) {
      this.render.movingRoots?.delete(seat.actor.root);
      seat.actor.setWeapon(null);
      seat.actor.dispose();
    }
    seat.actor = seat.appearance = seat.work = seat.prepared = seat.gun = seat.kind = seat.feet = null;
    seat.loaded = seat.shown = false;
  }
  seated(seat, id) {
    const appearance = this.appearance(id);
    if (seat.appearance !== appearance) {
      this.clearActor(seat);
      seat.appearance = appearance;
      // The shared skin loaders cache by asset. A late result must not
      // activate a different choice or a seat in a closed room.
      Promise.all(appearance.preload.map(load => load())).then(async () => {
        // Give the deck a frame between fitting the skin and building its moving rig.
        if (this.deck) await new Promise(requestAnimationFrame);
        if (seat.appearance === appearance) seat.loaded = true;
      }).catch(error => { if (seat.appearance === appearance) this.loadError=error; });
    }
    if (seat.actor || !seat.loaded || !this.drawn || this.built) return seat.actor;
    this.built = true;
    const actor = seat.actor = createCourier({ optimize: true, mergeVisuals: false,
      portal: !!this.returning && this.seats[0] === seat, appearanceFactory: appearance.appearanceFactory, bodyProfile: appearance.bodyProfile, thirdPerson: !!this.deck });
    if (this.deck) {
      actor.setFloor(() => actor.root.position.y);
      seat.feet=LIMBS.map(limb=>actor.root.getObjectByName(limb.foot));
    }
    actor.root.visible = false;
    this.root.add(actor.root);
    this.render.movingRoots?.add(actor.root);
    // Let the deck render between constructing the rig and compiling its shaders.
    return this.deck ? null : actor;
  }
  // A character (and the gun in its hand) is drawn once its shaders are
  // linked and its textures uploaded (engine/render/staged-prepare.js), a
  // step a frame: drawn at once, its first frame took 2.6-3.2 s (2026-12-19).
  prepared(seat) {
    if (!this.deck && !seat.gun) return false;
    // The deck's primary models are already on the rack. Prepare the skin
    // once, or every weapon change miniaturises the entire character again.
    const preview = this.deck ? seat.actor : seat.gun;
    if (seat.prepared !== preview) {
      seat.work?.cancel();
      seat.prepared = preview;
      seat.work = stagedPrepare(this.render.renderer, seat.actor.root, this.render.camera, this.render.scene);
      if (this.deck) return false; // Keep the first skin upload out of the compile frame.
    }
    if (!seat.work) return true;
    const shown = seat.work.step();
    if (seat.work.finished) seat.work = null;
    return shown;
  }
  // The gun once its model has parsed; until then the one before stays in hand.
  async hold(seat, kind) {
    seat.kind = kind;
    if (!kind) { seat.actor.setWeapon(null); seat.gun=null; return; }
    let gun = seat.guns.get(kind);
    if (!gun) {
      const glb = WEAPONS[kind].visual?.model;
      if (glb) await modelPropsReady(null, [glb.id]);
      if (this.disposed) return;
      gun = seat.guns.get(kind);
      if (!gun) seat.guns.set(kind, gun = createWeaponModel(kind));
    }
    if (seat.kind === kind && seat.actor) { seat.actor.setWeapon(gun); seat.gun = gun; }
  }
  // windows: for each card { seat (whose backdrop), rect (its window on the page), kind: the gun, null: an empty seat } or null.
  travel(tab, slot) {
    this.route?.cancel();this.route=null;
    this.destination = DECK_STOPS.find(s => s.tab === tab);
    this.slot = slot;
  }
  orbit(dx, dy) {
    const gain = hipGain(TPS_CAMERA);
    this.orbitYaw -= dx * gain;
    this.pitch = clamp(this.pitch + dy * gain, -.69, .947);
  }
  emote(selected) {
    const p = this.owner;
    if (this.destination) return;
    p.emoteAt = p.emoteAt != null && p.slot === selected.slot ? null : performance.now();
    p.slot = selected.slot;
    if (p.emoteAt != null) p.yaw = this.orbitYaw;
  }
  // Manual and station movement both slide along the edges of the aisles.
  walk(dt, ui, room) {
    const p = this.owner;
    const {movement, pace} = SHOULDER_GAME.rules;
    const command = readMoveCommand(ui.input, this.command, this.orbitYaw);
    command.sprint = sprintIntent(p, ui.input, ui.walking && (command.x || command.z));
    ui.input.endFrame();
    let { x, z } = command;
    if (p.emoteAt != null && (x || z || this.destination || !ui.walking || performance.now()-p.emoteAt >= EMOTES[p.slot].seconds*1000))
      p.emoteAt = null;
    const automatic = this.destination && !x && !z;
    let step = dt * 6.6;
    if (automatic || !ui.walking) this.velocity.x = this.velocity.z = 0;
    if (this.route && (!automatic || !ui.walking)) {this.route.cancel();this.route=null;}
    if (!ui.walking) { x = z = 0; this.destination = null; }
    else if (automatic) {
      const d = this.destination;
      if(!this.route) {
        const lane=this.lane??0;
        // Stand abreast along the bench. Only the outer launch marks follow the curve of the rim.
        const u=(room || d.underfoot) ? (DECK_LINEUP[lane]-2.5)*1.36 : 0;
        const v=d.underfoot&&lane>1 ? -.56 : 0;
        const c=Math.cos(d.angle??0),s=Math.sin(d.angle??0);
        this.route=aisles.request(p,{x:d.x+c*u+s*v,z:d.z-s*u+c*v});
        this.next=0;
      }
      const path=this.route;
      if(path.status==="searching")path.step(1);
      if(path.status==="searching") {p.speed=0;return;}
      if(path.status!=="ready") {this.destination=this.route=null;p.speed=0;return;}
      const to=path.path[this.next];
      x=to.x-p.x;z=to.z-p.z;
      const distance = Math.hypot(x,z);
      step = Math.min(distance,step);
      if (distance < .025 && ++this.next===path.path.length) {
        this.destination=this.route=null;
        // Finish in a deliberate stance. The pose is sent by moveOnDeck too.
        p.yaw = d.tab==="launch" ? .84-p.x*.18 : Math.sign(d.x)*Math.PI+d.angle;
        x=z=0;
        ui.arrive(d.tab,this.slot);
      }
    } else {
      this.destination = null;
      const speed = (command.sprint ? movement.sprint : movement.walk) / (Math.hypot(x,z) || 1);
      step = dt * paceStep(this.velocity, x*speed, z*speed, pace, dt);
      ({x,z} = this.velocity);
    }
    const length = Math.hypot(x,z);
    const ox = p.x, oz = p.z;
    if (length) {
      const next=cabin.resolveMove(p,step*x/length,step*z/length,RADIUS,2.06);
      p.x=next.x;p.z=next.z;
      const diff = Math.atan2(x,z) - p.yaw;
      p.yaw += Math.atan2(Math.sin(diff),Math.cos(diff)) * (1-Math.exp(-23*dt));
      p.yaw = Math.atan2(Math.sin(p.yaw),Math.cos(p.yaw));
    }
    p.speed = Math.hypot(p.x-ox,p.z-oz);
    if (!automatic) limitPace(this.velocity, p.speed, step);
    room?.moveOnDeck?.(p,dt);
    this.near = DECK_STOPS.find(stop=>shapeOverlaps(stop,p));
  }
  track(dt, ui) {
    const { render, owner: p } = this;
    const close = ui.tab === "gear", launch = ui.tab === "launch", chart = ui.tab === "briefing";
    const mix = this.drawn ? 1-Math.exp(-dt*9) : 1;
    const {lift, roll, reduced, impact, release} = this.launch;
    const turn=reduced ? 0 : roll/Math.PI;
    const angle = (close ? 1.03 : chart ? -1.59 : launch ? .394-.033*turn : this.orbitYaw)-render.yaw;
    render.yaw += Math.atan2(Math.sin(angle),Math.cos(angle))*mix;
    // Level the lens as soon as the jacks rise. Waiting for the flip
    // pins the camera to the ceiling and clips the front passenger.
    const angleDown=.535-.123*lift-.115*turn+.21*release;
    this.tilt += ((close ? .065 : chart ? .234 : launch ? angleDown : this.pitch) - this.tilt)*mix;
    // Frame the equipment wearer left of the selection list. The port
    // side and aft bulkhead remain outside the camera's near plane.
    const dx = Math.sin(render.yaw), dz = Math.cos(render.yaw);
    const wide = Math.max(1,1.64*innerHeight/innerWidth);
    const focus = render.target;
    // Frame the local count-in on the hands, then show the feet by the
    // first kick. Keep the usual orbit, wall test and reduced-motion view.
    const intro = p.emoteAt != null && !reduced && !settings.general.motionSicknessRelief ? EMOTES[p.slot].introSeconds : 0;
    const counting = intro && (performance.now()-p.emoteAt)/1000 < intro-.13;
    const walking = ui.walking, lead = walking && !intro ? .64 : 0;
    const portrait = 6.23 + .36*lift + .38*turn;
    let distance = (chart ? 8.14 : close ? 2.64 : launch ? portrait : 5.35)*wide;
    if (walking) {
      // Cast from the player rather than the point ahead of them (that
      // point may be *in* the counter). Keep pitch independent of arm length.
      const length = distance*Math.cos(this.tilt) - lead;
      const start = this.boomStart.set(p.x, 1.58, p.z);
      const end = this.boomEnd.set(p.x+length*dx, Math.min(1.58,1.58+Math.sin(this.tilt)*distance), p.z+length*dz);
      for (const solid of cabin.records) {
        const t = intersectVolumeSegmentT(solid,start,end,0);
        if (t !== null) distance = Math.min(distance,(t*length + lead - .24)/Math.cos(this.tilt));
      }
    }
    this.distance = Math.min(distance,this.distance+(distance-this.distance)*mix);
    // In the service aisle slide to the shoulder. Right up against a wall
    // look over the hair, so the view never tips down to the floor.
    const tight = walking ? 1-THREE.MathUtils.smoothstep(this.distance,1.15,4.12) : 0;
    // Hold a minimum shoulder distance. Clip the surface between the lens
    // and the actor without resizing the canvas as the gap changes.
    const arm = walking ? Math.max(2.49,this.distance) : this.distance;
    const near = Math.max(.277,arm-this.distance-.117);
    const height = (counting ? 1.32 : 2.38)*Math.max(1,1.1*innerHeight/innerWidth);
    const fit = 2*THREE.MathUtils.radToDeg(Math.atan(.5*height/arm));
    const lens = launch ? 47+1.4*lift+3.19*turn+21*release : intro ? fit : 66;
    const fov = THREE.MathUtils.lerp(render.camera.fov,lens,mix);
    if (render.camera.near !== near || render.camera.fov !== lens) {
      render.camera.fov = Math.abs(lens-fov)<.025 ? lens : fov;
      render.camera.near = near;
      render.camera.updateProjectionMatrix();
    }
    const offset = chart ? 4.337 : close ? (ui.picking ? 1.7 : 1.02)*innerWidth/innerHeight/1.78*wide
      : tight*.493;
    const followMix = this.drawn ? 1-Math.exp(-dt*17)*(1-tight) : 1;
    focus.x += ((chart ? 7.609 : launch ? PAD.x : p.x) + offset*dz - lead*dx - focus.x)*followMix;
    focus.z += ((chart ? -.439 : launch ? PAD.z : p.z) - offset*dx - lead*dz - focus.z)*followMix;
    const seatY=.801+lift*1.026-1.39*roll/Math.PI-1.12*release+.095*impact;
    focus.y += ((close ? 1.04 : chart ? 2.034 : launch ? seatY : intro ? (counting ? 1.13 : .82) : 1.533+tight*.284)-focus.y)*followMix;
    const up = Math.sin(this.tilt)*arm;
    focus.y=clamp(focus.y,.41-up,5.8-up);
    render.elevation=this.tilt;
    render.size=arm*2*Math.tan(THREE.MathUtils.degToRad(render.camera.fov/2));
    render.updateCamera();
  }
  deckFrame(dt, windows, ui, room) {
    // Start the local skin fetch during assembly. Never draw unfinished rooms.
    if (!this.deck.tick(dt,ui.job,windows[0]?.kind,ui.tab==="launch" || this.near?.tab==="launch")) {
      if (windows[0]?.kind) this.seated(this.seat(0),windows[0].player);
      return;
    }
    this.lane=windows[0]?.seat??0;
    if (!room) this.guestId=undefined;
    else if(this.lane && this.guestId!==room.id) {
      this.guestId=room.id;
      if(this.owner.z===3.96 && !this.owner.x) this.owner.x=ENTRY[this.lane];
    }
    if(!this.returning)this.walk(dt,ui,room);
    const lineup=ui.tab==="launch";
    const ready=this.departing && windows.length && windows.every((at,i)=>!at?.kind || this.seats[i]?.shown);
    this.launch.tick(dt,lineup,this.deck.iris,ready);
    this.track(dt,ui);
    this.built=false;
    const p=this.owner;
    for(let i=0;i<Math.max(windows.length,this.seats.length);i++){
      const at=windows[i],seat=at?this.seat(i):this.seats[i];
      if(!seat)continue;
      if(seat.actor)seat.actor.root.visible=false;
      if(!at) { if(seat.actor) this.clearActor(seat); continue; }
      if(!at.kind || !this.seated(seat,at.player))continue;
      const {root}=seat.actor;
      const deckPose=i?room?.poses?.get(at.id):p;
      if (!seat.place || seat.id !== at.id) {
        seat.id=at.id;
        seat.place={x:i ? ENTRY[at.seat] : p.x,z:3.95,yaw:Math.PI};
      }
      const pose=seat.place;
      const oldX=pose.x,oldZ=pose.z;
      if(deckPose){
        const t=i ? 1-Math.exp(-dt*15) : 1;
        pose.x+=(clamp(deckPose.x,-9.45,9.45)-pose.x)*t;
        pose.z+=(clamp(deckPose.z,-10.29,14.36)-pose.z)*t;
        const delta=deckPose.yaw-pose.yaw;
        pose.yaw+=Math.atan2(Math.sin(delta),Math.cos(delta))*t;
      }
      const travel=i?Math.hypot(pose.x-oldX,pose.z-oldZ):p.speed;
      const walking=!lineup && dt>0 && travel > .16*dt;
      if (!lineup) {
        if (seat.board) { seat.board = null; root.rotation.set(0,pose.yaw,0); }
        const floor=shapeOverlaps(PAD,pose) ? .097 : .023;
        root.position.set(pose.x,floor,pose.z);
        const targetYaw=!i && ui.tab==="gear" ? 2.154 + at.turn : pose.yaw;
        const delta=targetYaw-root.rotation.y;
        root.rotation.y+=Math.atan2(Math.sin(delta),Math.cos(delta))*(seat.shown?1-Math.exp(-dt*25):1);
      }
      // Match the field's distance-driven steps. Remote deck poses carry
      // position and yaw, so smooth the received speed across packet gaps.
      const motion=seat.motion;
      if (walking) {
        seat.speed+=(travel/dt-seat.speed)*(i ? 1-Math.exp(-dt*12) : 1);
        const run=i ? seat.speed>(motion.stride>STANCE.stride ? 4 : 4.65) : this.command.sprint || this.destination;
        motion.stride=run ? STANCE.runFrom+STANCE.runSpan : STANCE.stride;
        const angle=Math.atan2(pose.x-oldX,pose.z-oldZ)-root.rotation.y;
        motion.direction.x=Math.sin(angle);
        motion.direction.z=Math.cos(angle);
        // chibi-footing: the supporting heel changes just after full reach.
        const step = (seat.phase - 1.84) / Math.PI;
        seat.phase+=stridePhase(travel,motion.stride);
        if (!i && seat.shown && !this.returning && Math.floor((seat.phase-1.84)/Math.PI)>Math.floor(step))
          uiSound("deckStep", run ? .055 : .042);
      } else { seat.speed=0; seat.phase+=dt; }
      // Weapons come off the rack only for the local fitting preview.
      const hand = !i && ui.tab==="gear" ? at.kind : null;
      if (seat.kind !== hand) this.hold(seat,hand);
      root.visible=this.prepared(seat);
      if (!seat.work?.miniature && !this.returning) {
        const age = deckPose?.emoteAt == null ? Infinity : (performance.now()-deckPose.emoteAt)/1000;
        const move = EMOTES[deckPose?.slot];
        if (lineup) this.launch.ride(seat,i,at.ready,dt);
        else if (!walking && move && age < move.seconds) seat.actor.setPose(move.id,age);
        else seat.actor.setPose(walking?"walk":"idle",seat.phase,walking?motion:seat.gun?POSE:undefined);
      }
      root.updateMatrixWorld(true);
      seat.shown=root.visible && !seat.work?.miniature;
      if(i && (ui.tab==="gear" || ui.tab==="briefing"))root.visible=false;
    }
    if(this.returning?.tick(dt,this.seats[0])){
      this.returning.dispose();
      this.returning=null;
    }
    this.shadow.tick(this.seats);
    ui.guide(this);
    this.render.followSun(this.render.target);
    this.draw();
    this.drawn = true;
  }
  frame(dt, windows, ui, room) {
    if(this.loadError)throw this.loadError;
    if(this.deck)return this.deckFrame(dt,windows,ui,room);
    const { render } = this, height = window.innerHeight, width = window.innerWidth;
    const first = windows.find(Boolean);
    if (!first?.rect.height) {
      for (const seat of this.seats) if (seat) { seat.back.visible = false; if (seat.actor) seat.actor.root.visible = false; }
      return this.draw();
    }
    const metre = BODY / first.rect.height, size = metre * height, far = size / 2 / Math.tan(FOV_HALF);
    render.target.set(0, 0.7, 0);
    render.yaw = 0; render.elevation = 0;
    if (render.size !== size) { render.size = size; render.resize(); }
    render.updateCamera();
    const behind = (far + BACK) / far;
    this.built = false;
    for (let i = 0; i < Math.max(windows.length, this.seats.length); i++) {
      const at = windows[i], seat = at ? this.seat(i) : this.seats[i];
      if (!seat) continue;
      seat.back.visible = Boolean(at);
      if (seat.actor) seat.actor.root.visible = false;
      if (!at) continue;
      const { rect } = at, x = (rect.left + rect.width / 2 - width / 2) * metre;
      const up = y => 0.7 + (height / 2 - y) * metre;
      const foot = up(rect.top) - HEAD;
      seat.back.position.set(x * behind, 0.7 + (up(rect.top + rect.height / 2) - 0.7) * behind, -BACK);
      seat.back.scale.set(rect.width * metre * behind, rect.height * metre * behind, 1);
      const map = seat.back.material.map = this.backdrops[at.seat], share = Math.min(1, rect.width / rect.height / PICTURE);
      map.repeat.x = share; map.offset.x = (1 - share) / 2;
      seat.back.material.color.setScalar(at.kind ? 1 : DIM);
      if (!at.kind || !this.seated(seat, at.player)) continue;
      const { root } = seat.actor;
      root.position.set(x, foot, 0);
      root.rotation.y = Math.atan2(-x, far) * .9;
      seat.phase += dt;
      if (seat.kind !== at.kind) this.hold(seat, at.kind);
      root.visible = this.prepared(seat);
      // The first GPU draws shrink the model. Never let the cloth solver see
      // that floor, or draw with the previous scale's skin matrices.
      if (!seat.work?.miniature) seat.actor.setPose("idle", seat.phase, POSE);
      root.updateMatrixWorld(true);
      seat.shown = root.visible && !seat.work?.miniature;
    }
    render.followSun(render.target);
    this.draw();
    this.drawn = true;
  }
  // No frame waits on a shader the driver is still linking (the renderer's
  // programFallback hook, tools/three-webgl.mjs): a draw whose program is not
  // ready is left out of this frame (the shadow-depth variants, which
  // stagedPrepare cannot start: three makes them in its shadow pass).
  draw() {
    const { renderer } = this.render, before = renderer.programFallback;
    renderer.programFallback = SKIP;
    try { this.render.render(); } finally { renderer.programFallback = before; }
  }
  dispose() {
    this.disposed = true;
    this.route?.cancel();
    this.returning?.dispose();
    const { render } = this;
    for (const seat of this.seats.filter(Boolean)) {
      this.clearActor(seat);
      const { back } = seat;
      back?.geometry.dispose();
      back?.material.dispose();
    }
    if (this.deck) {
      render.camera.fov=this.view.fov;
      render.setNearClear(this.view.near);
      render.setProjection(this.view.projection);
      render.setHorizon(null);
      this.launch.dispose();
      this.deck.dispose();
      this.shadow.dispose();
    }
    for (const map of this.backdrops) map.dispose();
    this.root.removeFromParent();
    Object.assign(render.scene.fog, this.fog);
    const { target, size, yaw, elevation } = this.view;
    render.target.copy(target);
    Object.assign(render, { size, yaw, elevation });
    render.resize();
  }
}
