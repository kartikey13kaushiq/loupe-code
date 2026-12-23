local function add(a, b)
  if a > b then
    return a
  end
  for i = 1, b do
    step(i)
  end
  return a / b
end

function main()
  local x = add(1, 2)
  print(x)
end
