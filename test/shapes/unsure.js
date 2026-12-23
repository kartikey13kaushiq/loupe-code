export class Store {
  flush(all) { return all; }
}
export class Cache {
  flush(all) { return !all; }
}
export function stop(thing) {
  thing.flush(true);
}
