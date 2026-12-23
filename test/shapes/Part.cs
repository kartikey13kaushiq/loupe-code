public abstract partial class Feed
#if HAVE_ASYNC
    : IAsyncDisposable
#endif
{
  /// <summary>
  /// <para>Skips a <see cref="Feed{T}" /> item.</para>
  /// </summary>
  /// <param name="a">x</param>
  public int Skip() { return 1; }
}
