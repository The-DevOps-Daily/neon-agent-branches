-- The app's production-like data on main: 10,000 customers and 200,000 orders.
CREATE TABLE customers (
  id int PRIMARY KEY,
  email text NOT NULL UNIQUE,
  plan text NOT NULL,
  created_at timestamptz NOT NULL
);
CREATE TABLE orders (
  id bigint PRIMARY KEY,
  customer_id int NOT NULL REFERENCES customers(id),
  amount numeric(10,2) NOT NULL,
  status text NOT NULL,
  created_at timestamptz NOT NULL
);
CREATE INDEX orders_customer_id_idx ON orders (customer_id);
INSERT INTO customers
SELECT i, 'user' || i || '@example.com', (ARRAY['free','pro','team'])[1 + i % 3],
       timestamptz '2026-01-01' + (i || ' minutes')::interval
FROM generate_series(1, 10000) i;
INSERT INTO orders
SELECT i, 1 + (i * 7919) % 10000, round((5 + (i * 31) % 500)::numeric + ((i % 100) / 100.0), 2),
       (ARRAY['paid','paid','paid','refunded','pending'])[1 + i % 5],
       timestamptz '2026-01-01' + (i || ' seconds')::interval * 60
FROM generate_series(1, 200000) i;
ANALYZE;
