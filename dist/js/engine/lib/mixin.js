// Installs method groups written as object literals onto a class, exactly as
// if they were declared in the class body: getters stay getters (not read
// once), and members are non-enumerable like class methods.
export function mixin(Class, ...groups) {
  for (const group of groups)
    for (const [name, descriptor] of Object.entries(Object.getOwnPropertyDescriptors(group)))
      Object.defineProperty(Class.prototype, name, { ...descriptor, enumerable: false });
}
