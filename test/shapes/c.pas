unit C;
type
  TB = class(TObject)
  private
    FX: Integer;
  public
    constructor Create(A: Integer);
    function Esc(T: String; J: Boolean=false): String; overload;
    function Esc(T: String; D: TKind): String; overload;
  end;
  TC = class(TB)
    procedure Go;
  end;
implementation
constructor TB.Create(A: Integer);
begin
  FX := A;
end;
function TB.Esc(T: String; J: Boolean=false): String;
begin
  case T[1] of
    #13: Result := 'r';
    #10, #9: Result := 'n';
    else Result := T;
  end;
  if J then
    Exit
  else for i := 1 to 3 do begin
    Log(i);
  end;
end;
function TB.Esc(T: String; D: TKind): String;
begin
  Result := T;
end;
procedure TC.Go;
var L: TStringList;
begin
  L := TStringList.Create(3);
  L.Add('a' + Esc('x') +
    Esc('y'));
end;
end.
