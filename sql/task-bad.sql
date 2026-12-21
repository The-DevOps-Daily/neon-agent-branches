-- An agent task that should fail on real data: the agent assumed no order is over 400.
-- Production-like data on the branch has orders up to 504.29, so Postgres refuses it.
ALTER TABLE orders ADD CONSTRAINT amount_under_400_{{tag}} CHECK (amount < 400);
