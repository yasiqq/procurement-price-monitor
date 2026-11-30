create or replace view mart.supplier_overpayments as (
    select
        supplier_name,
        count(*) as purchase_count,
        sum(total_cost_rub) as total_spent_rub,
        sum(market_cost_rub) as market_spent_rub,
        sum(price_deviation_rub) as sum_price_deviation_rub,
        sum(total_deviation_rub) as sum_total_deviation_rub,
        round(sum(price_deviation_rub) / nullif(sum(market_cost_rub), 0)  * 100, 2) as weighted_price_deviation_pct,
        round(sum(total_deviation_rub) / nullif(sum(market_cost_rub), 0)  * 100, 2) as weighted_total_deviation_pct

    from mart.purchase_analytics

    group by supplier_name
);
