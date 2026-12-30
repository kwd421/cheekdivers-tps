// Coatings sampled from the four R41 plates supplied with the brief.
// The worn graphite, ceramic insets and dark rubber share the field's
// existing finishes. Only glass, fasteners and the emitters catch light.
export const R41 = {
  rubber:"#272331", seal:"#393443", felt:"#514555", cloth:"#745e77",
  carbon:"#37323e", armour:"#4b4451", housing:"#65596a", plum:"#573557",
  grey:"#908a96", ceramic:"#d5d1d9", ivory:"#f0edf0", concrete:"#a9a3a0", toe:"#777177",
  hinge:"#898394", zinc:"#b6b5c1", window:"#765184", lamp:"#ec60da", core:"#ffb2f7",
  film:"#c47fbc", reflector:"#dfdce5",
};

const p=R41;
export const COATINGS = [
  [[p.rubber,p.seal,p.felt,p.cloth],.625],
  [[p.carbon,p.armour,p.housing,p.plum,p.grey,p.ceramic,p.ivory,p.film],1],
  [[p.hinge,p.zinc],1.25], [[p.window],2.25], [[p.lamp,p.core],3], [[p.reflector],4],
];
