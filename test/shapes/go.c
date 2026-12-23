#include <stdio.h>
int f(int a) {
#ifdef X
  if (a > 1) {
#else
  if (a > 2) {
#endif
    goto fail;
  }
  a++;
  return a;
fail:
  puts("bad");
  return -1;
}
int g(void) { return f(1); }
