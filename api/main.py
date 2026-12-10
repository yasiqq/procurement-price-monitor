import queue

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

class PurchaseItem(BaseModel):
    purchase_id: int
    purchase_date: date
    supplier_name: str
    commodity_name: str
    total_cost_rub: Optional[float]
    total_deviation_pct: Optional[float]

class CommodityItem(BaseModel):
    id: int
    name: str
    ticker: str
    unit: str
    currency: str

class QuoteItem(BaseModel):
    trade_date: date
    price: float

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

@app.get(
    "/api/purchases",
    response_model=list[PurchaseItem],
    responses={400: {"description": "Invalid pagination parameters: limit must be between 1 and 100, offset must be non-negative"}}
)
def get_purchases(limit:int = 20,
                  offset:int = 0,
                  commodity_name:str = "alls",
                  supplier_name:str = "alls",
                  min_deviation_pct: Optional[float] = None):
    if limit < 1 or limit > 100:
        raise HTTPException(status_code=400, detail="Invalid number of purchases (1, 100)")
    if offset < 0:
        raise HTTPException(status_code=400, detail="Offset must be non-negative")
    query = '''
        select 
            purchase_id,
            purchase_date,
            supplier_name,
            commodity_name,
            total_cost_rub,
            total_deviation_pct
        from mart.purchase_analytics
        where (%(commodity_name)s = 'alls' or commodity_name = %(commodity_name)s)
         and (%(supplier_name)s = 'alls' or supplier_name = %(supplier_name)s)
         and (%(min_deviation_pct)s::numeric is null or total_deviation_pct >= %(min_deviation_pct)s)
        order by purchase_date desc,purchase_id desc
        limit %(limit)s
        offset %(offset)s
    '''
    return fetch_rows(query, {"limit": limit,
                                  "offset": offset,
                                  "commodity_name": commodity_name,
                                  "supplier_name": supplier_name,
                                  "min_deviation_pct": min_deviation_pct})

@app.get(
    "/api/commodities",
    response_model=list[CommodityItem],
)
def get_commodities():
    query = '''
        select 
            id,
            name,
            ticker,
            unit,
            currency
        from core.commodities
        order by name
    '''

    return fetch_rows(query)

@app.get(
    "/api/commodities/{commodity_id}/quotes",
    response_model=list[QuoteItem]
)
def get_commodities_id_quotes(commodity_id:int):
    query = '''
        select 
            trade_date,
            price
        from core.market_quotes
        where commodity_id = %(commodity_id)s
        order by trade_date desc
        limit 30
    '''

    return fetch_rows(query, {"commodity_id": commodity_id})
