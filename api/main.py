from fastapi import FastAPI, HTTPException
from psycopg.rows import dict_row
from pydantic import BaseModel
from src.db import get_connection
from typing import Optional
from datetime import date

app = FastAPI()


class MonthlyOverpayment(BaseModel):
    purchase_month: date
    purchase_count: int
    total_spent_rub: float
    weighted_total_deviation_pct: Optional[float]

class SupplierOverpayment(BaseModel):
    supplier_name: str
    purchase_count: int
    weighted_price_deviation_pct: Optional[float]
    weighted_total_deviation_pct: Optional[float]

def fetch_rows(query: str, params=None):
    with get_connection() as conn:
        with conn.cursor(row_factory=dict_row) as cur:
            cur.execute(query, params)
            return cur.fetchall()


@app.get(
    "/api/dashboard/monthly-overpayments",
    response_model=list[MonthlyOverpayment],
    responses={400: {"description": "Start month is later than end month"}}
)
def get_monthly_overpayments(start_month: Optional[date] = None,
                             end_month: Optional[date] = None):
    if start_month is not None and end_month is not None and start_month > end_month:
        raise HTTPException(status_code=400, detail="Start month is later than end month")

    query = """
        SELECT
            purchase_month,
            purchase_count,
            total_spent_rub,
            weighted_total_deviation_pct
        FROM mart.monthly_overpayments
        WHERE (%(start_month)s::date IS NULL OR purchase_month >= %(start_month)s) AND
            (%(end_month)s::date IS NULL OR purchase_month <= %(end_month)s)
        ORDER BY purchase_month
    """
    return fetch_rows(query, {"start_month": start_month,
                                    "end_month": end_month})


@app.get(
    "/api/dashboard/supplier-overpayments",
    response_model=list[SupplierOverpayment],
)
def get_supplier_overpayments():
    query = """
        SELECT
            supplier_name,
            purchase_count,
            weighted_price_deviation_pct,
            weighted_total_deviation_pct
        FROM mart.supplier_overpayments
    """
    return fetch_rows(query)

