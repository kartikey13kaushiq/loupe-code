Public Class A
  Public Function Go(x As Integer) As Integer
    Dim y = Outer(Inner(x), Other(2))
    If x > 3 Then
      Return y
    ElseIf x = 1 Then
      Return 1
    End If
    Return 0
  End Function
  Function Inner(z As Integer) As Integer
    Return z
  End Function
End Class
