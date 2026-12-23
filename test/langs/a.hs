module Calc where

add :: Int -> Int -> Int
add a b =
  if a > b
    then a
    else step b

main :: IO ()
main = do
  let x = add 1 2
  print x
