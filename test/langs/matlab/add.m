function r = add(a, b)
    if a > b
        r = a;
        return
    end
    for i = 1:b
        step(i);
    end
    r = a / b;
end

function main()
    x = add(1, 2);
    disp(x);
end
