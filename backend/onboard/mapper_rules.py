"""Baseline mapper: header synonyms + value patterns, no AI. The AI has to beat this."""

from __future__ import annotations

import re

from .models import ColumnMapping, FileMapping
from .profile import FileProfile
from .schema import TABLES

SYNONYMS: dict[str, dict[str, list[str]]] = {
    "customers": {
        "customer_id": ["customerid", "custid", "customerno", "customernumber", "clientid", "contactid"],
        "first_name": ["firstname", "fname", "givenname", "forename"],
        "last_name": ["lastname", "lname", "surname", "familyname"],
        "email": ["email", "emailaddress", "mail"],
        "phone": ["phone", "phoneno", "phonenumber", "mobile", "mobileno", "telephone", "tel", "cell"],
        "city": ["city", "town"],
        "country": ["country", "nation", "countrycode"],
        "signup_date": ["signupdate", "createdon", "createdat", "createddate", "registered", "joindate"],
    },
    "orders": {
        "order_id": ["orderid", "orderno", "ordernumber", "billno", "invoiceno", "invoiceid"],
        "customer_id": ["customerid", "custid", "custref", "buyerid", "clientid"],
        "order_date": ["orderdate", "txndate", "placedat", "purchasedate", "date"],
        "amount": ["amount", "amt", "total", "totalamount", "price"],
        "currency": ["currency", "currencycode", "curr"],
        "status": ["status", "state", "sts"],
    },
}


def _norm(header: str) -> str:
    header = re.sub(r"\(.*?\)", "", header)  # "Amt (INR)" -> "Amt"
    return re.sub(r"[^a-z0-9]", "", header.lower())


def _match(norm: str, synonyms: list[str]) -> float:
    if norm in synonyms:
        return 1.0
    if any(len(s) >= 4 and s in norm for s in synonyms):
        return 0.7
    return 0.0


def _propose(profile: FileProfile, table: str) -> list[ColumnMapping]:
    best: dict[str, tuple[float, str, str]] = {}  # field -> (score, column, reason)
    for col in profile.columns:
        norm = _norm(col.name)
        for field, syns in SYNONYMS[table].items():
            score = _match(norm, syns)
            if score:
                reason = f"header '{col.name}' matches synonym for {field}"
            else:
                p = col.patterns
                if field == "email" and p.get("email", 0) >= 0.8:
                    score, reason = 0.6, "values look like email addresses"
                elif field == "phone" and p.get("phone", 0) >= 0.8 and p.get("date", 0) < 0.5:
                    score, reason = 0.5, "values look like phone numbers"
                elif field in ("signup_date", "order_date") and p.get("date", 0) >= 0.8:
                    score, reason = 0.5, "values look like dates"
            if score and score > best.get(field, (0, "", ""))[0]:
                best[field] = (score, col.name, reason)

    by_column: dict[str, ColumnMapping] = {
        c.name: ColumnMapping(source_column=c.name, target_fields=[], confidence=0.5, reason="no rule matched")
        for c in profile.columns
    }
    for field, (score, column, reason) in best.items():
        m = by_column[column]
        if m.target_fields:  # one field per column in the baseline; keep the stronger one
            if score <= m.confidence:
                continue
        by_column[column] = ColumnMapping(source_column=column, target_fields=[field],
                                          confidence=score, reason=reason)
    return list(by_column.values())


def map_with_rules(profile: FileProfile) -> FileMapping:
    candidates = {t: _propose(profile, t) for t in TABLES}
    # choose the table where the rules found the most evidence
    table = max(TABLES, key=lambda t: sum(m.confidence for m in candidates[t] if m.target_fields))
    return FileMapping(target_table=table, columns=candidates[table])
