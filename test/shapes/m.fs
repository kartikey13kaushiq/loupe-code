let rec fact n =
    if n <= 1 then 1
    else n * fact (n - 1)

let name x =
    match x with
    | 1 -> "one"
    | _ -> "many"
