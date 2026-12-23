class Calc {
    /** Adds up. */
    fun add(a: Int, b: Int): Int {
        if (a > b) {
            return a
        }
        for (i in 0..b) {
            step(i)
        }
        return a / b
    }
}

fun main() {
    val x = Calc().add(1, 2)
    println(x)
}
