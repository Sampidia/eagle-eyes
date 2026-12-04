-- Extend polling_units with INEC/CSV IDs and composite index for fast State -> LGA -> Ward queries
ALTER TABLE polling_units ADD COLUMN pu_id INTEGER;
ALTER TABLE polling_units ADD COLUMN lga_id INTEGER;
ALTER TABLE polling_units ADD COLUMN ward_id INTEGER;

CREATE INDEX IF NOT EXISTS idx_pu_state_lga_ward ON polling_units(state, lga, ward);
CREATE INDEX IF NOT EXISTS idx_pu_id ON polling_units(pu_id);

