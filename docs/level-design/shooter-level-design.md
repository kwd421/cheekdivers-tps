# Shooter level design: research notes for 200 × 200 m test maps

**분리 전 연구 자료** · [현재 TPS 지형](README.md)을 먼저 확인한다. [탈출형](#part-1--extraction-shooters) · [무리와 임무](#part-2--top-down-horde-and-mission-shooters) · [수치의 한계](#part-3--general-rules-with-numbers-where-sources-give-them)

Scope: a top-down / quarter-view 3D shooter. The camera sits above the player, who sees about 25–35 m around them and runs at about 5 m/s. AI enemies patrol, hear shots and take cover. Maps are built from terrain height, walls, cliffs, rocks, water, containers, houses, roads and vegetation.

Labels used in this file:
- **[S]** sourced claim. The link follows it.
- **[S-weak]** fan wiki, guide site or community analysis. Treat it as a hint, not a fact.
- **[I]** my own inference or scaling. It is not from any source.
- **[none]** I searched and found nothing usable.

Rule followed: mechanics and principles only. No real map layout is described or copied.

Research date: 2026-11-16. Several pages were blocked when fetched (Medium/MY.GAMES, Valve Developer Wiki, Hunt fandom wiki, Epic Games Store interview). Where that happened, the claim comes from the search-result snippet, and the entry says so.

---

## Part 1 — Extraction shooters

### 1.1 What the sources actually say

#### Escape from Duckov (top-down; closest to our game)

Developer-level material on Duckov map design is scarce. I found no interview about spawn or extraction placement **[none]**.

- Duckov uses a top-down, bird's-eye camera and was inspired by Tarkov. The article argues the zoomed-out view makes the game more accessible but less tense **[S]** ([PC Games](https://www.pcgames.de/Escape-from-Tarkov-Spiel-56471/Specials/Escape-from-Tarkov-Albtraum-Abenteuer-First-Person-Third-Person-1486744/2/)).
- On the starter map, one way out is to go back the way you came, into the spawn bunker. The guide notes you can clear the enemies near your spawn and climb straight back inside. In other words, an exit sits right at the spawn, and it is the low-risk, low-reward choice **[S]** ([PC Gamer, Duckov extraction points](https://www.pcgamer.com/games/action/escape-from-duckov-extraction-points), summarised from the search snippet because the page body did not load).
- Guides disagree on which extractions exist. One lists an always-open exit, a keycard-gated exit and a sewer exit near the centre **[S-weak]** ([DuckovWiki fan guide](https://duckovwiki-fun.pages.dev/en/guides/escape-from-duckov-beginner-guide-2026)). The pattern of free, gated and central exits matters more than the exact list.
- Locked, key-gated camps hold some of the best loot. Guides describe an optimised loot loop of about 15 minutes **[S-weak]** ([allthings.how Duckov guide](https://allthings.how/escape-from-duckov-guide-ground-zero-quests-gem-slot)).
- Stealth reads as a combination of sound and vision. Enemies tend to stay hidden until they enter direct line of sight, and you can hear patrol footsteps. Suppressors shrink your alert radius, and smoke breaks line of sight **[S-weak]** ([BoostRoom](https://boostroom.com/blog/stealth-vs-loud-when-to-sneak-and-when-to-go-full-quackers)).
- **[I]** For our game this means **sound radius is a level-design tool**. Spacing between AI groups should be compared with gunshot hearing range, not only with sight range. Two camps closer together than the hearing radius effectively become one fight.

#### Escape from Tarkov

- Map building is split by area. Several level designers each own one area of a map and populate it with props **[S]** ([80.lv Tarkov tech overview](https://80.lv/articles/escape-from-tarkov-game-tech-overview/)).
- **Spawn tuning for congestion.** BSG moved PMC spawns into a part of a map where they had not appeared before, so that another part would be "less congested." Some spawns were kept because they were "currently necessary." Players' complaints about that map focused on spawns, the distribution of high-tier loot and extraction locations **[S]** ([Insider Gaming](https://insider-gaming.com/tarkov-devs-confirm-spawn-changes-on-lighthouse/)).
- Exits depend on where you spawn and which faction you play. Some exits are guaranteed every raid, some are faction-only, and on one map every exit needs a side objective **[S-weak]** ([HyperX blog](https://blog.hyperx.com/article/9193/how-to-extract-in-escape-from-tarkov), [gamepressure Woods](https://gamepressure.com/escape-from-tarkov/woods/z6d011)).
- Raid length is about 20–50 minutes depending on the map, for example 40 minutes on a large woods-type map **[S-weak]** (same sources).
- **Known failure: exit camping and spawn camping.** Guides say that when a map funnels players toward a few exits, or has only a few memorisable spawns and exits, players camp them. Exits are also camped when many players share a map **[S-weak]** ([progameguides](https://progameguides.com/escape-from-tarkov/escape-from-tarkov-interchange-map-all-extraction-spawn-points/), [ginx Streets](https://www.ginx.tv/en/streets-map-extraction-points-best-loot)).
- I found no official spawn-to-spawn distance figures **[none]**.

#### ARC Raiders

The developer blog is the best primary source in this section.

- **Risk-marked hotspots.** The map screen highlights areas with more dangerous or more numerous ARC enemies and better loot. Players head there, and that produces player-versus-player collisions. Test data confirmed that high-risk areas drew more traffic, held the best loot and produced more collisions **[S]** ([Embark, Refining Risk and Reward](https://arcraiders.com/news/risk-and-reward-blog)).
- **Loot without threat is a bug.** Some high-risk areas had strong loot but little ARC presence. Embark is adding ARC spawns so that players who arrive first still face a challenge. Embark also plans to add level design to unexpected hotspots instead of removing them **[S]** (same).
- **Locked rooms.** Locked rooms that did not reward the key's rarity and the difficulty of reaching them are being rebalanced **[S]** (same).
- **Extraction design.** Main extractions are free but loud: using one attracts ARC and other players. The number of open extractions falls as the session goes on, which forces a choice between more loot with fewer, riskier exits and leaving early with a lighter bag **[S]** (same).
- **Keyed quiet exits (hatches).** Hatches cost a key, so they can be quieter, faster and placed in low-traffic areas. High-level players used them about 40% of the time, which was "far more than intended." Embark found them too safe and "more boring," and they gave squads a three-for-one benefit. The fix is to make keys scarcer, not to remove hatches **[S]** (same).
- **Telemetry.** Embark keeps heatmaps of spawns, deaths, loot actions, PvP and PvE damage, and extraction starts, successes and failures **[S]** (same).
- **Timing.** Raids run about 30 minutes. Each public exit has its own closing timer and stays closed once that timer runs out. After an extract is called, the elevator takes about 40 s to arrive, and the call alarm draws enemies **[S-weak]** ([allthings.how timers](https://allthings.how/arc-raiders-extraction-elevators-hatches-and-timers-explained/), [allthings.how player counts](https://allthings.how/arc-raiders-player-counts-per-map-squads-matchmaking-and-raids)).
- **Process.** Map design is iterative: they test where to place enemies and adjust **[S]** (quote in the [TechRadar interview](https://www.techradar.com/gaming/whats-on-the-cards-for-arc-raiders-in-2026-according-to-the-games-design-lead-theres-going-to-be-a-roadmap-shared-soon-as-well-as-multiple-new-maps-throughout-the-year), via search summary).

#### Hunt: Showdown

- **Rules come before layout.** Each new map starts from a rule set covering "the density of locations, their general layouts, size of boss spaces, number of clues, number of entry points." Blockouts come after that **[S]** ([80.lv, Development of Hunt](https://80.lv/articles/the-development-of-hunt-showdown)).
- **Two kinds of space.** The early game, spent moving and searching, uses "open, unrestricted, and natural space design." The late game, spent holding one spot, uses "rigid and structured metrics." Boss areas are built as "little multiplayer maps within the larger map," with defensive and offensive options for both sides **[S]** (same).
- Designers swap landscape features (rivers, forests, hills) for villages or farms to iterate on gameplay spaces. AI characters have their own spatial requirements **[S]** (same).
- Designers thought about compound silhouettes so that tall structures work as landmarks **[S]** (Crytek post, via search summary of [CRYENGINE, Making Hunt](https://www.cryengine.com/news/cryengine-forge-making-hunt-showdown)).
- Each map is 1000 × 1000 m. Extraction points are picked at random from a pool along the map edge, and two of the three are guaranteed to be at least 500 m apart **[S-weak]** ([Hunt fandom wiki, Maps](https://huntshowdown.fandom.com/wiki/Maps); from the search snippet, the page was blocked). In other words, the minimum separation is half the map width.
- Players spawn at a random point from a pool **[S-weak]** (same).
- Bullet drop did not change how spaces are built, but it informed how long sightlines are handled **[S]** ([Shacknews dev interview](https://shacknews.com/article/141007/hunt-showdown-1896-mammons-gulch-dev-interview)).

#### The Cycle: Frontier, Marathon

- **[none]** I found no level-design talk or postmortem on extraction map layout for either game.

### 1.2 Extraction-map principles, distilled

| Topic | What sources support | Inference for us |
|---|---|---|
| Loot tiers | Best loot in high-risk, high-threat areas. A loot spot with no matching threat needs fixing [S, Embark] | Centre or hard-to-reach = tier 3. Edges = tier 1. Every tier-3 cache gets guards [I] |
| Exits | Free exits are loud. Keyed exits are quiet and placed in low-traffic areas. Open exits shrink over time [S, Embark]. Exits are spread out, at least half the map width apart for two of them [S-weak, Hunt] | 3 exits of different types. Not all on one side [I] |
| Exit at spawn | Duckov allows leaving through the spawn bunker [S] | A "chicken-out" exit near spawn is fine if it pays nothing or costs something [I] |
| Spawns | Tarkov tunes spawns for congestion [S]. Few memorisable spawns invite camping [S-weak] | Several candidate spawns, random pick, no AI with a sightline onto spawn [I] |
| POIs as mini-arenas | Hunt boss spaces are "little multiplayer maps" [S]. Arenas have multiple entrances [S, LDB typology below] | Each POI has at least 2, ideally 3–4, entrances [I] |
| Open vs structured | Open, natural space for traversal. Structured metrics where players hold position [S, Hunt] | Fields and woods between POIs, tighter cover grids inside POIs and at exits [I] |
| Telemetry | Heatmaps of deaths, loot actions and extraction attempts [S, Embark] | Log death and extraction positions in test builds [I] |

### 1.3 Known bad patterns (with how well each is sourced)

- **Exit camping**: exits funnelled into one area, or too few of them [S-weak]. Fix: spread exits out, make some conditional or time-limited, and give each exit several approach lanes [I].
- **Spawn camping**: spawns that are few and easy to memorise [S-weak]. Fix: a random pick from a pool of 2× or more candidates, plus a no-sightline buffer [I].
- **Loot without risk**: players pick it clean safely [S, Embark].
- **The safe exit as the default**: keyed hatches used 40% of the time [S, Embark]. The quiet exit must cost something real.
- **"Guess maps"**: too many paths, so enemies can come from anywhere [S] ([Critical Points](https://critpoints.net/2018/02/18/good-fps-map-design/)).
- **Open fields with no cover**: no extraction-specific source found **[none]**. The general cover guidance in Part 3 applies.
- **Dead ends**: in multiplayer, loops are preferred over isolated paths [S] ([Critical Points](https://critpoints.net/2018/02/18/good-fps-map-design/)). Dead ends can still serve as deliberate single-player switchbacks [S, LDB typology].

---

## Part 2 — Top-down horde and mission shooters

### 2.1 Helldivers 1 (top-down)

- Maps are procedurally generated and feel "unique and familiar at the same time" [S] ([Game Informer review](https://gameinformer.com/games/helldivers/b/playstation4/archive/2015/03/03/helldivers-review-game-informer.aspx)). Objectives are spread across a moderately sized map [S-weak] ([Jim Quisition review](https://www.thejimquisition.com/post/helldivers-review-democratic-dissection)). Players fight or sneak through enemy territory, complete objectives, then leave by dropship [S] ([Wikipedia](https://en.wikipedia.org/wiki/Helldivers)).
- Extraction:
  - The beacon becomes available only after all objectives are done or failed.
  - The shuttle arrives **90 s** after it is called (30 s in training). Killing a master enemy brings it almost immediately.
  - The shuttle crushes whatever it lands on. It waits 20 s and leaves if nobody boards.
  - [S] ([Helldivers wiki, HD1 Extraction Shuttle](https://helldivers.wiki.gg/wiki/Helldivers_1:Extraction_Shuttle))
- Arrowhead tried lowering the camera in HD1, and it looked wrong without sky art [S] ([CGMagazine interview](https://www.cgmagonline.com/interviews/helldivers-2-johan-pilestedt/), via search summary).

### 2.2 Helldivers 2 (third-person, but the spawn system is well documented)

Every HD2 number below comes from a community-tested archive. The archive itself says it is outdated **[S-weak]** ([Helldivers wiki, Spawn Mechanics/Archive](https://helldivers.wiki.gg/wiki/Spawn_Mechanics/Archive)).

- **Patrol spawn band.**
  - Patrols aim to spawn 125 m from a player, usually 90–140 m.
  - There is a hard safety bubble of about 75–85 m; sources conflict on the exact figure.
  - Units despawn when they are 175 m or more from every player and not in combat.
- **Player groups.** Players within 75 m of each other count as one group, and each group gets its own spawn budget. Splitting up therefore multiplies patrols.
- **Spawn timer.** At mid difficulty a patrol spawns about every 125–245 s for a solo player. The interval shortens with player count: ×0.83 for 2 players, ×0.75 for 3.
- **Heat zones.**
  - Full heat within **50 m** of an enemy structure's icon, falling off by 1% per metre out to **150 m**.
  - Maximum effect is about +50% spawn rate.
  - Overlapping zones do not stack.
  - Only medium and heavy outposts emit heat; light outposts do not.
- **Clearing outposts lowers spawn pressure.** Clearing the first outpost multiplies the spawn interval by about 0.9, and clearing all of them by about 0.8.
- **Primary objective** done: spawns become about 33% more frequent, and the extraction hotspot switches on.
- **Extraction hotspot.** Its influence starts at **250 m** and reaches full strength at **100 m**. At full strength spawns come about 5.4× faster.
- **Map edge.** Standing within about 65 m of the map edge can starve patrol spawns. This is an exploit, and our design should avoid it.
- **Outpost tiers** by fabricator count: small 1, medium 1–3, heavy 3–4, fortress 6. Detector towers call reinforcements when they spot a player [S-weak] ([HD2 wiki, Automaton Outpost](https://helldivers.wiki.gg/wiki/Automaton_Outposts)).
- **Mission and extraction timing.**
  - A mission timer of about 40 minutes runs out into a forced extraction call [S-weak] ([Prima Games](https://primagames.com/tips/what-happens-if-mission-timer-runs-out-in-helldivers-2)).
  - The hold-out before the shuttle lands is said to be about 2 minutes, or 2–4 minutes depending on difficulty. Sources conflict [S-weak] ([Helldivers fandom, Extraction](https://helldivers.fandom.com/wiki/Extraction)).
  - Players have 20 s to get back within **51 m** of the extraction point before it aborts [S-weak] ([HD2 wiki, Extraction](https://helldivers.wiki.gg/zh/wiki/Extraction)).
- **Map construction.** HD2 uses procedural generation and terrain deformation [S] ([GamingBolt](https://gamingbolt.com/helldivers-2-features-terrain-deformation-and-procedural-generation)). Maps are said to be assembled from hand-made pieces placed at random [S-weak] (forum comment, same search). Mission type determines the size of the play area [S-weak].
- **[none]** I found no official map dimensions, objective-spacing rules or outpost-spacing rules.
- **Stealth rules are never taught**, yet the game supports them: line of sight, noise and prone play. Objectives can be hard to read the first time; the example is a radar-dish terminal with no clear instruction [S] ([J. Margaris](https://jmargaris.substack.com/p/the-great-thing-about-helldivers)). **[I]** Make objective interactions readable from the top-down view.

**What the HD2 spawn model teaches, generalised [I]:**
1. Spawn ambient enemies just **outside perception range**, never inside it, and despawn them well outside.
2. Use **heat zones around structures** so that approaching a base raises pressure before you see it.
3. Completing the main objective **raises pressure**, and the extraction zone is the **hottest place on the map**. Extraction is the climax, not a cooldown.
4. Clearing structures gives a lasting reward (lower spawn rate). This makes optional objectives worth taking.
5. Do not let map edges become safe zones. Spawn from any direction, including from outside the edge.

### 2.3 Alien Swarm and top-down camera geometry

- Alien Swarm maps must be **open-topped corridors and rooms with plenty of room for the camera above and to the sides** of every location. The fixed tilt helps spatial reading but complicates aiming and sightlines unless the level is designed around it [S] ([Valve Developer Wiki, Swarm Mapping basics](https://developer.valvesoftware.com/wiki/Swarm_Mapping_basics); from the search snippet, the page was blocked).
- **Fixes for fixed-camera occlusion.**
  - Put bulky objects along the walls *farthest* from the camera, and cut away or lower the walls nearest it [S-weak] ([gamedev.net thread](https://gamedev.net/forums/topic/698455-developing-new-game-is-isometric-view-too-confusing-for-modern-gamers/5388040/)).
  - Hide occluders only while they block the character [S-weak] ([itch.io devlog](https://itch.io/devlog/370116/top-down-view-and-character-obstruction.amp)), or flag tall props for occlusion testing [S-weak] ([Parallel Realities](https://www.parallelrealities.co.uk/tutorials/isometric/isometric5.php)).
  - Cutaways plus shadows help players read which level something is on [S-weak].
- A narrow FOV with a zoomed-out camera makes the world read flat. In that game a ledge fall is lethal, which makes narrow ledges tense. A downward light gives strong silhouettes for reading the playable area [S] ([80.lv, Verticality in isometric level design](https://80.lv/articles/verticality-in-isometric-level-design)).
- **Readability rules** [S] ([Blendo Games, Readability](https://blendogames.com/news/post/2026-06-xx-leveldesign_readability/)):
  - Do not make players enter a space with many exits at once.
  - Use angled corners to show a turn.
  - Mark boundaries with elevation or texture changes.
  - Reduce art density around key elements.
  - Use consistent passage and climb sizes.
  - Run a squint test.
- **Pixonic (War Robots, a third-person mobile shooter)** [S] ([Game Developer, Designing maps that complement game mechanics](https://www.gamedeveloper.com/design/designing-maps-that-complement-game-mechanics)):
  - Minimum cover height must be at least the height of the tallest unit's top gun.
  - Use both low and high cover. High cover protects against homing and indirect fire.
  - Narrow cover denies a position against area damage. Wide cover lets a player dodge area damage.
  - Each map emphasises **two of three** ranges (short, medium, long). More cover favours close range.
  - Use three height levels.
  - Avoid zigzag paths, and add direct routes where traffic is heavy.
  - In free-for-all, put spawns evenly around the perimeter, as far as possible from opponents, with cover between them.
- The MY.GAMES articles on top-down shooter level design ([1](https://medium.com/my-games-company/top-down-shooter-level-design-how-map-design-supports-game-mechanics-6ae39fdd095d), [2](https://medium.com/my-games-company/level-design-in-top-down-shooters-creating-diversified-experience-using-maps-ff9e21c8e600)) are directly on topic but returned 403. I could not verify their content **[none]**.
- **Foxhole and twin-stick design in general** **[none]**: no usable level-design source found.

**Camera-angle geometry [I], worked out for our camera (my math, not from a source):**
- In-game line of sight between units is a 3D ray. It does not depend on the camera. What the camera changes is **what the player can see on screen**.
- Screen occlusion behind an object of height *h*, with the camera pitched θ above the horizon, covers about *h / tan θ* of ground on the far side from the camera:

| Object | Height | Hidden ground at 60° pitch | Hidden ground at 45° pitch |
|---|---|---|---|
| Bush | 0.5 m | 0.3 m | 0.5 m |
| Low cover (crate) | 1.0 m | 0.6 m | 1.0 m |
| High cover (wall) | 2.0 m | 1.2 m | 2.0 m |
| House wall | 3 m | 1.7 m | 3 m |
| Tree canopy | 6 m | 3.5 m | 6 m |

- **Consequences:**
  - Low cover never hides a player from the camera, so it reads well.
  - Houses and trees create screen blind strips on the side away from the camera. Never put loot, AI ambushes or extraction terminals in those strips unless roofs or canopies fade.
  - Keep tall objects (walls of 2 m or more, trees, cliffs) mostly on the camera-far side of paths, or fade them.
  - A unit standing behind high cover from the enemy's point of view can still be fully visible to the player's camera. This is fine: top-down games trade hidden information for readability.
- **Silhouettes.** From above, cover is read by its footprint and shadow, not by its height. Make the low/high cover distinction show in footprint or colour, for example low = crates and sandbags, high = walls and containers, not only in height.

### 2.4 Arenas vs corridors

Arena and room typologies [S] ([The Level Design Book, Typology](https://book.leveldesignbook.com/process/layout/typology)):
- A **combat bowl** ("ring-around-the-rosie") is an open area with central full cover. It produces circling movement.
- An **arena / POI** is an open area with several circulation lanes and central cover. Large landmark POIs have multiple entrances.
- **Corridors** give high authorship. Downward slopes, one-way drops and bright light speed players up. Alcoves and dim light slow them down.

**Hold-out arena shape [I], combining HD1/HD2 extraction (above), Hunt's "structured metrics" late phase and the combat-bowl typology:**
- A roughly round or oval area with one **central piece of full cover**, for circling.
- A ring of **low cover** at about the middle radius.
- **3 enemy approach lanes**. Fewer than 3 is a turkey shoot; more than 4 is a "guess map."
- One **elevated position** that can be reached and also hit from at least 2 lanes.
- The landing pad itself is kept clear, because HD1's shuttle crushes what it lands on [S].

---

## Part 3 — General rules, with numbers where sources give them

### 3.1 Metrics [S] ([The Level Design Book, Metrics](https://book.leveldesignbook.com/process/blockout/metrics))

- **Player box.** Unity 1.0 × 1.8 m, Unreal 0.6 × 1.76 m.
- **Minimum hall width** is at least twice the player width; Unity convention is 2.0 m. Doors (about 1.1–1.25 m wide) are narrower than halls.
- **Stairs** rise at 30–35°.
- **TF2 combat ranges**, in Hammer units: close 256 or less, medium 1024 or less, rockets and snipers 2048.
  - **[I]** At 1 unit = 1 inch (the book's Source table is in inches), that is about 6.5 m, 26 m and 52 m.
  - TF2's medium range (26 m) is about the same as our view radius. That suggests our *whole screen* is "medium range," and long range means off-screen.
- **Metrics change with the camera.** Test them in a gym map for your actual view [S] ([Game Developer, Level design for combat](https://www.gamedeveloper.com/design/level-design-for-combat)).
- **Main doors and corridors** are about **twice** the size of side ones; "+1 m is not visually distinct enough" [S] (same).

### 3.2 Cover

- **Heights** (Uncharted 4) [S] ([LDB, Cover](https://book.leveldesignbook.com/process/combat/cover)):
  - High cover is head height, **1.75 m or more**.
  - Low cover is waist height, **1.0–1.25 m**.
  - Objects **0.5 m or lower** do not count as cover.
- **Spacing.**
  - A worked example: a 30 × 30 m combat space with 5 enemies and **2 m cover spacing**, split into quarters to break long sightlines [S] ([Game Developer, Engaging level design for combat pt 2](https://www.gamedeveloper.com/design/engaging-level-design-for-combat-pt-2)).
  - Spacing should follow a rule, not random scatter, so that it reads for players and works for AI [S] ([Game Developer pt 1](https://www.gamedeveloper.com/design/level-design-for-combat)).
- **Every door needs cover** near it, so players are not shot on entry [S] (same).
- **Less cover is usually better**, because cover hides information. Low cover generally beats tall cover in multiplayer (Epic's argument) [S] ([LDB, Cover](https://book.leveldesignbook.com/process/combat/cover)).
- **Shape matters.**
  - Directional cover leaves flank blind spots. Freestanding cover allows 360° circling.
  - Wide, deep cover is reliable; narrow, shallow cover is not.
  - Bushes are "soft cover": they block sight, not bullets [S] (same).
- **Elevation and trenches.** Elevation gives an advantage that depends on the angle of attack. Trenches favour whoever is in them [S] (same).
- **Shooter layouts vs stealth layouts.** In shooter layouts enemies start behind cover with a no man's land in the middle. In stealth layouts enemies start exposed and unaware [S] (same).

### 3.3 Layout: lanes, loops, hubs

- **Lanes.**
  - **Most maps use 1–3 lanes.** Too many lanes, or no hierarchy between them, makes a maze. Lanes should feel different from each other, for example in length or threat [S] ([LDB, Circulation](https://book.leveldesignbook.com/process/layout/flow/circulation)).
  - Wider passages read as primary routes and narrower ones as secondary [S] (same).
- **Typologies** [S] ([LDB, Typology](https://book.leveldesignbook.com/process/layout/typology)):
  - **Three-lane**, used by MOBAs and military shooters.
  - **Figure-8**, common in classic CTF maps.
  - **Hub-and-spoke**: easy to read. The hub must change between visits, or returning feels like backtracking.
  - **Loopback**: subtle loops feel natural, convenient ones feel contrived.
- **Loops and connectivity.** Loops let players move around each other. Good competitive maps use about **three large overlapping loops with smaller loops between them**, but not so many paths that enemies can come from anywhere [S] ([Critical Points](https://critpoints.net/2018/02/18/good-fps-map-design/)).
- **Sightlines.** Splitting a space into sections cuts long sightlines and forces movement [S] ([Game Developer pt 2](https://www.gamedeveloper.com/design/engaging-level-design-for-combat-pt-2)). Hills hide distant combatants [S] ([Critical Points](https://critpoints.net/2018/02/18/good-fps-map-design/)).
- **Encounter set-up.** Start the player some distance from enemies so they can get their bearings. Keep some enemies out of the initial line of sight to reward scouting [S] ([Game Developer pt 2](https://www.gamedeveloper.com/design/engaging-level-design-for-combat-pt-2)).

### 3.4 Verticality [S] ([LDB, Verticality](https://book.leveldesignbook.com/process/layout/flow/verticality))

- Group height changes into **at most 3 floor planes** (bottom, middle, top). A fourth adds nothing.
- Drops are easy and climbs are expensive. One-way drops push players forward and can force fights.
- Competitive shooters stay mostly flat, because frequent height changes hurt aiming. Console and gamepad play prefers wide areas with shallow slopes.
- Height changes help orientation: "climb the mountain" is clearer than "go north."
- **[I]** In top-down view, height is hard to read, so use shadow, cliff edges and colour bands. Keep hills as gentle ramps, not steep walls, except where a cliff is deliberately impassable. Give each high spot at least 2 ways up, so it cannot become a permanent turret, and make it hittable from at least one lower position.

### 3.5 Pacing loops

- Halo: "a 3-second loop inside of a 30-second loop inside of a 3-minute loop." AI handles moment-to-moment decisions. Mission design handles the 3-minute layer (reinforcements, retreats) [S] ([Engadget, Griesemer interview](https://www.engadget.com/2011-07-14-half-minute-halo-an-interview-with-jaime-griesemer.html)).
- Walking costs time. On a large map, spawn to centre took about 40 s, so roughly 4 of 10 match minutes went to walking. Add direct routes where traffic is heavy [S] ([Game Developer, Pixonic](https://www.gamedeveloper.com/design/designing-maps-that-complement-game-mechanics)).
- **Raid lengths for reference.** ARC about 30 min [S-weak]. Tarkov about 20–50 min [S-weak]. Duckov optimised loot loop about 15 min [S-weak]. HD2 mission timer about 40 min [S-weak].

**[I] Mapping the pacing loops to our scale** (5 m/s run, 30 m view):

| Loop | Duration | Distance at 5 m/s | What happens |
|---|---|---|---|
| 3 s | 3 s | ~15 m (half a screen) | One cover-to-cover dash or one burst exchange |
| 30 s | 30 s | ~150 m (most of the map) | One encounter at a POI, or one crossing between POIs |
| 3 min | 3 min | — | One POI fully cleared and looted, plus the reaction (patrols converge) |

- A raid is roughly 4–6 of these 3-minute blocks, so **12–18 minutes**.
- Crossing the map: 200 m edge to edge takes 40 s, and the diagonal (283 m) takes about 57 s. This is about the same as the walk time Pixonic found expensive, so a raid should not need many full crossings.

### 3.6 Risk-reward and landmarks

- **Risk-reward.** Value should follow danger. Lock the best loot behind keys only if the reward matches the key's rarity and the effort to reach it [S, Embark].
- **Landmarks.** Tall silhouettes serve as landmarks [S, Hunt]. Use light to draw the eye, and elevation or texture to mark area boundaries [S, Blendo].
- **[I] Top-down caveat.** With a 30 m view radius, a tall landmark 80 m away is **off-screen**. Navigation therefore has to come from:
  - **ground-plane features that run across the map**: the road network, the river, cliff lines and colour zones (biome or ground texture per region);
  - **the minimap or map screen** for anything farther than the view radius;
  - **local landmarks every 30–50 m**, so that one is always on screen: a water tower, a wreck, a big tree.

---

## Checklist A — Extraction map, about 200 × 200 m

All numbers are **[I]**, scaled from the sources above to a 30 m view radius and 5 m/s.
- The key ratio is **one screen ≈ 30 m ≈ 6 s of running**.
- Scaling anchors:
  - Hunt keeps exits half the map width apart, which gives 100 m here.
  - HD2 spawns patrols just outside perception, which gives 40–60 m here.
  - The LDB and Game Developer cover metrics are used unchanged, since a metre is a metre.

**Zones (suggested):**

| Zone | Count | Size | Tier and threat |
|---|---|---|---|
| Edge spawn pockets | 6 candidates, 1 used per raid | 10 × 10 m | Safe. No AI with sightline. 2–3 low cover pieces |
| Low-tier caches (shacks, wrecks, container stacks) | 6–8 | 8–15 m | Tier 1. 0–1 guards |
| Mid-tier POIs (house cluster, depot, camp) | 3–4 | 25–35 m | Tier 2. 2–4 guards and a patrol link |
| High-tier centre POI (compound or locked building) | 1 | 40–50 m | Tier 3. 5–8 guards, 1 elite, 1 locked room |
| Extractions | 3 | Hold zone 10–15 m | See the rules below |
| Landmark set pieces | 4–6 | — | Always one within 30–50 m of any point |

**Distances:**
- Spawn candidates are inset 8–15 m from the edge and at least **60 m apart** (2 screens), so two players or squads never spawn in view of each other.
- No AI guard or patrol path within **40 m** of a spawn, and no line of sight onto the spawn.
- POI spacing, centre to centre:
  - Mid-tier POIs **50–70 m** apart (10–14 s run). From one POI, the next is just off-screen.
  - Low-tier caches **25–40 m** from the nearest POI or cache, so that at least one is always on or near screen.
- Centre POI: **70–90 m** from every spawn (about 15 s run). It is never the nearest POI to any spawn.
- Exits:
  - At least 2 of the 3 exits are **100 m or more apart**.
  - Each exit is **80 m or more** from the spawn actually used, except an optional "chicken-out" exit at spawn that is paid or zero-reward, in the Duckov style.
  - No exit inside the centre POI.

**Exit types (following Embark's split):**
1. **Always open, loud**: a call and wait of **30–45 s** in a small hold arena (see Checklist B, scaled down). The alarm draws nearby patrols.
2. **Conditional, quiet**: needs a key or item, is placed in a low-traffic corner, and has no wait. Make the key scarce; ARC's hatches were used 40% of the time.
3. **Timed**: closes at a set minute (for example minute 10), or opens only late. This gives the raid a clock without a hard kill timer.

**Routes:**
- Every POI has **2 or more connections**. The centre POI has **3–4 entrances** from different sides. There are no dead-end POIs.
- **1 main road**, the fastest route, with open sightlines along it and good for orientation. It runs past but **not through** the centre.
- **2 flank routes** through cover such as woods, hollows and riverbank. They are slower and safer.
- Build the map as **one large loop plus 2–3 small loops**: about 3 overlapping loops. Avoid paths that connect only to one place.
- Each POI-to-POI connection gets **2 alternatives**: the road and a flank.
- **Chokepoints:** 2–4 on the whole map, such as bridges and cliff gaps. Each has a bypass that is 20–40 m longer.

**Sightlines and cover:**
- Longest uninterrupted sightline: **about 50 m** along roads, at most about 1.7 screens. Off-road, break sightlines every **20–30 m** with a hill crest, rock cluster, tree group or building.
- **No open stretch longer than 15 m** without a cover piece, which is 3 s of running.
- Cover clusters along routes every **8–12 m**. Inside POIs, cover pieces are **2–4 m** apart (the 2 m worked example, loosened for top-down).
- Cover heights:
  - low cover 1.0–1.25 m (crates, sandbags, low walls);
  - high cover 1.75 m or more (container sides, house walls, rocks);
  - objects 0.5 m or lower, such as curbs and logs, are decoration only.
- Mix inside POIs: roughly **70% low cover and 30% high cover**, since low cover keeps the fight readable.
- Bushes are soft cover: they block AI sight, not bullets.
- Tall objects (houses, trees, cliffs) sit mainly on the **camera-far side** of paths. Otherwise roofs and canopies fade when the player is behind them. Never put loot or exit terminals in a camera blind strip.
- Every door and building entrance has a cover piece within 3 m outside.

**Terrain and verticality:**
- At most **3 height planes**: hollow about −2 m, ground 0 m, hill tops +3 to +5 m.
- Ramps of about 15–25°. Cliffs only where you intend a barrier, and mark them with a visible edge colour.
- Each hill top has **2 or more ways up** and is within shot of at least one lower cover position. A hill top overlooking an exit must not be reachable from that exit's approach unseen.
- River:
  - 1 river or stream, 6–10 m wide.
  - **1 bridge** (a chokepoint) and **1–2 shallow fords** (slow, exposed, with no cover in the water).
  - One bank is higher than the other at the fords, which gives defenders an edge.

**AI placement:**
- Guards sit **inside or next to** loot, scaled by tier. There is no tier-3 loot without guards (Embark).
- Patrols walk the **connections** between POIs, not the inside of POIs. 3–5 patrol loops in all.
- Leave **40 m or more** between independent AI groups if gunshot hearing is about 40 m. Otherwise one shot pulls both groups. Do this deliberately only at the centre POI.
- Keep some guards out of the approach sightline, to reward scouting.

**Pacing target:**
- About **12–18 min** raid. First contact within **20–30 s** of spawn, from a low-tier cache or guard.
- A full centre run takes about 3 min of fighting and looting. Leaving the centre for any exit takes 20–30 s of running.

**Avoid:**
- exits within sight of each other or of the centre;
- spawns that can see a POI's guards;
- open fields over 15 m with no cover;
- dead-end loot rooms with one door, unless they are a deliberate keyed room with a second exit such as a window or breakable wall;
- the map edge as an unpatrolled safe highway.

---

## Checklist B — Helldivers-style mission map, about 200 × 200 m

All numbers are **[I]**. They scale HD2's spawn model (85 m safety bubble, 125 m spawn target, 175 m despawn, 50/150 m heat, 100/250 m extraction heat) to our view by about **×0.4**, and HD1's 90 s shuttle and HD2's 2–4 min hold to a smaller map.

**Zones (suggested):**

| Zone | Count | Size | Notes |
|---|---|---|---|
| Insertion zone | 1 (or a choice of 2) | 15 × 15 m | Near an edge, with cover. No outpost within 50 m |
| Primary objective site | 1 | 30–40 m | Mini-arena, 3–4 entrances, defend or interact for 30–60 s |
| Secondary objectives | 2–3 | 15–25 m | Each worth doing (ammo, intel, a lower spawn rate) |
| Outposts | 4–6 | Light 10–15 m, medium 20–25 m, heavy 30–35 m | Light 2–3, medium 1–2, heavy 1. Each has 1/2/3–4 "spawner" structures |
| Detector or alarm structure | 1–2 | — | Calls a reinforcement wave when it spots the player |
| Extraction / hold-out arena | 1 | 30–40 m across | Active only after the primary is done |
| Resupply or loot caches | 6–10 | small | Scattered on routes between sites |

**Distances:**
- Primary objective **90–130 m** from insertion: about 20–25 s of straight running, more along real routes.
- Secondary objectives **50–80 m** from each other and from the primary, off the direct line, so they cost a detour.
- Outposts **40–60 m** apart. A heavy outpost sits **30–50 m** from the primary, so ignoring it has a cost.
- Extraction **70–100 m** from the primary, and **not** on the insertion side. The final leg is a run under rising pressure.
- Ambient patrols:
  - spawn **40–60 m** from the player (just outside the 30–35 m view), never closer than **35 m**;
  - despawn at **75 m or more** when not in combat;
  - players more than **30 m** apart count as separate groups.
- Heat:
  - full heat within **20 m** of medium and heavy outposts, fading to zero at **60 m**;
  - extraction heat starts at **100 m** and is full within **40 m** of the pad;
  - light outposts emit no heat.
- Do not let the map edge block spawns. Allow enemies to spawn from outside the playable area.

**Spawn pressure loop (scaled from HD2):**
- Baseline patrol every **60–120 s** for a solo player.
- After the primary is done, intervals ×0.75. Inside full extraction heat, intervals at about ×0.2.
- Each cleared outpost multiplies intervals by about 0.95, down to a floor of 0.8. This is a lasting reward.
- A detector sighting triggers a wave of 1 squad from the nearest outpost direction, plus 1 squad from an empty direction.

**Hold-out arena (extraction):**
- Shape: an oval **30–40 m** across, with **one central full-cover block**, for circling, and a ring of low cover at about 10–12 m radius.
- **Three approach lanes**, 6–10 m wide, about 120° apart. At least one lane comes over a slope or crest, so enemies appear late. No lane is a 50 m open sightline.
- **One raised position** at +2 to +3 m, reachable by 2 ramps and visible from 2 lanes.
- Pad: a clear **10 m** circle, no cover on it, which the shuttle crushes.
- Timer: **60–90 s** from the call to landing (HD1 used 90 s). A boarding radius of about **15–20 m** and a 15–20 s boarding window.
- Waves spawn **35–50 m** out along the 3 lanes, never inside the arena.

**Terrain types (one test map can mix them):**
- **Open field with rock clusters** every 10–15 m: favours horde shooting. Allow longer sightlines (40–50 m) here than in the extraction map, because the enemies come in numbers.
- **Broken ground**: hollows and ridges that hide approaching waves until about 20 m. This is a tension zone.
- **River or shallow water** across the middle. Slow wading makes it a deliberate risk crossing. Use 1 bridge and 2 fords.
- **Woods band**: soft cover; used for stealth routes around outposts.

**Objective readability (top-down):**
- Objective interactables are larger than 1 m in footprint, with a distinct colour, and are never in a camera blind strip.
- Every objective site has a distinct ground colour or texture visible on screen as you arrive.

**Pacing target:**
- About **10–15 min** mission: 2–4 min to reach and do the primary, 2–3 min per secondary, 2–3 min for the extraction hold.
- The quietest stretch is right after insertion. The loudest is the extraction.

**Avoid:**
- an extraction that is calmer than the objective;
- objectives placed in a straight line from insertion with nothing off-axis;
- outposts that give no lasting reward for clearing them;
- arenas with one or two approaches, which become turkey shoots, or with more than four, which become guess maps;
- edges where spawns cannot reach the player.
