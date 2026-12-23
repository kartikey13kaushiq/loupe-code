f() {
  while true; do
    case "$x" in
      a) go "$x" ;;
      -b | --bee)
        if [ 1 ]; then
          two
        fi
        break
      ;;
      *) break ;;
    esac
  done
  if [ -z "$1" ]; then return 1
  elif x; then
    three
  else
    four
  fi
}
