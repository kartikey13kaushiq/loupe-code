partial class Sql { void Go() { Info(1); } }
static class Ext { public static int Run(this Conn c, string s) { return 1; } }
class Use { void A(Conn c) { c.Run("x"); } }
