def find(xs, t):
    for x in xs:
        if x == t:
            print("hit")
            break
    else:
        return None
    try:
        go(x)
    finally:
        close()
    return x
