procedure Main is
   function Add (A : Integer; B : Integer) return Integer is
   begin
      if A > B then
         return A;
      end if;
      for I in 1 .. B loop
         Step (I);
      end loop;
      return A / B;
   end Add;
   X : Integer;
begin
   X := Add (1, 2);
end Main;
