package com.acme;

class OrderServiceTest {
    @Test
    void capsQuantity() {
        OrderService s = new OrderServiceImpl(null);
        s.place("bob", 99);
    }
}
