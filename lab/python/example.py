"""Would a fifth picker help with my orders? Run: python lab/python/example.py"""
from pathlib import Path

from warehouse_lab import Lab

lab = Lab(folder=Path(__file__).resolve().parents[1] / "samples")
orders = {"file": "orders.csv"}

check = lab.check_orders(orders=orders)
print("orders readable:", check["ok"], check["summary"])

answer = lab.run(name="fifth picker", trial={"orders": orders, "pickers": 4}, variants=[{"name": "five pickers", "pickers": 5}], seeds=[1, 2, 3])
for setting in answer["settings"]:
    print(f'{setting["name"]}: {setting["metrics"]["orderLeadP90Min"]["mean"]} min until 9 of 10 orders are packed')
print(*answer["reading"], sep="\n")
print("evidence:", answer["id"])
print("page:", lab.report(id=answer["id"])["page"])
