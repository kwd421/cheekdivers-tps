import { packed } from "../pack.js";
import sionFace from "../../../assets/calls/sion-face.png";
import fleetCutIn from "../../../assets/calls/sion-fleet-cutin.webp";
export const MEDIA = packed("media", "cutin", {
  sionFace, fleetCutIn,
  eye: { width: 520, height: 290, x: 227, y: 160, flare: "M227 160m-170 0L220 153 227 100 234 153 397 160 234 167 227 220 220 167Z" },
  cut: { leg: 1 / 3, art: 0.8, aspect: 520 / 290, eyeX: 0.436, eyeY: 0.55, eyeAt: 0.3 },
});
