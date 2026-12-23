class Shape < Base
  def area(x, *rest)
    Log.info { "Writing #{x}" }

    v = case x
        when 1 then "a"
        when 2
          go(x)
        else
          "b"
        end
    y = if x > 3
          1
        else
          2
        end
    helper(x)
  end

  def helper(y)
    y
  end
end
