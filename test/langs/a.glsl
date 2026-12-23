float add(float a, float b) {
    if (a > b) {
        return a;
    }
    for (int i = 0; i < 4; i++) {
        step2(i);
    }
    return a / b;
}

void main() {
    float x = add(1.0, 2.0);
    gl_FragColor = vec4(x);
}
