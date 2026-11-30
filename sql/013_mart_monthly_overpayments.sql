create or replace view mart.monthly_overpayments as (
    select
        date_trunc('month', purchase_date)::date as purchase_month,
        count(*) as purchase_count,
        sum(total_cost_rub) as total_spent_rub,
        sum(market_cost_rub) as market_spent_rub,
        sum(total_deviation_rub) as sum_total_deviation_rub,
        round(sum(total_deviation_rub) / nullif(sum(market_cost_rub), 0)  * 100, 2) as weighted_total_deviation_pct,
        sum(goods_cost_rub) as goods_spent_rub,
        sum(price_deviation_rub) as sum_price_deviation_rub,
        round(sum(price_deviation_rub) / nullif(sum(market_cost_rub), 0)  * 100, 2) as weighted_price_deviation_pct

    from mart.purchase_analytics

    group by purchase_month order by purchase_month
);