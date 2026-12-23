unit A;
interface
type
  TA = class(TBase)
    procedure Go(X: Integer);
  end;
implementation
procedure TA.Go(X: Integer);
var i: Integer;
begin
  if (X > 1)
    or (X < 0) then begin
    DoIt(X);
    Exit;
  end else begin
    Other;
  end;
  for i := 0 to 3 do
    DoIt(i);
end;
end.
