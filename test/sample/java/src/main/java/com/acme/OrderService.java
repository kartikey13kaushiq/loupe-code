package com.acme;

import java.util.Optional;

/** Orders for the shop. */
public interface OrderService {
    Order place(String user, int qty);
}
