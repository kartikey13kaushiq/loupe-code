add <- function(a, b) {
  if (a > b) {
    return(a)
  }
  for (i in 1:b) {
    step(i)
  }
  a / b
}

main <- function() {
  x <- add(1, 2)
  print(x)
}
