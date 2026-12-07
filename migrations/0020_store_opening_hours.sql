-- Sellers opt in to publishing their own hours; existing stores stay unset.
ALTER TABLE stores ADD COLUMN opening_hours TEXT;
