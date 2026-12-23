let add a b =
  if a > b then a
  else step b

let main () =
  let x = add 1 2 in
  print_int x
