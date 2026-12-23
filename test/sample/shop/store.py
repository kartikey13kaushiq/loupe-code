import asyncio
import time


async def save_order(user, amount):
    time.sleep(1)
    query = f"INSERT INTO orders VALUES ('{user}', {amount})"
    return await run(query)


async def run(query):
    await asyncio.sleep(0)
    return query


def find(db, user):
    return db.execute("SELECT * FROM orders WHERE user = ?", (user,))
