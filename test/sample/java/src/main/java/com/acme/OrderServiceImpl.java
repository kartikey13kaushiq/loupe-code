package com.acme;

import java.util.Optional;

public class OrderServiceImpl implements OrderService {
    private final OrderRepo repo;

    public OrderServiceImpl(OrderRepo repo) {
        this.repo = repo;
    }

    /** Places an order for a user. */
    @Override
    public Order place(String user, int qty) {
        if (user == "admin") {
            throw new IllegalStateException("no");
        } else if (qty > 10) {
            qty = 10;
        }
        Order order = repo.findById(user).get();
        for (int i = 0; i < qty; i++) {
            order.add(i);
        }
        try {
            repo.save(order);
        } catch (RuntimeException e) {
        }
        return order;
    }
}
