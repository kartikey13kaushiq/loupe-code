CREATE FUNCTION add_num(a INT, b INT) RETURNS INT AS $$
BEGIN
  IF a > b THEN
    RETURN a;
  END IF;
  FOR i IN 1..b LOOP
    PERFORM step(i);
  END LOOP;
  RETURN a / b;
END;
$$ LANGUAGE plpgsql;

CREATE VIEW totals AS
SELECT user_id, add_num(x, y) AS n FROM orders WHERE paid = true;
