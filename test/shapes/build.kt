fun slug(text: String, gap: Char = '-', skip: Set<Char> = setOf()): String = buildString {
  for (c in text) {
    if (c in skip) continue
    append(c)
  }
}
