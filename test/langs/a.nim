proc add(a: int, b: int): int =
  if a > b:
    return a
  for i in 0..b:
    step(i)
  return a div b

proc main() =
  let x = add(1, 2)
  echo x
