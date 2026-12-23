"""Works out what a basket costs."""
from .store import save_order, missing_name
import requests


def average(prices):
    return sum(prices) / len(prices)


def total(basket, discount=0, seen=[]):
    """Add up a basket and take off the discount."""
    amount = 0
    for item in basket:
        if item["qty"] <= 0:
            continue
        amount += item["price"] * item["qty"]
    if discount > 100:
        raise ValueError("discount too big")
    elif discount:
        amount = amount * (100 - discount) / 100
    return amount


async def checkout(basket, user):
    amount = total(basket)
    try:
        save_order(user, amount)
        rate = requests.get("https://rates.example/usd")
    except Exception:
        pass
    return amount


def safe(path):
    with open(path) as f:
        return f.read()
