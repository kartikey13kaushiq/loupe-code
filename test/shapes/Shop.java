class Shop {
  private final int size;
  Shop(int size) { this.size = size; }
  int size() { return size; }
}
class Street {
  Shop open(int n) { return new Shop(n); }
  int count(Shop s) { int size = s.size(); return size; }
}
