-- An agent task that should pass: a new rollup table, backfilled from orders.
-- {{tag}} is replaced with a unique suffix per task.
CREATE TABLE customer_totals_{{tag}} (
  customer_id int PRIMARY KEY REFERENCES customers(id),
  paid_total numeric(12,2) NOT NULL,
  orders int NOT NULL
);
INSERT INTO customer_totals_{{tag}}
SELECT customer_id, coalesce(sum(amount) FILTER (WHERE status = 'paid'), 0), count(*)
FROM orders GROUP BY customer_id;
