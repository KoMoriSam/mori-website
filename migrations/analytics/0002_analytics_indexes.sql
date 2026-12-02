CREATE INDEX IF NOT EXISTS analytics_content_by_reads
ON analytics_content (content_type, reads DESC, content_id);
