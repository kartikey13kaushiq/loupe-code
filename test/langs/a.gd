extends Node

func add(a: int, b: int) -> int:
	if a > b:
		return a
	for i in range(b):
		step(i)
	return a / b

func main():
	var x = add(1, 2)
	print(x)
