defmodule Pipe do
  @spec clean(String.t(), integer) :: String.t()
  def clean(text, size) do
    text
  end

  def run(x) do
    x |> clean(3)
  end
end
