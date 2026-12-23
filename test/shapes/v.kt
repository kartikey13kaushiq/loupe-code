fun a(s: String): Int {
    val x = try {
        s.toInt()
    } catch (e: NumberFormatException) {
        0
    }
    return x
}
