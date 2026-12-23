fun cacheKey(a: Int): Int = a
fun find(all: List<Maker>): Int {
    val cacheKey = cacheKey(3)
    for (m in all) {
        val got = m.make() ?: continue
        return got
    }
    synchronized(lock) {
        if (cacheKey > 1) return 5
    }
    return 0
}
