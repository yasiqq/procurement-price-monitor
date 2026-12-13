# The local project environment still runs Python 3.9.
# ruff: noqa: UP045
from datetime import date
from typing import Optional

from fastapi import FastAPI, HTTPException
from psycopg.rows import dict_row
from pydantic import BaseModel

from src.db import get_connection

app = FastAPI()


class OverpaymentSummary(BaseModel):
    purchase_count: int
    market_purchase_count: int
    goods_spent_rub: Optional[float]
    transport_spent_rub: Optional[float]
    insurance_spent_rub: Optional[float]
    total_spent_rub: Optional[float]
    market_spent_rub: Optional[float]
    sum_price_deviation_rub: Optional[float]
    sum_total_deviation_rub: Optional[float]
    weighted_price_deviation_pct: Optional[float]
    weighted_total_deviation_pct: Optional[float]


class MonthlyOverpayment(OverpaymentSummary):
    purchase_month: date


class SupplierOverpayment(OverpaymentSummary):
    supplier_name: str
    purchase_month: Optional[date]


class PurchaseItem(BaseModel):
    purchase_id: int
    purchase_date: date
    supplier_name: str
    commodity_name: str
    quantity: float
    commodity_unit: str
    unit_price: float
    purchase_currency: str
    purchase_unit_price_rub: Optional[float]
    market_date: Optional[date]
    market_unit_price_rub: Optional[float]
    goods_cost_rub: Optional[float]
    transport_cost_rub: float
    insurance_cost_rub: float
    market_cost_rub: Optional[float]
    total_cost_rub: Optional[float]
    price_deviation_rub: Optional[float]
    price_deviation_pct: Optional[float]
    total_deviation_rub: Optional[float]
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


OVERPAYMENT_COLUMNS = """
    count(*) as purchase_count,
    count(market_cost_rub) as market_purchase_count,
    sum(goods_cost_rub) as goods_spent_rub,
    sum(transport_cost) as transport_spent_rub,
    sum(insurance_cost) as insurance_spent_rub,
    sum(total_cost_rub) as total_spent_rub,
    sum(market_cost_rub) as market_spent_rub,
    sum(price_deviation_rub) as sum_price_deviation_rub,
    sum(total_deviation_rub) as sum_total_deviation_rub,
    round(sum(price_deviation_rub) / nullif(sum(market_cost_rub), 0) * 100, 2)
        as weighted_price_deviation_pct,
    round(sum(total_deviation_rub) / nullif(sum(market_cost_rub), 0) * 100, 2)
        as weighted_total_deviation_pct
"""

SUMMARY_SOURCE = """
    from (
        select *, date_trunc('month', purchase_date)::date as month_start
        from mart.purchase_analytics
    ) as purchases
    where (%(start_month)s::date is null or month_start >= %(start_month)s)
      and (%(end_month)s::date is null or month_start <= %(end_month)s)
      and (%(commodity_name)s::text is null or commodity_name = %(commodity_name)s)
      and (%(supplier_name)s::text is null or supplier_name = %(supplier_name)s)
"""


def fetch_rows(query: str, params=None):
    with get_connection() as conn:
        with conn.cursor(row_factory=dict_row) as cur:
            cur.execute(query, params)
            return cur.fetchall()


def validate_range(
    start: Optional[date], end: Optional[date], detail: str = "date_from is later than date_to"
):
    if start is not None and end is not None and start > end:
        raise HTTPException(status_code=400, detail=detail)


@app.get(
    "/api/dashboard/monthly-overpayments",
    response_model=list[MonthlyOverpayment],
    responses={400: {"description": "Start month is later than end month"}},
)
def get_monthly_overpayments(
    start_month: Optional[date] = None,
    end_month: Optional[date] = None,
    commodity_name: Optional[str] = None,
    supplier_name: Optional[str] = None,
):
    """Return one row per month. Supply the first day of each boundary month."""
    validate_range(start_month, end_month, "Start month is later than end month")
    query = f"""
        select month_start as purchase_month, {OVERPAYMENT_COLUMNS}
        {SUMMARY_SOURCE}
        group by month_start
        order by month_start
    """
    return fetch_rows(
        query,
        {
            "start_month": start_month,
            "end_month": end_month,
            "commodity_name": commodity_name,
            "supplier_name": supplier_name,
        },
    )


@app.get(
    "/api/dashboard/supplier-overpayments",
    response_model=list[SupplierOverpayment],
    responses={400: {"description": "Start month is later than end month"}},
)
def get_supplier_overpayments(
    start_month: Optional[date] = None,
    end_month: Optional[date] = None,
    commodity_name: Optional[str] = None,
    supplier_name: Optional[str] = None,
    group_by_month: bool = False,
):
    """Return supplier totals, or a separate row per supplier and month."""
    validate_range(start_month, end_month, "Start month is later than end month")
    query = f"""
        select supplier_name,
               case when %(group_by_month)s then month_start end as purchase_month,
               {OVERPAYMENT_COLUMNS}
        {SUMMARY_SOURCE}
        group by supplier_name, purchase_month
        order by purchase_month desc, supplier_name
    """
    return fetch_rows(
        query,
        {
            "start_month": start_month,
            "end_month": end_month,
            "commodity_name": commodity_name,
            "supplier_name": supplier_name,
            "group_by_month": group_by_month,
        },
    )


@app.get(
    "/api/purchases",
    response_model=list[PurchaseItem],
    responses={400: {"description": "Invalid pagination parameters or date range"}},
)
def get_purchases(
    limit: int = 20,
    offset: int = 0,
    commodity_name: str = "alls",
    supplier_name: str = "alls",
    min_deviation_pct: Optional[float] = None,
    date_from: Optional[date] = None,
    date_to: Optional[date] = None,
):
    """Return purchase costs and deviations. Both date boundaries are inclusive."""
    if limit < 1 or limit > 100:
        raise HTTPException(status_code=400, detail="Invalid number of purchases (1, 100)")
    if offset < 0:
        raise HTTPException(status_code=400, detail="Offset must be non-negative")
    validate_range(date_from, date_to)
    query = """
        select purchase_id, purchase_date, supplier_name, commodity_name,
               quantity, commodity_unit, unit_price, purchase_currency, purchase_unit_price_rub,
               market_date, market_unit_price_rub, goods_cost_rub,
               transport_cost as transport_cost_rub, insurance_cost as insurance_cost_rub,
               market_cost_rub, total_cost_rub, price_deviation_rub, price_deviation_pct,
               total_deviation_rub, total_deviation_pct
        from mart.purchase_analytics
        where (%(commodity_name)s = 'alls' or commodity_name = %(commodity_name)s)
          and (%(supplier_name)s = 'alls' or supplier_name = %(supplier_name)s)
          and (%(min_deviation_pct)s::numeric is null
               or total_deviation_pct >= %(min_deviation_pct)s)
          and (%(date_from)s::date is null or purchase_date >= %(date_from)s)
          and (%(date_to)s::date is null or purchase_date <= %(date_to)s)
        order by purchase_date desc, purchase_id desc
        limit %(limit)s
        offset %(offset)s
    """
    return fetch_rows(
        query,
        {
            "limit": limit,
            "offset": offset,
            "commodity_name": commodity_name,
            "supplier_name": supplier_name,
            "min_deviation_pct": min_deviation_pct,
            "date_from": date_from,
            "date_to": date_to,
        },
    )


@app.get("/api/commodities", response_model=list[CommodityItem])
def get_commodities():
    return fetch_rows("""
        select id, name, ticker, unit, currency
        from core.commodities
        order by name
    """)


@app.get(
    "/api/commodities/{commodity_id}/quotes",
    response_model=list[QuoteItem],
    responses={400: {"description": "Invalid pagination parameters or date range"}},
)
def get_commodities_id_quotes(
    commodity_id: int,
    date_from: Optional[date] = None,
    date_to: Optional[date] = None,
    limit: Optional[int] = None,
    offset: int = 0,
):
    """Return the latest 30 quotes by default, or all quotes in the requested date range."""
    validate_range(date_from, date_to)
    if limit is not None and limit < 1:
        raise HTTPException(status_code=400, detail="Limit must be positive")
    if offset < 0:
        raise HTTPException(status_code=400, detail="Offset must be non-negative")
    if limit is None and date_from is None and date_to is None:
        limit = 30
    query = """
        select trade_date, price
        from core.market_quotes
        where commodity_id = %(commodity_id)s
          and (%(date_from)s::date is null or trade_date >= %(date_from)s)
          and (%(date_to)s::date is null or trade_date <= %(date_to)s)
        order by trade_date desc
        limit %(limit)s
        offset %(offset)s
    """
    return fetch_rows(
        query,
        {
            "commodity_id": commodity_id,
            "date_from": date_from,
            "date_to": date_to,
            "limit": limit,
            "offset": offset,
        },
    )
