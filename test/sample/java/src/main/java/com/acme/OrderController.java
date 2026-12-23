package com.acme;

@RestController
public class OrderController {
    private final OrderService orders;

    public OrderController(OrderService orders) { this.orders = orders; }

    @PostMapping("/orders")
    public Order create(@RequestBody String user) {
        return orders.place(user, 1);
    }
}
