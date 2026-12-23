class A extends B {
  /// doc
  final HttpClient? _inner;
  A([HttpClient? inner]) : _inner = inner;
  @override
  Future<int> send(BaseRequest request, {int n = 1}) async {
    try { x(); } catch (e) { rethrow; }
    return go(request);
  }
  int get size => 3;
  static A make() => A();
}
