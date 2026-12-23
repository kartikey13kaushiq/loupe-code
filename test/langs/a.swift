class Calc {
    /// Adds up.
    func add(_ a: Int, _ b: Int) -> Int {
        if a > b {
            return a
        }
        for i in 0..<b {
            step(i)
        }
        return a / b
    }
}

func main() {
    let x = Calc().add(1, 2)
    print(x)
}
