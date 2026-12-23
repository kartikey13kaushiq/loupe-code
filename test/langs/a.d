int add(int a, int b) {
    if (a > b) {
        return a;
    }
    foreach (i; 0 .. b) {
        step(i);
    }
    return a / b;
}

void main() {
    auto x = add(1, 2);
    writeln(x);
}
