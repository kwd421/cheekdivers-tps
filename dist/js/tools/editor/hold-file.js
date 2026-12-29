// content/weapon-holds.js as the hold preview reads and writes it: its comment,
// then one table of plain numbers, booleans and objects of them (the poses). Reading takes back what writing produced
// (keys bare, a comma after every entry); anything else is refused, so a save
// never overwrites a file it could not read.
const HEAD = `// Weapon holds, written by the map editor's hold preview
// (tools/editor/hold-preview.js; ?edit=hold&weapon=<kind>): per weapon kind the
// body turn (rad, minus = to the holder's right), aimRaise (the share of the aim's raise it takes: 0 = held
// at the shoulder aimed or not; rules weapon-pose.js) and, on a GLB gun, the model's
// size and place, the firing hand's grip, the support hand's, the stock's end
// (long guns; the preview's stock fit) and the muzzle (metres on the held
// gun's node; the aim pose's), the elbows' sides, each hand's fit to the gun
// (hands, with wrist offset \`palm\`, joint bends \`curl\`, optional \`thumb\` spread
// and roll, \`trigger\` index travel in radians and \`triggerRest\` resting pad
// relative to the grip in weapon metres) and its stand / move / aim
// poses (view/actors/weapon-hold-poses.js). content/weapons.js lays these over the
// definitions; saved grips win over a GLB's Grip_R / Grip_L sockets. Edit in
// the preview and save; hand edits are kept as long as the shape stays.
export const WEAPON_HOLDS = `;
// A value on one line: numbers, booleans, number lists, and objects of them (a pose).
const inline = (value) => Array.isArray(value) ? `[${value.join(", ")}]`
  : value && typeof value === "object" ? `{ ${Object.entries(value).map(([key, v]) => `${key}: ${inline(v)}`).join(", ")} }` : String(value);
const line = (key, value) => value && typeof value === "object" && !Array.isArray(value)
  ? `    ${key}: {\n${Object.entries(value).map(([name, v]) => `      ${name}: ${inline(v)}`).join(",\n")},\n    }`
  : `    ${key}: ${inline(value)}`;
const plainValue = (value) => typeof value === "boolean" || Number.isFinite(value)
  || (Array.isArray(value) && value.every(Number.isFinite))
  || (value && typeof value === "object" && !Array.isArray(value) && Object.values(value).every(plainValue));

export function holdsText(holds) {
  return `${HEAD}{\n${Object.entries(holds).map(([kind, hold]) =>
    `  ${kind}: {\n${Object.entries(hold).map(([key, value]) => line(key, value)).join(",\n")},\n  },`).join("\n")}\n};\n`;
}

// The table in a weapon-holds.js text ({} for an empty or missing file);
// throws if it is not one this wrote.
export function readHolds(text) {
  if (!text.trim()) return {};
  const start = text.indexOf("export const WEAPON_HOLDS = ");
  if (start < 0) throw new Error("weapon-holds.js 형식이 아닙니다");
  const table = text.slice(start + "export const WEAPON_HOLDS = ".length).trim().replace(/;$/, "")
    .replace(/([{,]\s*)([A-Za-z_$][\w$]*)\s*:/g, '$1"$2":').replace(/,(\s*[}\]])/g, "$1");
  const holds = JSON.parse(table);
  if (!Object.values(holds).every(plainValue)) throw new Error("weapon-holds.js에 숫자가 아닌 값이 있습니다");
  return holds;
}
