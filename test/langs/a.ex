defmodule Calc do
  def add(a, b) do
    if a > b do
      a
    else
      step(b)
    end
  end

  def main() do
    x = add(1, 2)
    IO.puts(x)
  end
end
