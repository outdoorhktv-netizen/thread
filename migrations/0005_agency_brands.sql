-- Agency brand profiles. Existing client-level brand fields are retained for compatibility.
CREATE TABLE IF NOT EXISTS brands (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  brand_name TEXT NOT NULL,
  website_url TEXT,
  industry TEXT,
  brand_description TEXT,
  target_audience TEXT,
  brand_voice TEXT,
  preferred_language TEXT NOT NULL DEFAULT 'zh-Hant',
  content_goals TEXT,
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','archived')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_brands_client_status ON brands(client_id, status, brand_name);

-- Preserve existing brand profile data as the first brand for each client.
INSERT INTO brands
  (client_id, brand_name, industry, brand_description, target_audience, brand_voice,
   preferred_language, content_goals, notes)
SELECT
  id,
  COALESCE(NULLIF(TRIM(company_name), ''), client_name),
  '',
  COALESCE(brand_description, ''),
  COALESCE(target_audience, ''),
  COALESCE(brand_voice, ''),
  COALESCE(NULLIF(preferred_language, ''), 'zh-Hant'),
  COALESCE(content_goals, ''),
  COALESCE(notes, '')
FROM clients
WHERE NOT EXISTS (SELECT 1 FROM brands b WHERE b.client_id = clients.id)
  AND (
    COALESCE(TRIM(company_name), '') <> '' OR
    COALESCE(TRIM(brand_description), '') <> '' OR
    COALESCE(TRIM(target_audience), '') <> '' OR
    COALESCE(TRIM(brand_voice), '') <> '' OR
    COALESCE(TRIM(content_goals), '') <> ''
  );
