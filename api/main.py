from fastapi import FastAPI
from src.db import get_connection

app = FastAPI()

@app.get("/api/dashboard/monthly-overpayments")
def get_monthly_overpayments():
    with get_connection() as conn:
        with conn.cursor() as cur:
            rows = receiving_monthly_overpayments(cur)

    res = []
    for row in rows:
        data = {
            "purchase_month": row[0],
            "purchase_count": row[1],
            "total_spent_rub": row[2],
            "weighted_total_deviation_pct": row[3]
        }
        res.append(data)
    return res

def receiving_monthly_overpayments(cur):
    query = '''
        select
            purchase_month,
            purchase_count, 
            total_spent_rub,
            weighted_total_deviation_pct
        from mart.monthly_overpayments
        order by purchase_month
    '''

    cur.execute(query)
    rows = cur.fetchall()

    return rows

@app.get("/api/dashboard/supplier-overpayments")
def get_supplier_overpayments():
    with get_connection() as conn:
        with conn.cursor() as cur:
            rows = fetch_supplier_overpayments(cur)

    res = []
    for row in rows:
        data = {
            "supplier_name": row[0],
            "purchase_count": row[1],
            "weighted_price_deviation_pct": row[2],
            "weighted_total_deviation_pct": row[3]
        }
        res.append(data)
    return res

def fetch_supplier_overpayments(cur):
    query = '''
        select
            supplier_name,
            purchase_count,
            weighted_price_deviation_pct,
            weighted_total_deviation_pct
        from mart.supplier_overpayments
    '''

    cur.execute(query)
    rows = cur.fetchall()

    return rows
