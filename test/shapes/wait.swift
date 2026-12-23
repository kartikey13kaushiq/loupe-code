class Store2 {
  func load(key: String) async throws -> Int { return 1 }
  func all() async throws -> Int {
    let a = try await load(key: "x")
    return a
  }
}
