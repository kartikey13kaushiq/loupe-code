int add(int a, int b) {
    if (a > b) {
        return a;
    }
    for (int i = 0; i < b; i++) {
        step(i);
    }
    return a / b;
}

int main(void) {
    int x = add(1, 2);
    printf("%d", x);
}
