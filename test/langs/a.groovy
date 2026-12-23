int add(int a, int b) {
    if (a > b) {
        return a
    }
    for (i in 0..b) {
        step(i)
    }
    return a / b
}

def main() {
    def x = add(1, 2)
    println(x)
}
