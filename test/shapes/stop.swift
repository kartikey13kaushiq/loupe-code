class Rope {
  internal init(length: Int) {
    self.length = length
  }
  func cut(at: Int) -> Rope {
    guard at > 0 else { fatalError("no") }
    return Rope(length: at)
  }
}
extension Rope {
  func half() -> Rope { return cut(at: 2) }
}
