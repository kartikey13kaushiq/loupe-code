object A {
  def f(x: Any): String = x match {
    case i: Int if i > 2 => "big"
    case s: String => go(s)
    case _ => "other"
  }
  def go(s: String) = s
}
