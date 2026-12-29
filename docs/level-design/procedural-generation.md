# Procedural generation of shooter maps: research notes

**분리 전 연구 자료** · [현재 TPS 지형](README.md)을 먼저 확인한다. 아래 작은 맵의 거리와 카메라는 당시 조건이다.

[지형](#1-terrain) · [장소와 연결](#2-layout-first-generation-the-core) · [출시작 사례](#3-how-shipped-games-do-it) · [장애물](#4-cover-and-obstacle-scattering) · [검증](#5-validation-and-scoring) · [제약](#6-constraint-methods-wfc-model-synthesis-grammars) · [한계](#9-where-sources-were-thin)

Scope: generating one JSON map document for a 200 × 200 m outdoor top-down / quarter-view shooter.
The document holds a terrain height grid (2 m step), a ground-tile grid (1 m cells), and placed
elements: walls/blocks, buildings, rocks/props, roads (polylines), a river (polyline + width),
clearings, loot containers, patrol routes, player spawn and extraction points. Two target map types:
**extraction map** and **Helldivers-style mission map**.

How to read this file:
- Every factual claim has a source link next to it.
- **Inference:** marks my own reasoning, sizing or recommendation. No source backs it.
- **Thin source:** marks places where public documentation is weak.
- The numbers in §8 are starting values to tune by playtest. They are not taken from a game.

---

## 0. Summary

1. Good shooter maps come from **layout first, terrain second**. Pick the points of interest
   (POIs) and the connection graph first. Then build the terrain and the dressing around that graph.
   Every shipped game below uses hand-authored chunks inside a generated arrangement. None of them
   uses raw noise for gameplay space.
2. Noise is for **variation inside a structure**: the base relief, the wobble on edges, and
   density maps. It never decides the structure.
3. Erosion is mostly not worth it at 200 m with 2 m cells. Use **terracing plus a slope clamp**
   instead, because this terrain must read clearly from above.
4. Every candidate map gets an automatic **validation pass**: reachability, loops and no single
   chokepoint, sightline lengths, cover near routes, and spawn distances. A map that fails is either
   repaired or rejected and regenerated. Generate-and-test with a scoring function is cheap at this
   size. A full evolutionary search is optional.

---

## 1. Terrain

### 1.1 Noise: fBm, ridged, domain warping

All four from [Red Blob Games, *Making maps with noise*](https://www.redblobgames.com/maps/terrain-from-noise/):
- **fBm (octaves):** sum noise at frequencies 1, 2, 4… with amplitudes 1, ½, ¼…, normalise;
  offset each octave so they don't correlate.
- **Redistribution:** `e = pow(e, k)` flattens valleys and sharpens peaks.
- **Ridged noise:** `ridge(n) = 2·(0.5 − |0.5 − n|)`; weight higher ridged octaves by the lower
  ones so detail lands only on mountains.
- **Edge shaping:** blend toward a distance-from-centre function (islands; inverted, a raised rim).
- **Domain warping:** sample `f(p + fbm(p + fbm(p)))` so features bend and flow instead of
  looking like blobs. [Inigo Quilez, *Domain warping*](https://iquilezles.org/articles/warp/)
  Olsen measured that perturbing the input coordinates (his "perturbation filter") raised his
  playability-oriented erosion score, with a peak at perturbation magnitude 0.25.
  [Olsen 2004, *Realtime Procedural Terrain Generation*](https://web.mit.edu/cesium/Public/terrain.pdf)
- **Simplex noise:** [Gustavson, *Simplex noise demystified*](https://weber.itn.liu.se/~stegu/simplexnoise/simplexnoise.pdf).
  A seedable JavaScript implementation exists:
  [jwagner/simplex-noise.js](https://github.com/jwagner/simplex-noise.js), which takes a PRNG
  function, so your seeded RNG plugs straight in.

**Inference: what this means at 200 m.** A 2 m grid is 101 × 101 vertices. Keep the base relief
low-frequency, with a wavelength of 80–200 m. One or two octaves are plenty. Anything shorter than
about 8 m (4 cells) reads as noise, not as landform, and it breaks the walkable-slope rule.

### 1.2 Erosion: is it worth it?

- **Hydraulic (droplet) erosion:** this is Beyer's particle method. Each droplet moves downhill,
  picks up sediment and drops it. The reference port uses about 70k particles, a lifetime of 30
  steps and an erosion radius of 2. [henrikglass/erodr](https://github.com/henrikglass/erodr)
  (a reimplementation of Beyer's thesis, *Implementation of a method for hydraulic erosion*).
- **Thermal erosion:** wherever the height difference to a neighbour exceeds a talus threshold T,
  move a fraction c of the excess downhill. [Olsen 2004](https://web.mit.edu/cesium/Public/terrain.pdf)
  (the method comes from Musgrave et al. 1989).
- **Olsen's playability criterion.** Movement and building placement in games are "often
  restricted to low inclinations". So the ideal terrain has a **low mean slope and a high slope
  standard deviation**: flat areas plus distinct steep areas. Olsen's erosion score is
  `ε = σ_s / mean_s`. [Olsen 2004](https://web.mit.edu/cesium/Public/terrain.pdf)
  (the paper also has a "Playability issues" section).

**Inference: verdict.**
- Hydraulic erosion is mainly worth it for *visual* gullies on large, high-resolution terrain.
  At 2 m resolution a gully is one or two cells wide, which is invisible from a quarter-view
  camera, and it creates uncontrolled slopes. **Skip hydraulic erosion.**
- A few iterations of **thermal erosion used as a slope clamp** are useful. It is cheap
  (10k cells × 20 iterations) and it directly enforces a maximum slope. Use Olsen's ε as a cheap
  score: you want flat play areas separated by clear slopes.

### 1.3 Terracing and plateaus

- **Basic terracing:** `e = round(e·n)/n`. A smooth step function gives rounder terraces.
  [Red Blob](https://www.redblobgames.com/maps/terrain-from-noise/)
- **Inference: why use it.** In a top-down shooter, height has to be *readable*. Discrete levels
  (for example, steps of 2 m and 4 m) make cover and high ground legible from above. Cel shading
  plus an outline on the cliff edge sells it.
- **Inference: the recipe.** Quantise height into levels; cells where levels meet become cliffs;
  turn chosen cliff segments into **ramps** (6–10 m wide, below the walk limit) where the graph (§2)
  crosses a level change, plus 1–2 extra per plateau. Every plateau needs ≥ 2 ramps unless it is a
  deliberate single-entry "sniper nest". The "sniper location covering an arena or chokepoint" is a named FPS level pattern.
  [Hullett & Whitehead 2010, *Design patterns in FPS levels*](https://eis.ucsc.edu/papers/khullett-fdg-doccon-camera-ready.pdf)

### 1.4 Guaranteeing walkable slopes

- **Inference.** Compute the slope per cell as `max |Δh|/2 m` over its 4-neighbours. This is the
  same Von Neumann slope as [Olsen](https://web.mit.edu/cesium/Public/terrain.pdf).
  Classify each cell as walkable (below the engine's max walk slope), steep, or cliff.
  - Intended cliffs must be **tall** (≥ 1.5–2 m drop) so that they read as walls, not as bumps.
  - Unintended steep cells get a thermal clamp or a local blur.
  - Route corridors (§2.4) get forced flattening along their width.
- Run the reachability test (§5.1) on this classification, not on raw heights.

### 1.5 Rivers and fords

- **Flow-based rivers.** Classic generators trace rivers downhill from high points, or let them
  accumulate from drainage.
  [Amit Patel, *Polygonal map generation*](http://www-cs-students.stanford.edu/~amitp/game-programming/polygon-map-generation/),
  [Red Blob, *mapgen4*](https://www.redblobgames.com/maps/mapgen4/)
- **Polyline rivers (what to do here, inference).** On 200 m, author the river as a polyline that
  crosses the map edge to edge or edge to lake: a coarse random walk, smoothed with Chaikin. Then
  **carve**: for a cell at distance d, inside the bed (d < w/2) set
  `h = bedHeight(s) − depth·(1 − (d/(w/2))²)`; in the bank zone blend back to the original height.
  Keep `bedHeight(s)` non-increasing along arc length s, so no flow simulation is needed.
- **Fords (inference).** Mark 1–3 polyline segments as fords: depth ≤ wading depth, a wider bed,
  and walkable in the cell classification. Place them where graph edges (§2) cross the river.
  Every other crossing needs a bridge prefab or is impassable. The river then gives you
  chokepoints *on purpose*, so validation (§5.2) must still find two disjoint crossings.

---

## 2. Layout-first generation (the core)

The principle is **"generate the graph, then the geometry"**.
- Unexplored lays a graph out on a fixed grid of nodes, rewrites it with grammar rules (cycles,
  locks and keys), and only then derives tiles and shapes from the node types.
  [Boris the Brave, *Dungeon Generation in Unexplored*](https://www.boristhebrave.com/2021/04/10/dungeon-generation-in-unexplored/)
- Spelunky builds a guaranteed solution path through a 4 × 4 room grid first, then fills each room
  from a template.
  [Kazemi, *Spelunky Generator Lessons*](https://tinysubversions.com/spelunkyGen/)
- TinyKeep-style dungeons go from room centres to a Delaunay triangulation to an MST, add back some
  edges for loops, and only then draw corridors.
  [Adonaac, *Procedural Dungeon Generation Algorithm*](https://www.gamedeveloper.com/programming/procedural-dungeon-generation-algorithm)

### 2.1 Placing POIs: Poisson disc / blue noise

- Bridson's algorithm gives O(n) Poisson-disc sampling with minimum distance r. It keeps an active
  list, uses a background grid of cell size `r/√2`, and tries k candidates (k = 30) in the annulus
  between r and 2r around each active sample.
  [Bridson 2007](https://www.cs.ubc.ca/~rbridson/docs/bridson-siggraph07-poissondisk.pdf)
- **Inference.** For only 3–8 POIs, Bridson is overkill. **Best-candidate (dart throwing) with
  constraints** is simpler and lets you add a score: draw M candidates, reject those breaking hard
  rules (edge distance, river distance, slope budget, min distance to placed POIs), keep the best
  soft score. Keep Bridson for **scatter** (§4), where n is in the hundreds.
- **Variable radius (inference).** Make r depend on a density map: smaller near POIs, larger in
  the wilds. This gives clustering without any extra code.

### 2.2 Regions: Voronoi

- Voronoi cells around seed points make natural "regions" (biomes, districts). They are the basis
  of Amit's polygon map generator.
  [Amit Patel](http://www-cs-students.stanford.edu/~amitp/game-programming/polygon-map-generation/)
  Olsen combines Voronoi distance features with noise for the base relief.
  [Olsen 2004](https://web.mit.edu/cesium/Public/terrain.pdf)
- JavaScript: [mapbox/delaunator](https://github.com/mapbox/delaunator) gives a fast Delaunay
  triangulation. Its dual is the Voronoi diagram.
- **Inference: use on a 200 m map.** One Voronoi region per POI, each with a theme (farm, forest,
  quarry, ruined town); region borders host soft boundaries (tree belts, hedges, terrain steps).
  This gives *zones you can name*, which players use for callouts and memory.

### 2.3 Connectivity graph: MST + extra edges

- Graph family, sparse to dense: **MST ⊂ RNG (relative neighbourhood graph) ⊂ Gabriel graph ⊂ Delaunay**.
  [Wikipedia: Relative neighborhood graph](https://en.wikipedia.org/wiki/Relative_neighborhood_graph),
  [Gabriel graph](https://en.wikipedia.org/wiki/Gabriel_graph)
  - The RNG and the Gabriel graph look like "natural" path networks and avoid long, skinny Delaunay edges.
  - The MST alone is a tree: every POI is reachable, but there are no loops.
- **Loops.** TinyKeep adds 15% of the non-MST Delaunay edges back; Adonaac found 8–10% better for
  dungeons. [Adonaac](https://www.gamedeveloper.com/programming/procedural-dungeon-generation-algorithm)
  Unexplored builds a **cycle** between start and goal from the very first step, because trees feel
  generated and loops feel hand-made.
  [Boris the Brave](https://www.boristhebrave.com/2021/04/10/dungeon-generation-in-unexplored/),
  [Game Developer, *Unexplored's secret: cyclic dungeon generation*](https://www.gamedeveloper.com/design/unexplored-s-secret-cyclic-dungeon-generation-)
- **Inference: for shooters.** Loops matter even more than in dungeons. A loop lets players
  flank, rotate and escape a third party. Take the MST of the Gabriel graph of {spawns, POIs,
  extractions, junctions}, then add Gabriel edges back until there are **no articulation points
  among important nodes** and the spawn → extraction cut is ≥ 2 (§5.2): a structural target, not a %.

### 2.4 Carving roads and paths: A* over a cost field

- **A\*.** [Red Blob Games, *Introduction to A\**](https://www.redblobgames.com/pathfinding/a-star/introduction.html)
- **Ghost Recon Wildlands' road builder** is "a customized pathfinding algorithm that follows the
  terrain features". Steep slopes and tight turns cost more, so roads wind up mountainsides;
  existing roads are much cheaper, so new roads branch off the network; designers set waypoints,
  road types, curviness and avoid areas; a terraforming pass bakes roads into height and masks.
  [80.lv, *Procedural World Building in Ghost Recon Wildlands*](https://80.lv/articles/procedural-world-building-in-ghost-recon-wildlands/)
  The GDC talk is [*Terrain Tools and Technology*](https://gdcvault.com/play/1024029/).
  **Thin source:** the talk names no specific algorithm such as A*; only "pathfinding" is stated.
- **Inference: the cost field for this game.**
  ```
  cost(cell) = 1
             + wSlope * slope²          // prefer flat
             + wWater * isRiver         // only fords cheap
             + wPOI   * insidePOIFootprint (huge, except POI gates)
             + wNear  * nearCliff
             − wRoad  * onExistingRoad  // reuse network (Wildlands trick); keep cost > 0
  ```
  1. Run A* on the 2 m grid (101², which is trivial) for each graph edge, shortest edges first, so
     later paths reuse earlier ones.
  2. Smooth the result with a string-pull (line-of-sight shortcut), then Chaikin, and store it as
     the road polyline.
  3. Carve the road: flatten the height across the road width toward the smoothed longitudinal
     profile, blend the shoulders, and paint the ground tiles.

---

## 3. How shipped games do it

| Game | Hand-authored | Generated | Source |
|---|---|---|---|
| **Deep Rock Galactic** | About 119 room templates built from spheres and planes, with "randomizer orbs" (chance-based fill/hollow), exit nodes and a size globe | Seed at mission select; rooms chained "like pearls on a string" by tunnels; templates warped, mirrored and overlapped by mission type; noise and debris per biome | [Ghost Ship dev post (mirror)](https://devtrackers.gg/deep-rock-galactic/p/8cd5ca9c-below-decks-at-ghost-ship-cave-generation-in-deep-rock-galactic) |
| **XCOM 2** | Parcels (small/medium/large buildings, parking lots…), plot maps, later Plot Cover Parcels | Which parcels are punched into the plot "quilt" | [Game Developer, Solomon](https://www.gamedeveloper.com/design/jake-solomon-explains-the-careful-use-of-randomness-in-i-xcom-2-i-), [GDC 2018 *Plot and Parcel*, Brian Hess](https://gdcvault.com/play/1025213/contactUs), [GameRant](https://gamerant.com/xcom-2-procedural-level-detail/) |
| **Path of Exile** | Many interchangeable terrain pieces, "pockets of designed layout and set pieces", designer restrictions "to limit poor combinations" | Indoor = room-by-room; outdoor = tile-by-tile, defined by tile edges; rooms rotated/flipped | [PoE level design interview](https://pathofexile.com/forum/view-thread/1654235), [PoE bug thread](https://pathofexile.com/forum/view-thread/1998012) |
| **Diablo 1** | Set pieces pasted verbatim (≤ 1 per level, quests); minisets (~3×3 patterns) | Predungeon (floor/door layout), then tile conversion (marching squares / 3×3 matching), tile substitution | [Boris the Brave, *Dungeon Generation in Diablo 1*](https://www.boristhebrave.com/2019/07/14/dungeon-generation-in-diablo-1/) |
| **Spelunky** | 8–16 templates per room type | 4×4 grid, random-walk solution path, filler rooms | [Kazemi](https://tinysubversions.com/spelunkyGen/), [Part 2](https://tinysubversions.com/2013/10/spelunky-generator-lessons-part-2-room-generation/index.html) |
| **Unexplored** | ~5,000 grammar rules in ~50 modules; set pieces | Graph on a 5×5 node grid, 24 major cycle types, lock/key; graph → tiles → shapes (cellular automata for caves) | [Boris the Brave](https://www.boristhebrave.com/2021/04/10/dungeon-generation-in-unexplored/) |
| **The Riftbreaker** (outdoor, like ours) | Tiles ≥ 128×128 m with painted blend zones and spawn points; prop prefabs | Simplified Wang tiling with edge matching and 90° rotations; prefab scatter by seed; resource placement under rules; spawn chosen near the minimum resources | [Game Developer, *Systematic Chaos*](https://www.gamedeveloper.com/design/systematic-chaos---procedural-map-generation-in-the-riftbreaker) |
| **Left 4 Dead** | Geometry fully hand-made; designer-placed *possible* item groups and weapon caches | Population only: wanderers, mobs, specials, bosses, which item groups exist | [Booth 2009, *The AI Systems of Left 4 Dead*](https://cdn.fastly.steamstatic.com/apps/valve/2009/ai_systems_of_l4d_mike_booth.pdf) |

### 3.1 Details worth copying

**Validation in shipped games.**
- **Diablo 1** restarts generation when the walkable area is below a threshold (rising per level),
  stairs can't be placed, Catacombs has < 700 tiles or Caves < 600 floor tiles, or a "lockout"
  check finds the dungeon isn't fully walkable.
  [Boris the Brave](https://www.boristhebrave.com/2019/07/14/dungeon-generation-in-diablo-1/)
- **Spelunky** (per a modding write-up, not the developer) removes edge tiles and retries when a
  level is unsolvable, then regenerates from scratch after repeated failures.
  [Kazemi, modding tutorial](https://www.tinysubversions.com/2010/01/tutorial-modding-spelunkys-level-generator/index.html)
- **Path of Exile** generates thousands of levels in batch and reads the averages (monster and
  chest counts) to keep areas "within scope".
  [PoE interview](https://pathofexile.com/forum/view-thread/1654235)
  **Inference:** copy this. Build a CLI that generates 1,000 seeds and prints histograms of each
  metric in §5.

**Left 4 Dead flow distance.**
- Flow distance = travel distance from the start safe room to each nav area; following the rising
  gradient always reaches the exit. Spawns use the **Active Area Set**, only in areas **not
  potentially visible** to any survivor.
- Mobs every 90–180 s on Normal, 75% from *behind*; Boomers ahead, Smokers above. Bosses every N
  units along the escape route ± random; Tank/Witch/Nothing shuffled, no repeats. Major threats are
  withheld while estimated survivor intensity is too high.
- Items are designer-placed candidates; designer placement "allows visual storytelling" (Booth).

[Booth 2009](https://cdn.fastly.steamstatic.com/apps/valve/2009/ai_systems_of_l4d_mike_booth.pdf),
[Valve wiki, flow distance](https://developer.valvesoftware.com/wiki/Sorting_out_navigation_flow)

**Inference:** this is directly applicable. Compute a flow field (a Dijkstra map) from spawn and
from each extraction point. Use it for patrol placement, dynamic spawns ("behind, not visible") and
loot tiers (deeper = better). Keep the loot container *slots* authored inside POI prefabs, and let
the generator choose which slots are filled.

**XCOM 2's lesson.** Enemy Unknown's earlier procedural generation was "far too random" and
"placed items with no real strategic benefit". XCOM 2 therefore made *cover-bearing parcels* the
unit of randomness.
[GameRant](https://gamerant.com/xcom-2-procedural-level-detail/)

### 3.2 Helldivers 2: what is actually known (thin source)

- Creative director Johan Pilestedt confirmed "procedural generation" and terrain deformation in a
  Reddit reply in January 2024.
  [GamingBolt](https://gamingbolt.com/helldivers-2-features-terrain-deformation-and-procedural-generation)
  The article doesn't quote his wording.
- Community wiki, observed behaviour (not developer documentation):
  - **Randomly generated maps:** Expedition-style missions use randomly generated maps; some modes
    (Eradicate, Evacuation) use fixed maps.
  - **Slot competition:** Minor POIs compete for space with Outposts, Nests, Encampments and
    Optional Objectives, so more objectives means fewer mPOIs.
  - **Biome effect:** biomes reduce POI density; dense trees and lakes "leave little room".
  - **Placement order:** mPOIs are attempted in a priority order, and in most biomes there is
    generally one of each layout per map.
  - **Size:** the maximum map radius is 400 m.
  - **City tiles:** city biomes first generate candidate city tiles.
  
  [helldivers.wiki.gg, *Minor Places of Interest*](https://helldivers.wiki.gg/wiki/Minor_Places_of_Interest)
- **Static spawns:** static enemy spawns sit around POIs, outposts and objectives.
  [helldivers.wiki.gg, *Spawn Mechanics (archive)*](https://helldivers.wiki.gg/wiki/Spawn_Mechanics/Archive)
- **Not found:** any Arrowhead talk or post-mortem on the generator pipeline. Pages that claim
  details beyond the above are SEO filler.
- **Inference from these observations.** Terrain + biome → stamp **mission-critical prefabs**
  (objectives, outposts) first → fill free space with **minor-POI prefabs** by priority, rejecting
  overlaps/misfits → enemies attach to the stamps. Copy this "stamp by priority into free space"
  model for the mission map.

### 3.3 Why hybrid (prefab + procedural placement) wins

Every source above converges on the same split.
- **Hand-authored:** anything where the *local* geometry decides fights: rooms, parcels, POIs,
  set pieces, cover arrangements.
- **Generated:** *which* pieces, *where*, *how they connect*, and surface variation.
- Reasons stated in the sources:
  - XCOM couldn't get pure generation "convincing and mechanically interesting".
    [Game Developer](https://www.gamedeveloper.com/design/jake-solomon-explains-the-careful-use-of-randomness-in-i-xcom-2-i-)
  - DRG's designer tunes each room for traversal and wayfinding, and replays it per class.
    [DRG post](https://devtrackers.gg/deep-rock-galactic/p/8cd5ca9c-below-decks-at-ghost-ship-cave-generation-in-deep-rock-galactic)
  - L4D prefers designer-placed item candidates for storytelling.
    [Booth](https://cdn.fastly.steamstatic.com/apps/valve/2009/ai_systems_of_l4d_mike_booth.pdf)

**Inference: for this project.** Author **POI templates** as small JSON fragments in the same
schema as the map document. Each template holds buildings, walls, loot slots, patrol stubs, *gate*
points where roads attach, a footprint, and a required flat pad. The generator places templates,
connects their gates and scatters between them. Templates can carry internal randomiser slots, like DRG's orbs: "rock here 40%", "crate stack A or B".

---

## 4. Cover and obstacle scattering

- **Spacing.** Use Poisson disc with a variable radius r(x) from a density map.
  [Bridson](https://www.cs.ubc.ca/~rbridson/docs/bridson-siggraph07-poissondisk.pdf)
  Use separate layers per class: large rocks (r ≈ 8–15 m), cover props (r ≈ 3–6 m), small debris
  (r ≈ 1.5 m). Each layer rejects candidates inside the footprint of earlier layers.
  (The radii are inference.)
- **Tile substitution.** Diablo never uses a substitution tile twice too close together.
  [Boris](https://www.boristhebrave.com/2019/07/14/dungeon-generation-in-diablo-1/)
  **Inference:** apply the same rule to prop variants. Use a minimum same-model distance of about 10 m.
- **Clustering.** Poisson disc alone looks uniform and artificial.
  **Inference:** two-level scatter: cluster *parents* by Poisson disc at r ≈ 20 m, then 2–6
  *children* within 2–5 m of each, spaced 1.5 m. Rocks and props in real terrain clump.
- **Density map (inference).** Build `density = f(distance to road, distance to POI, region theme,
  slope, noise)` with these rules:
  - **zero** on road and lane corridors, with a corridor half-width of 3–4 m;
  - **high** in a ring 8–25 m around POIs, where approach cover matters;
  - **low** in open fields that are meant to feel dangerous to cross.
- **Cover placed against sightlines (inference).**
  - Along each graph route, sample every 10–15 m. If the nearest cover from that sample is more than
    about 12 m away, add a cover object offset 3–6 m *sideways* from the lane, never in it.
  - On POI approach edges, add cover facing the POI centre: a low wall oriented perpendicular to the
    line toward the POI.
  - This matches the "arena", "chokepoint" and "sniper location" patterns, which are defined by
    their relation to cover and lines of fire.
    [Hullett & Whitehead](https://eis.ucsc.edu/papers/khullett-fdg-doccon-camera-ready.pdf)
- **Forests as soft boundaries (inference).**
  - Make the map rim and the Voronoi region borders a band of dense trees, 10–25 m deep, with gaps
    only where graph edges cross.
  - Trees block sight and slow movement without looking like an invisible wall, so they double as
    sightline breakers between POIs.
  - Riftbreaker paints prop prefabs into masked areas so that the mask is always filled; its tiles
    hand-define where the fill goes. [Riftbreaker](https://www.gamedeveloper.com/design/systematic-chaos---procedural-map-generation-in-the-riftbreaker)

---

## 5. Validation and scoring

### 5.1 Reachability

- **Inference.** Build a walk grid at 1 m from the slope classes, water depth and the footprints
  of blocking elements. Flood fill from player spawn; every POI gate, loot container (within 1.5 m),
  extraction, patrol waypoint and enemy spawn must be reached. Fill or connect unreachable walkable
  pockets > ~20 m²: players can't tell a pocket is sealed, but loot or enemies can land inside.
- This is the same check as Diablo's "lockout" check.
  [Boris](https://www.boristhebrave.com/2019/07/14/dungeon-generation-in-diablo-1/)

### 5.2 Route counts and chokepoints

- **Articulation points (cut vertices).** Use Tarjan's DFS low-link algorithm, O(V+E).
  [Wikipedia: Biconnected component](https://en.wikipedia.org/wiki/Biconnected_component)
- **Edge-disjoint paths.** By Menger's theorem, the number of edge-disjoint s–t paths equals the
  minimum s–t edge cut. Compute it with unit-capacity max flow (repeated BFS augmentation).
  [Wikipedia: Menger's theorem](https://en.wikipedia.org/wiki/Menger%27s_theorem)
- **Inference: two levels to check.**
  1. **The abstract graph.** No important node may be an articulation point, except a deliberately
     single-entry POI. The spawn → each extraction cut must be ≥ 2 (≥ 3 for the extraction map's
     main extraction).
  2. **The walk grid.** A graph edge can still be a physical 4 m gap. Measure the "width" of each
     route as the minimum distance-transform value along the A* path. Flag widths below 3 m unless
     the chokepoint is intended.

### 5.3 Sightlines

- **Grid ray casting.** Use Amanatides & Woo DDA traversal.
  [Amanatides & Woo 1987](http://www.cse.yorku.ca/~amana/research/grid.pdf)
- **Inference: the method.**
  1. From about 300–600 walkable sample points (Poisson, r ≈ 8 m), cast 32 rays at an eye height of
     1.6 m.
  2. Each ray stops when the terrain height plus blocker height exceeds the eye line (interpolated
     toward a target height of 1.2 m), or at 80 m.
  3. Record the free length.
  
  The outputs are:
  - **a histogram of sightline lengths**;
  - **openness per point** (the mean ray length);
  - **a "long-lane" mask** (rays > 50 m).
  
  Targets are in §8. Long lanes should exist only where you placed them deliberately: a field you
  have to cross, the river valley.
- **Precedent.** Search-based FPS map research scores maps by simulated or estimated fight
  properties. Cardamone et al. evolve FPS maps for average fighting time.
  [Cardamone et al. 2011](https://core.ac.uk/download/132619519.pdf).
  **Inference:** sightline statistics are a cheap proxy for that without bots.

### 5.4 Cover coverage

- **Inference.** For route and POI-ring samples, take the distance to the nearest cover (any blocker
  ≥ 1 m tall). Metrics: % of route samples with cover within 8 m, and the **exposed run** (longest
  route stretch with no cover within 8 m), capped at ~25–30 m except in designated open fields.

### 5.5 Spawn fairness

- **Inference.** Multiple squads (rim spawns): pairwise ≥ 70 m; flow distance (§3.1) to the nearest
  POI within ±20% across spawns; nearest-extraction flow distance within ±25%; no spawn visible
  from another (§5.3 rays). Single squad: spawn → extraction flow distance ≥ 100 m, and no patrol
  sees the spawn.

### 5.6 Reject-and-retry vs repair; search-based PCG

- **Shipped practice:** Diablo restarts on failure; Spelunky first repairs (removes tiles), then
  restarts. [Boris](https://www.boristhebrave.com/2019/07/14/dungeon-generation-in-diablo-1/),
  [Kazemi](https://www.tinysubversions.com/2010/01/tutorial-modding-spelunkys-level-generator/index.html)
- **Search-based PCG** (generate and test with a fitness function, including evolutionary search)
  is a recognised approach.
  [Togelius et al. 2011, *Search-based Procedural Content Generation: A Taxonomy and Survey*](https://julian.togelius.com/Togelius2011Searchbased.pdf).
  For FPS maps it has been used with fight-time fitness.
  [Cardamone et al.](https://core.ac.uk/download/132619519.pdf)
- **Inference: verdict.**
  - **Repair** local defects: unreachable pocket → fill; missing cover → add; too-long sightline → add a blocker.
  - **Reject** structural failures: graph cut < 2, POIs can't fit, the river cuts the map without a ford.
  - **Generate-and-pick:** K = 8–20 candidates from sub-seeds, keep the best score: a 1-generation
    "search" with most of the benefit. A full evolutionary algorithm is **overkill** in the browser;
    use it only offline to curate good seeds.

---

## 6. Constraint methods: WFC, model synthesis, grammars

- **WFC.** [mxgmn/WaveFunctionCollapse](https://github.com/mxgmn/WaveFunctionCollapse).
  Model synthesis is Paul Merrell's earlier, related method.
  [Merrell, *Model synthesis*](https://paulmerrell.org/model-synthesis/)
- **Where it fails.** WFC "doesn't have any global structure". Large outputs "look very samey".
  Without a path constraint, it "will often generate a bunch of disconnected rooms".
  Fixes: a global **path constraint**; **pinned tiles** (entrances, pre-authored content, a
  boundary to fill); **per-area runs** with different settings, as Caves of Qud does.
  [Boris the Brave, *WFC tips and tricks*](https://www.boristhebrave.com/2020/02/08/wave-function-collapse-tips-and-tricks/)
- **Inference: where it fits here.**
  - Building **interiors**, wall/fence runs inside a POI footprint, and ground-tile detail
    (for example, painted transitions on the 1 m tile grid).
  - Always run it *inside* a footprint whose gates are pinned. Never use it for the 200 m layout.
- **Edge-matched tiles.** These are the simple cousin of WFC.
  - Riftbreaker solves a simplified Wang-tile problem at the 128 m tile scale.
    [Riftbreaker](https://www.gamedeveloper.com/design/systematic-chaos---procedural-map-generation-in-the-riftbreaker)
  - PoE's outdoor areas are "defined by tile edges".
    [PoE](https://pathofexile.com/forum/view-thread/1998012)
  - Inference: with a 200 m map, a 4 × 4 grid of 50 m tiles would be the Riftbreaker approach. It is
    viable only if you have the art budget for many authored tiles.
- **Graph grammars** (Unexplored) give the strongest control over cycles, locks and keys.
  [Boris](https://www.boristhebrave.com/2021/04/10/dungeon-generation-in-unexplored/)
  **Inference:** for 3–6 POIs, a handful of hand-coded rules does the same job without a grammar
  engine. Examples: "add a loop between spawn and extraction"; "place the key objective on the far
  side of the loop".
- **L-systems / road grammars.** These suit city street networks, which this map doesn't have.
  **Inference:** at 200 m with about 6 nodes, A* routes plus a road-reuse bonus (Wildlands) are
  simpler and terrain-aware. Skip L-systems.

---

## 7. Pitfalls

- **Noise soup.** Unstructured noise gives no landmarks and no purpose.
  - XCOM's Enemy Unknown generation was "far too random".
    [GameRant](https://gamerant.com/xcom-2-procedural-level-detail/)
  - **Fix:** the graph first, with noise only as modulation.
- **Unreachable pockets / softlocks.** Fix with flood fill + repair (§5.1). Unexplored keeps the
  lock-key relationship data in the output so that the game can fix a blocked progression at runtime.
  [Boris](https://www.boristhebrave.com/2021/04/10/dungeon-generation-in-unexplored/)
- **Uniform randomness.** Fix with clustering, density maps, variant spacing and soft regions (§4).
- **Trees, not loops.** Fix with cyclic structure (§2.3).
  [Unexplored](https://www.gamedeveloper.com/design/unexplored-s-secret-cyclic-dungeon-generation-)
- **Same scale everywhere (inference).**
  - Mix the scales deliberately: one big landmark (a tower, a dam, a wreck) visible from most of the
    map, 3–5 medium POIs, and lots of small cover.
  - Vary plateau size and open-field size, and make one field clearly bigger than the others.
- **No landmarks (inference).** Place 1–2 tall landmark prefabs on high ground near the map centre
  or the region borders, and verify with §5.3 that they are visible from at least 60% of samples.
  Theme each Voronoi region.
- **Repetition across seeds.** PoE found that changes have unexpected effects, so keep batch
  statistics. [PoE](https://pathofexile.com/forum/view-thread/1654235)
  Diablo spaces out repeated variants. [Boris](https://www.boristhebrave.com/2019/07/14/dungeon-generation-in-diablo-1/)
- **Browser performance (inference; rough operation counts, not measured).** Grids are small
  (height 101² ≈ 10k, tiles/walk 200² = 40k). Noise < 5 ms; A* for ~12 edges < 20 ms with a binary
  heap; rays 500 × 32 × 80 ≈ 1.3M DDA steps ≈ 10–30 ms; flood fill / distance transform a few ms.
  One candidate ≈ 50–150 ms, so K = 10 fits in ~1–1.5 s. Run it in a **Web Worker** with typed
  arrays, no per-cell objects. Hydraulic erosion (70k × 30 steps) would roughly double the cost for
  little visible gain.
- **Determinism (inference).** Derive a sub-seed per stage (`hash(seed,"poi")`, `hash(seed,"scatter")`)
  so a scatter tweak doesn't reshuffle POIs. Never use `Math.random()` or order-dependent `Set`/key
  iteration beyond insertion order.

---

## 8. Recommended pipeline (inference unless cited)

Shared conventions:
- Map 200 × 200 m. Height grid H: 101 × 101 `Float32Array`, 2 m step.
- Ground tiles T: 200 × 200 `Uint8Array`. Walk grid W: 200 × 200 `Uint8Array`
  (0 blocked, 1 walk, 2 ford).
- All stages read a stage RNG `rng(stage)` derived from the map seed.

### 8.1 Shared steps

1. **Params and seed.** Choose the map type and the biome theme.
2. **Macro relief.** `fbm(p/120 m, 2 octaves)`, domain warp amplitude 15 m, `pow(e, 1.3)`;
   height 0–12 m; optional +4 m rim lift in the outer 15 m.
   [Red Blob](https://www.redblobgames.com/maps/terrain-from-noise/), [IQ](https://iquilezles.org/articles/warp/)
3. **POI placement.** Best-candidate with hard rules: ≥ 20 m from the edge, min spacing (see
   variants), pad slope variance under budget.
4. **POI pads.** Flatten each footprint to its mean height; smoothstep blend 6 m outward.
5. **Graph.** Nodes = spawn(s), POI gates, extractions, 2–4 junctions (Poisson r = 40 m in empty
   space). Delaunay ([delaunator](https://github.com/mapbox/delaunator)) → Gabriel → MST → add
   Gabriel edges shortest-first until the §5.2 targets hold.
6. **River (optional, 50%).** Edge-to-edge random walk ≥ 25 m from every POI, Chaikin ×2; width
   6–10 m, depth 1.5 m, banks 4 m. 2 fords at graph-edge crossings (depth 0.4 m, width ×1.5);
   other crossings get a bridge prefab or are dropped from the graph.
7. **Terracing.** Quantise relief *outside pads and roads* to 2.5 m steps; level edges become
   cliffs; ramps (8 m wide, ≤ 25% grade) at graph crossings plus ≥ 1 extra per plateau; every
   plateau has ≥ 2 ramps unless tagged `nest`.
8. **Road carve.** For each graph edge: A* on H with the §2.4 cost, string-pull, Chaikin. Then
   flatten 5 m wide with 3 m shoulders and paint T. Minor edges become 3 m dirt paths.
9. **Slope clamp.** Thermal erosion, 10–20 iterations, talus 0.6 m per 2 m cell (inference: 30% grade).
   Pads, roads and river cells are locked.
   [Olsen](https://web.mit.edu/cesium/Public/terrain.pdf)
10. **Stamp prefabs.** In priority order: objectives/POIs, then outposts, then minor POIs, then
    landmarks. Reject any stamp that overlaps or doesn't fit (the Helldivers-style model, §3.2).
11. **Soft boundaries.** Tree bands on the rim (15 m) and on Voronoi region borders (10 m), with
    gaps at graph edges.
12. **Scatter.** Density map (§4); layers rocks r = 10 m, clusters (parent r = 20 m, 2–6
    children), cover props r = 4 m, debris r = 1.5 m; same-model spacing ≥ 10 m.
13. **Cover pass.** Along routes, add sideways cover wherever an exposed run would exceed 25 m.
14. **Population.** Flow fields from spawn and extractions; loot slots filled by flow depth;
    patrol routes along graph edges and POI loops.
    [Booth](https://cdn.fastly.steamstatic.com/apps/valve/2009/ai_systems_of_l4d_mike_booth.pdf)
15. **Validate and score** (§5). Repair local defects; reject structural ones.
16. **Pick the best of K = 10 candidates**, then serialise to the map JSON.

### 8.2 Extraction-map variant

- **POIs.** 3–5, min spacing 55 m (4 POIs) or 45 m (5). Exactly one high-tier POI within 40 m of
  the centre (best loot, most exposure); the others in a ring.
- **Extractions.** 2–3 in the rim zone (15–30 m from the edge), pairwise ≥ 90 m, each with ≥ 2
  approach routes.
- **Graph targets.** No articulation point among POIs/extractions; every POI on a cycle;
  spawn → each extraction edge-cut ≥ 2; centre POI degree ≥ 3.
- **Sightline targets (start values).** Median 20–30 m; 90th percentile ≤ 55 m; at most one
  deliberate long lane ≥ 70 m (a field or the river).
- **Cover:** ≥ 70% of route samples have cover within 8 m; exposed run ≤ 30 m.
- **Spawn fairness:** if there are multiple squads, apply §5.5.

### 8.3 Mission-map variant (Helldivers-style)

- **Objectives.** 1 main (≥ 80 m flow distance from insertion) plus 1–2 sub-objectives.
  2–4 outposts, each a prefab with walls, a patrol loop and a static enemy spawn, placed so every
  insertion → main-objective route passes within 40 m of one or offers a detour around it
  (mirrors the stamp-and-attach observations in §3.2; the rule itself is inference).
- **Minor POIs.** Fill the remaining free space by priority until it runs out, the wiki-described
  behaviour scaled down.
  [helldivers.wiki.gg](https://helldivers.wiki.gg/wiki/Minor_Places_of_Interest)
- **Patrol lanes.** These are graph edges between outposts, sampled as waypoint lists every 15 m.
  Each lane must cross at least one player route.
- **Extraction hold-out arena.** A ~40 × 40 m prefab on flat ground, ≥ 60 m from the main
  objective: central landing pad, 3–4 cover clusters at 10–15 m radius, one optional single-ramp
  `nest`. ≥ 3 enemy approach lanes ≥ 90° apart (validate: rim → arena edge-disjoint count ≥ 3).
  Wave spawns sit outside the arena's visible set, per the L4D "not visible" rule. [Booth](https://cdn.fastly.steamstatic.com/apps/valve/2009/ai_systems_of_l4d_mike_booth.pdf)
- **Sightline targets.** Slightly longer than the extraction map (median 25–35 m), because enemies
  are the AI and players need warning distance.

### 8.4 Pseudocode

**Poisson disc (Bridson, variable radius optional)**
[Bridson 2007](https://www.cs.ubc.ca/~rbridson/docs/bridson-siggraph07-poissondisk.pdf)
```js
function poisson(rng, w, h, rFn /* (x,y)=>r */, rMin, k = 30, reject = () => false) {
  const cell = rMin / Math.SQRT2, gw = Math.ceil(w / cell), gh = Math.ceil(h / cell);
  const grid = new Int32Array(gw * gh).fill(-1), pts = [], active = [];
  const add = (x, y) => { grid[(y / cell | 0) * gw + (x / cell | 0)] = pts.length;
                          active.push(pts.length); pts.push([x, y]); };
  add(rng() * w, rng() * h);
  while (active.length) {
    const ai = (rng() * active.length) | 0, [px, py] = pts[active[ai]], r = rFn(px, py);
    let found = false;
    for (let t = 0; t < k; t++) {
      const a = rng() * 2 * Math.PI, d = r * (1 + rng());
      const x = px + Math.cos(a) * d, y = py + Math.sin(a) * d;
      if (x < 0 || y < 0 || x >= w || y >= h || reject(x, y)) continue;
      const rx = rFn(x, y), span = Math.ceil(Math.max(rx, r) / cell);
      const gx = x / cell | 0, gy = y / cell | 0; let ok = true;
      for (let j = Math.max(0, gy - span); ok && j <= Math.min(gh - 1, gy + span); j++)
        for (let i = Math.max(0, gx - span); i <= Math.min(gw - 1, gx + span); i++) {
          const q = grid[j * gw + i]; if (q < 0) continue;
          const dx = pts[q][0] - x, dy = pts[q][1] - y;
          if (dx * dx + dy * dy < Math.min(rx, rFn(...pts[q])) ** 2) { ok = false; break; }
        }
      if (ok) { add(x, y); found = true; break; }
    }
    if (!found) active.splice(ai, 1);
  }
  return pts;
}
// One point per grid cell is safe as long as rFn(x,y) >= rMin everywhere (cell diagonal = rMin).
// Large rFn/rMin ratios make the neighbour span wide; then a coarser grid with per-cell lists is faster.
```

**Graph with loops (Gabriel ⊂ Delaunay → MST → add back until robust)**
```js
function buildGraph(nodes, important, s, targets) {
  const del = Delaunator.from(nodes);            // mapbox/delaunator
  let edges = uniqueEdges(del).filter(([a, b]) => isGabriel(a, b, nodes));
  edges.sort((e, f) => len(e) - len(f));
  const g = kruskalMST(nodes.length, edges);     // union-find
  for (const e of edges) {
    if (g.has(e)) continue;
    if (robust(g, important, s, targets)) break;
    g.add(e);
  }
  return robust(g, important, s, targets) ? g : null; // null → reject seed
}
function robust(g, important, s, targets) {
  const cut = articulationPoints(g);              // Tarjan low-link
  if (important.some(n => cut.has(n) && !n.singleEntry)) return false;
  return targets.every(t => edgeDisjointPaths(g, s, t) >= t.minRoutes); // unit max-flow
}
function isGabriel(a, b, P) {   // no other point inside the circle with diameter ab
  const mx = (P[a][0] + P[b][0]) / 2, my = (P[a][1] + P[b][1]) / 2, r2 = dist2(P[a], P[b]) / 4;
  return P.every((p, i) => i === a || i === b || dist2(p, [mx, my]) >= r2);
}
```

**A\* path carve into the height grid**
[Red Blob A\*](https://www.redblobgames.com/pathfinding/a-star/introduction.html),
cost idea from [Wildlands](https://80.lv/articles/procedural-world-building-in-ghost-recon-wildlands/)
```js
function carveRoad(H, N, step, from, to, roadMask, opt) {
  const cost = i => {
    const s = slopeAt(H, N, i) / step;                       // rise over run
    let c = 1 + opt.wSlope * s * s + (opt.blocked[i] ? 1e6 : 0);
    if (roadMask[i]) c *= opt.reuse;                         // e.g. 0.3: join the network
    return c;
  };
  const path = aStar(N, N, idx(from), idx(to), cost, octile); // binary-heap A*, 8-neighbour
  let poly = chaikin(stringPull(path.map(toWorld), losOnGrid), 2);
  const prof = smooth1D(poly.map(p => sampleH(H, p)), 5);    // longitudinal profile
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const p = [i * step, j * step], { d, t } = nearestOnPolyline(poly, p);
    const hw = opt.width / 2;
    if (d > hw + opt.shoulder) continue;
    const target = lerpProfile(prof, t);
    const w = d <= hw ? 1 : 1 - smoothstep(hw, hw + opt.shoulder, d);
    H[j * N + i] = lerp(H[j * N + i], target, w);
    if (d <= hw) roadMask[j * N + i] = 1;
  }
  return poly;  // → JSON roads[] polyline; also paint 1 m ground tiles within hw
}
```

**Terracing with ramps**
(base formula: [Red Blob](https://www.redblobgames.com/maps/terrain-from-noise/))
```js
function terrace(H, N, stepH, locked, soft = 0.15) {
  for (let i = 0; i < N * N; i++) {
    if (locked[i]) continue;
    const q = H[i] / stepH, k = Math.floor(q), f = q - k;
    // soft step: flat treads, steep risers
    H[i] = (k + smoothstep(0.5 - soft, 0.5 + soft, f)) * stepH;
  }
}
function addRamp(H, N, step, a, b, width) {     // a on lower tread, b on upper tread
  const ha = sampleH(H, a), hb = sampleH(H, b);
  forCellsNearSegment(N, step, a, b, width / 2 + 2, (i, t, d) => {
    const target = lerp(ha, hb, t);
    const w = d <= width / 2 ? 1 : 1 - smoothstep(width / 2, width / 2 + 2, d);
    H[i] = lerp(H[i], target, w);
  });
}
// Ramp sites: where a graph road crosses a tread boundary (automatic, since roads are
// carved after terracing and locked), plus ≥1 extra per plateau at its longest edge
// facing a different graph node.
```

**Scatter with spacing and clusters**
```js
function scatter(rng, layers, density, footprints) {
  const placed = [];
  for (const L of layers) {                               // big → small
    const blocked = (x, y) => density(x, y) <= 0 || footprints.hits(x, y, L.radius);
    const parents = poisson(rng, 200, 200, (x, y) => L.r / Math.max(0.2, density(x, y)),
                            L.r, 30, blocked);
    for (const [x, y] of parents) {
      if (rng() > density(x, y)) continue;               // density as acceptance
      const n = L.cluster ? 2 + (rng() * (L.cluster - 1) | 0) : 1;
      for (let c = 0; c < n; c++) {
        const a = rng() * 6.283, d = c ? L.spread * (0.4 + rng() * 0.6) : 0;
        const px = x + Math.cos(a) * d, py = y + Math.sin(a) * d;
        if (blocked(px, py) || tooCloseSameModel(placed, px, py, L)) continue;
        const item = { type: L.pick(rng), x: px, y: py, rot: rng() * 6.283 };
        placed.push(item); footprints.add(item);
      }
    }
  }
  return placed;
}
```

**Validation**
```js
function validate(doc, type) {
  const W = buildWalkGrid(doc);                         // 1 m; slope class, water depth, blockers
  const reach = floodFill(W, doc.spawn);
  const fails = [], fixes = [];
  for (const p of [...doc.pois.flatMap(p => p.gates), ...doc.extractions,
                   ...doc.loot, ...doc.patrols.flat()])
    if (!reach.near(p, 1.5)) fails.push(["unreachable", p]);
  for (const pocket of walkablePockets(W, reach)) if (pocket.area > 20) fixes.push(["fill", pocket]);
  const G = doc.graph;
  if (!robust(G, G.important, G.spawn, G.targets)) fails.push(["graph"]);
  for (const e of G.edges) if (minClearance(W, e.path) < 3 && !e.choke) fixes.push(["widen", e]);
  const rays = sightlines(doc, poissonWalkable(W, 8), 32, 1.6, 80);   // DDA
  const cover = coverStats(doc, routeSamples(G, 12), 8);
  const score = scoreMetrics({ rays, cover, spawnFair: spawnFairness(doc, W) }, TARGETS[type]);
  return { ok: fails.length === 0, fails, fixes, score };
}
// Driver: for k in 0..K-1: d = generate(hash(seed,k)); v = validate(d);
// apply v.fixes once, re-validate; keep the best-scoring d with v.ok.
```

### 8.5 Data structures (summary)

- `H: Float32Array(101*101)`: heights. `locked: Uint8Array` marks pads, roads and river.
- `T: Uint8Array(200*200)`: ground-tile ids. `W: Uint8Array(200*200)`: walk classes.
- `graph: { nodes:[{id,x,y,kind,singleEntry?}], edges:[{a,b,path:[[x,y]],width,choke?}] }`.
  This is internal; exporting it as debug data next to the map JSON is useful.
- POI templates: `{ id, footprint:[[x,y]], pad:{r,maxSlope}, gates:[{x,y,dir}], elements:[…], lootSlots:[…], randomSlots:[{p, options}] }`,
  in the same element schema as the map document.
- A batch CLI writes one line of metrics per seed, so you can read the distributions
  (the PoE practice, [PoE](https://pathofexile.com/forum/view-thread/1654235)).

---

## 9. Where sources were thin

- **Helldivers 2:** no developer documentation; only Pilestedt's confirmation plus wiki observations (§3.2).
- **Ghost Recon Wildlands:** sources say "pathfinding", not A*; talk slides not found.
- **XCOM 2:** plot/parcel/PCP structure known; selection/validation logic may be in the GDC talk
  (Vault/YouTube), which I did not watch.
- **Path of Exile:** no transcript of the ExileCon world-gen talk; claims come from forum posts.
- **Deep Rock Galactic:** from a mirror of the "Below Decks" post; no automated validation described.
- **Spelunky:** probabilities and repair behaviour come from community/modding write-ups.
- **§8 numbers:** my starting values, not from any game; tune by playtest and batch histograms.
