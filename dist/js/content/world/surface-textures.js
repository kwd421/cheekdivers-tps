import floorPlanksURL from "../../../assets/textures/butter-house/bh_tex_floor_planks.png";
import wallPlasterURL from "../../../assets/textures/butter-house/bh_tex_wall_plaster.png";
import wallpaperURL from "../../../assets/textures/butter-house/bh_tex_wallpaper.png";
import tileGrassURL from "../../../assets/textures/beast-forest/tile_grass.webp";
import tileDirtPathURL from "../../../assets/textures/beast-forest/tile_dirt_path.webp";
import tileDirtRoadURL from "../../../assets/textures/beast-forest/tile_dirt_road.webp";
import tileRiverbankURL from "../../../assets/textures/beast-forest/tile_riverbank.webp";
import tileFieldSoilURL from "../../../assets/textures/beast-forest/tile_field_soil.webp";
import tileMudURL from "../../../assets/textures/beast-forest/tile_mud.webp";
import tileYardPackedURL from "../../../assets/textures/beast-forest/tile_yard_packed.webp";
import tileSmithyStoneURL from "../../../assets/textures/beast-forest/tile_smithy_stone.webp";
import tileWallTimberURL from "../../../assets/textures/beast-forest/tile_wall_timber.webp";
import tileWallPlasterURL from "../../../assets/textures/beast-forest/tile_wall_plaster.webp";
import tileHarborDirtURL from "../../../assets/textures/ground/tile_harbor_dirt.webp";
import tileGravelPathURL from "../../../assets/textures/ground/tile_gravel_path.webp";
import tileRailyardOchreURL from "../../../assets/textures/ground/tile_railyard_ochre.webp";
import tileParkPathURL from "../../../assets/textures/ground/tile_park_path.webp";
import tileConcreteURL from "../../../assets/textures/ground/tile_concrete.webp";
import tileQuarryGroundURL from "../../../assets/textures/ground/tile_quarry_ground.webp";
import tileTrackBallastURL from "../../../assets/textures/ground/tile_track_ballast.webp";
import fieldReliefURL from "../../../assets/textures/ground/field_relief.webp";

// Butter's house floor and walls (GPT Work, 2026-11-06, after the Trickcal
// beast-folk house CGs; averages #c18e49, #8f7b61, #e6cc98): seamless 1024²
// tiles, size = metres one tile covers. tile_*: the beast village ground and
// walls (Sol, GPT Work 2026-11-11, after the Trickcal beast-village and
// forest backgrounds).
// ground: its name in the map editor's tile brush (a ground tile).
export const TABLE = {
  field_relief: { url: fieldReliefURL, size: 3, data: true },
  bh_tex_floor_planks: { url: floorPlanksURL, size: 2 },
  bh_tex_wall_plaster: { url: wallPlasterURL, size: 2 },
  bh_tex_wallpaper: { url: wallpaperURL, size: 1.5 },
  tile_grass: { ground: "풀밭", url: tileGrassURL, size: 6 },
  tile_dirt_path: { ground: "흙 오솔길", url: tileDirtPathURL, size: 4 },
  tile_dirt_road: { ground: "흙길", url: tileDirtRoadURL, size: 6 },
  tile_riverbank: { ground: "강가 자갈", url: tileRiverbankURL, size: 5 },
  tile_field_soil: { ground: "밭흙", url: tileFieldSoilURL, size: 4 },
  tile_mud: { ground: "진흙", url: tileMudURL, size: 5 },
  tile_yard_packed: { ground: "다진 마당", url: tileYardPackedURL, size: 5 },
  tile_smithy_stone: { ground: "돌바닥", url: tileSmithyStoneURL, size: 3 },
  tile_wall_timber: { url: tileWallTimberURL, size: 2 },
  tile_wall_plaster: { url: tileWallPlasterURL, size: 2 },
  // ground/: harbour, railyard, clinic, quarry and concrete (GPT Work,
  // 2026-11-15). Sizes are trial: pebbles and stones about as large as on
  // tile_dirt_path (size 4).
  tile_sandy_road: { ground: "모랫길", url: tileHarborDirtURL, size: 6 }, // trial
  tile_gravel_road: { ground: "자갈길", url: tileGravelPathURL, size: 4 }, // trial
  tile_yard_dirt_road: { ground: "황톳길", url: tileRailyardOchreURL, size: 6 }, // trial
  tile_park_path: { ground: "공원길", url: tileParkPathURL, size: 4 }, // trial
  tile_quarry_ground: { ground: "채석장 바닥", url: tileQuarryGroundURL, size: 4 }, // trial
  tile_track_ballast: { ground: "철길 자갈", url: tileTrackBallastURL, size: 2 }, // trial: stones ~0.2 m
  // One concrete tile for every concrete floor and wall. mean: the tile's
  // measured average colour; a surface naming a colour (here, or the caller's)
  // is tinted so its average lands on that colour (materials.js
  // surfaceMaterial).
  tile_concrete: { ground: "콘크리트", url: tileConcreteURL, size: 4, mean: "#b4ab98" }, // trial size
  // 촌장집 지하실: the room kit's own grey floor and wall (world/map-basement.js).
  concrete_floor: { url: tileConcreteURL, size: 4, mean: "#b4ab98", color: "#666b70" },
  concrete_wall: { url: tileConcreteURL, size: 4, mean: "#b4ab98", color: "#8c9094" },
};
