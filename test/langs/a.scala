object Calc {
  def add(a: Int, b: Int): Int = {
    if (a > b) {
      return a
    }
    for (i <- 0 to b) {
      step(i)
    }
    a / b
  }

  def main(args: Array[String]): Unit = {
    val x = add(1, 2)
    println(x)
  }
}
