#define OPEN(type) type
OPEN(int) twice(int a);
#define TWICE_SAFE(x) ((x) ? twice(x) : 0)
