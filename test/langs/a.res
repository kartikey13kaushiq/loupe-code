let add = (a, b) => {
  if a > b {
    a
  } else {
    step(b)
  }
}

let main = () => {
  let x = add(1, 2)
  Js.log(x)
}
