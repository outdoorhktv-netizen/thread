-- Optional brand assignment for each connected Threads account.
-- Existing account/client relationships remain unchanged.
ALTER TABLE threads_accounts
ADD COLUMN brand_id INTEGER REFERENCES brands(id);

CREATE INDEX IF NOT EXISTS idx_threads_accounts_brand
ON threads_accounts(brand_id);
