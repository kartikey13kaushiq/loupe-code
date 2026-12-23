function add(a, b)
    if a > b
        return a
    end
    for i in 1:b
        step(i)
    end
    return a / b
end

function main()
    x = add(1, 2)
    println(x)
end
