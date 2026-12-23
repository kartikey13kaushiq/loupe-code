import gleam/io

pub fn add(a: Int, b: Int) -> Int {
  case a > b {
    True -> a
    False -> step(b)
  }
}

pub fn main() {
  let x = add(1, 2)
  io.debug(x)
}
