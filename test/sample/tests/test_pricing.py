from shop.pricing import total


def test_total_adds_items():
    assert total([{"price": 2, "qty": 3}]) == 6


def test_total_discount():
    assert total([{"price": 10, "qty": 1}], 50) == 5
