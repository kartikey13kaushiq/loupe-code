int f(int a) {
  jv_array_foreach(a, i, x) {
    if (x) return 1;
    if (y) break;
  }
#ifdef H
  return 2;
#else
  go();
  return 3;
#endif
}
