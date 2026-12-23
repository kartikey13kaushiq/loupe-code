#!/bin/bash
add() {
  if [ "$1" -gt "$2" ]; then
    return 1
  fi
  for i in $(seq 1 "$2"); do
    step "$i"
  done
  echo $(( $1 / $2 ))
}

main() {
  x=$(add 1 2)
  echo "$x"
}

main
