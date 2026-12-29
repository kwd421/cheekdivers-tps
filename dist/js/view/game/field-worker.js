// One generation per sortie. Only structured data crosses this boundary.
// Model slots, collision objects and the renderer stay with the map factory.
import { hd2FieldDocument } from "../../content/maps/mapgen/hd2-field.js";

globalThis.onmessage = ({ data: { seed, faction, job } }) => {
  try {
    globalThis.postMessage({ document: hd2FieldDocument(seed, { faction, job }) });
  } catch (error) {
    globalThis.postMessage({ error: error.message });
  }
};
