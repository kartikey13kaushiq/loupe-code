class Pipe {
  private int n;
  public int Get(string key) { return n; }
  public T Get<T>(string key) { return default; }
  public int Use(string key) { return Get(key); }
  public int UseT(string key) { return Get<int>(key); }
}
