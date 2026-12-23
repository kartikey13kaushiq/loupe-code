int add(int a, int b) {
  if (a > b) {
    return a;
  }
  for (var i = 0; i < b; i++) {
    step(i);
  }
  return a ~/ b;
}

void main() {
  final x = add(1, 2);
  print(x);
}
