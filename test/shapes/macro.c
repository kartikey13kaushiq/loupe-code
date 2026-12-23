#include "macro.h"
OPEN(int) twice(int a)
{
  if (a < 0) exit(1);
  return a * 2;
}
int four(int a) { return twice(twice(a)); }
