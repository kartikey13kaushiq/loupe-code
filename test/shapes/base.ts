export class Fault {
  constructor(message: string) {
    this.message = message;
  }
}
export class Halt extends Fault {
  constructor() {
    super('halted');
  }
}
export function stop() { throw new Halt(); }
export function walk(n: number): number { if (n < 1) { return 0; } return walk(n - 1); }
