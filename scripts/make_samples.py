"""Generate made-up messy exports from 4 pretend customer systems, plus the correct answers.

Run:  uv run python scripts/make_samples.py

Every value here is invented. The ground truth file says, for each source file,
which target table it belongs to and which target field(s) each column maps to
([] means the column should be ignored).
"""

from __future__ import annotations

import json
import random
import unicodedata
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "data" / "samples"
SEED = 42

FIRST = ["Aarav", "Diya", "Kabir", "Meera", "Rohan", "Ananya", "Vikram", "Isha", "Arjun", "Sara",
         "Liam", "Emma", "Noah", "Olivia", "Lukas", "Sophie", "Jonas", "Lena", "Mateo", "Lucia"]
LAST = ["Sharma", "Iyer", "Khan", "Reddy", "Nair", "Patel", "Menon", "Das", "Singh", "Rao",
        "Smith", "Brown", "Wilson", "Taylor", "Müller", "Schröder", "Weiß", "García", "López", "Fischer"]
CITIES_IN = ["Chennai", "Bengaluru", "Mumbai", "Pune", "Hyderabad", "Kochi"]
CITIES_DE = ["Berlin", "München", "Köln", "Hamburg", "Düsseldorf"]
REPS = ["Priya Natarajan", "Karthik S", "Deepa Raman"]


def rand_date(rng: random.Random, start: date, end: date) -> date:
    return start + timedelta(days=rng.randint(0, (end - start).days))


def email_for(first: str, last: str, rng: random.Random) -> str:
    clean = last.lower().replace("ü", "ue").replace("ö", "oe").replace("ß", "ss")
    clean = unicodedata.normalize("NFKD", clean).encode("ascii", "ignore").decode()
    dom = rng.choice(["example.com", "mail.test", "inbox.example"])
    return f"{first.lower()}.{clean}{rng.randint(1, 99)}@{dom}"


def indian_phone(rng: random.Random) -> str:
    n = f"{rng.randint(70000, 99999)}{rng.randint(10000, 99999)}"
    return rng.choice([f"+91 {n[:5]} {n[5:]}", f"0{n}", f"91-{n}", n])


def crm(rng: random.Random) -> tuple[pd.DataFrame, dict]:
    rows = []
    for i in range(1, 121):
        f, l = rng.choice(FIRST), rng.choice(LAST)
        rows.append({
            "Contact ID": f"C-{i:05d}",
            "Contact Name": f"{l}, {f}",
            "E-mail Address": email_for(f, l, rng) if rng.random() > 0.05 else "",
            "Mobile No.": indian_phone(rng),
            "Town": rng.choice(CITIES_IN),
            "Nation": "India",
            "Created On": rand_date(rng, date(2022, 1, 1), date(2026, 6, 30)).strftime("%b %d %Y"),
            "Owner": rng.choice(REPS),
            "Notes": rng.choice(["", "VIP", "call after 6pm", "prefers email", ""]),
        })
    truth = {
        "table": "customers",
        "columns": {
            "Contact ID": ["customer_id"], "Contact Name": ["last_name", "first_name"],
            "E-mail Address": ["email"], "Mobile No.": ["phone"], "Town": ["city"],
            "Nation": ["country"], "Created On": ["signup_date"], "Owner": [], "Notes": [],
        },
    }
    return pd.DataFrame(rows), truth


def pos(rng: random.Random) -> tuple[pd.DataFrame, dict]:
    codes = ["PAID"] * 8 + ["RFND", "CNCL", "PEND"]
    rows = []
    for i in range(1, 401):
        amt = round(rng.uniform(120, 25000), 2)
        rows.append({
            "Bill No": f"B{20240000 + i}",
            "Cust Ref": f"C-{rng.randint(1, 120):05d}",
            "Txn Date": rand_date(rng, date(2024, 1, 1), date(2026, 11, 30)).strftime("%d/%m/%Y"),
            "Amt (INR)": f"₹{amt:,.2f}",
            "Sts": rng.choice(codes),
            "Till": f"T{rng.randint(1, 6)}",
            "Cashier": rng.choice(["Ravi", "Sunita", "Manoj", "Asha"]),
        })
    truth = {
        "table": "orders",
        "columns": {
            "Bill No": ["order_id"], "Cust Ref": ["customer_id"], "Txn Date": ["order_date"],
            "Amt (INR)": ["amount", "currency"], "Sts": ["status"], "Till": [], "Cashier": [],
        },
    }
    return pd.DataFrame(rows), truth


def webshop(rng: random.Random) -> tuple[pd.DataFrame, dict]:
    states = ["completed"] * 7 + ["refunded", "canceled", "processing"]
    rows = []
    for i in range(1, 301):
        ts = datetime(2025, 1, 1, tzinfo=timezone.utc) + timedelta(minutes=rng.randint(0, 700_000))
        rows.append({
            "orderNumber": f"WS-{100000 + i}",
            "buyerId": f"u_{rng.randint(1000, 1999)}",
            "placedAt": ts.isoformat(),
            "totalCents": rng.randint(999, 499_999),
            "currencyCode": rng.choice(["USD", "USD", "EUR", "INR"]),
            "state": rng.choice(states),
            "utm_source": rng.choice(["google", "newsletter", "instagram", ""]),
            "giftWrap": rng.choice(["true", "false"]),
        })
    truth = {
        "table": "orders",
        "columns": {
            "orderNumber": ["order_id"], "buyerId": ["customer_id"], "placedAt": ["order_date"],
            "totalCents": ["amount"], "currencyCode": ["currency"], "state": ["status"],
            "utm_source": [], "giftWrap": [],
        },
    }
    return pd.DataFrame(rows), truth


def legacy(rng: random.Random) -> tuple[pd.DataFrame, dict]:
    rows = []
    for i in range(1, 81):
        f, l = rng.choice(FIRST), rng.choice(LAST)
        rows.append({
            "KUNNR": f"{i:010d}",
            "VORNAME": f,
            "NACHNAME": l,
            "EMAIL_ADR": email_for(f, l, rng),
            "TELF1": f"+49 {rng.randint(150, 179)} {rng.randint(1000000, 9999999)}",
            "ORT": rng.choice(CITIES_DE),
            "LAND1": "DE",
            "ERDAT": rand_date(rng, date(2015, 1, 1), date(2024, 12, 31)).strftime("%Y%m%d"),
            "SPERR": rng.choice(["", "", "", "X"]),
            "KTOKD": rng.choice(["Z001", "Z002"]),
        })
    truth = {
        "table": "customers",
        "columns": {
            "KUNNR": ["customer_id"], "VORNAME": ["first_name"], "NACHNAME": ["last_name"],
            "EMAIL_ADR": ["email"], "TELF1": ["phone"], "ORT": ["city"], "LAND1": ["country"],
            "ERDAT": ["signup_date"], "SPERR": [], "KTOKD": [],
        },
    }
    return pd.DataFrame(rows), truth


def pos_next_month(rng: random.Random) -> pd.DataFrame:
    """The same till system one month later. The vendor renamed 'Sts' to 'Status', added a
    'Disc %' column, and three rows are broken (impossible date, missing amount, repeated bill)."""
    codes = ["PAID"] * 8 + ["RFND", "CNCL", "PEND"]
    rows = []
    for i in range(1, 201):
        amt = round(rng.uniform(120, 25000), 2)
        rows.append({
            "Bill No": f"B{20270100 + i}",
            "Cust Ref": f"C-{rng.randint(1, 120):05d}",
            "Txn Date": rand_date(rng, date(2027, 1, 1), date(2027, 1, 31)).strftime("%d/%m/%Y"),
            "Amt (INR)": f"\u20b9{amt:,.2f}",
            "Status": rng.choice(codes),
            "Till": f"T{rng.randint(1, 6)}",
            "Cashier": rng.choice(["Ravi", "Sunita", "Manoj", "Asha"]),
            "Disc %": rng.choice(["0", "0", "5", "10"]),
        })
    rows[41]["Txn Date"] = "31/02/2027"
    rows[97]["Amt (INR)"] = ""
    rows[150]["Bill No"] = rows[149]["Bill No"]
    return pd.DataFrame(rows)


def expected_totals() -> dict:
    """Numbers the clean tables must reproduce (computed from the raw files, independently of the pipeline)."""
    pos_df = pd.read_csv(OUT / "pos_export.csv", dtype=str)
    web = pd.read_csv(OUT / "webshop_orders.csv", dtype={"totalCents": int})
    inr = pos_df["Amt (INR)"].str.replace("₹", "").str.replace(",", "").astype(float).sum()
    totals = (web.groupby("currencyCode")["totalCents"].sum() / 100).to_dict()
    totals["INR"] = totals.get("INR", 0) + inr
    status_pos = {"PAID": "paid", "RFND": "refunded", "CNCL": "cancelled", "PEND": "pending"}
    status_web = {"completed": "paid", "refunded": "refunded", "canceled": "cancelled", "processing": "pending"}
    statuses = pd.concat([pos_df["Sts"].map(status_pos), web["state"].map(status_web)]).value_counts().to_dict()
    return {
        "orders": len(pos_df) + len(web),
        "customers": 120 + 80,
        "orders_total_by_currency": {k: round(v, 2) for k, v in sorted(totals.items())},
        "orders_by_status": dict(sorted(statuses.items())),
    }


def main() -> None:
    rng = random.Random(SEED)
    OUT.mkdir(parents=True, exist_ok=True)
    truth: dict[str, dict] = {}

    df, t = crm(rng)
    df.to_excel(OUT / "crm_contacts.xlsx", index=False, sheet_name="Contacts")
    truth["crm_contacts.xlsx"] = t

    df, t = pos(rng)
    df.to_csv(OUT / "pos_export.csv", index=False, encoding="utf-8")
    truth["pos_export.csv"] = t

    df, t = webshop(rng)
    df.to_csv(OUT / "webshop_orders.csv", index=False, encoding="utf-8")
    truth["webshop_orders.csv"] = t

    df, t = legacy(rng)
    df.to_csv(OUT / "legacy_customers.csv", index=False, sep=";", encoding="latin-1")
    truth["legacy_customers.csv"] = t

    truth["_expected"] = expected_totals()

    nxt = ROOT / "data" / "samples_next"
    nxt.mkdir(parents=True, exist_ok=True)
    pos_next_month(random.Random(SEED + 1)).to_csv(nxt / "pos_export_2027_01.csv", index=False, encoding="utf-8")
    (ROOT / "data" / "ground_truth.json").write_text(json.dumps(truth, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"Wrote {len(truth) - 1} sample files + ground truth to {OUT}")


if __name__ == "__main__":
    main()
