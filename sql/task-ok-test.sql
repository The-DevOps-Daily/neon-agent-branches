-- The agent's tests: the rollup must agree with orders. Returns one row, ok = true.
SELECT (SELECT count(*) FROM customer_totals_{{tag}}) = (SELECT count(DISTINCT customer_id) FROM orders)
   AND (SELECT sum(paid_total) FROM customer_totals_{{tag}}) = (SELECT sum(amount) FROM orders WHERE status = 'paid')
   AND (SELECT sum(orders) FROM customer_totals_{{tag}}) = (SELECT count(*) FROM orders) AS ok;
