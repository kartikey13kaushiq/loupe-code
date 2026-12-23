package com.acme;

import java.util.Optional;

public interface OrderRepo {
    Optional<Order> findById(String id);
    void save(Order order);
}
