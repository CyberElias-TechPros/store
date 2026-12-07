-- Coarse source labels only: no search terms, referring paths or chat content.
ALTER TABLE enquiries ADD COLUMN source TEXT;
