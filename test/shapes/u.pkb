create or replace package body ut is
  function f(
    a varchar2,
    q varchar2 := ''''
  ) return varchar2 is
    l integer := case when a = 1
      then 2 else 3 end;
  begin
    loop
      if l > 3 then
        exit;
      end if;
      l := g(l);
    end loop;
    return l;
  end;
  function g(x integer) return integer is
  begin
    return x;
  end;
end;
