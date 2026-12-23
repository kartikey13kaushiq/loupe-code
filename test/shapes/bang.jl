function fix!(xs, n)
    xs[1] = n
end
function go(xs)
    fix!(xs, 2)
end
