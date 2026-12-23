module Calc exposing (add, main)

add : Int -> Int -> Int
add a b =
    if a > b then
        a
    else
        step b

main =
    let
        x =
            add 1 2
    in
    text x
