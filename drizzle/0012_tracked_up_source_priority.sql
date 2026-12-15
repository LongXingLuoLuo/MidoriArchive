ALTER TABLE `tracked_ups` ADD COLUMN `source_priority` integer;
--> statement-breakpoint
WITH legacy_order AS (
  SELECT
    trim(CASE WHEN item.type = 'object' THEN json_extract(item.value, '$.uid') END) AS uid,
    MIN(CAST(item.key AS integer)) AS position
  FROM site_settings AS setting,
    json_each(CASE WHEN json_valid(setting.value_json) THEN
      CASE WHEN json_type(setting.value_json, '$.uploaderOrder') = 'array'
        THEN json_extract(setting.value_json, '$.uploaderOrder') END
    END) AS item
  WHERE setting.key = 'video_source_priority'
  GROUP BY uid
), ranked AS MATERIALIZED (
  SELECT up.uid,
    COALESCE((SELECT MAX(source_priority) FROM tracked_ups), 0)
      + ROW_NUMBER() OVER (ORDER BY legacy.position ASC NULLS LAST, up.created_at ASC, up.uid ASC) AS priority
  FROM tracked_ups AS up
  LEFT JOIN legacy_order AS legacy ON legacy.uid = up.uid
  WHERE up.source_priority IS NULL
    AND EXISTS (
      SELECT 1 FROM json_each(CASE WHEN json_valid(up.roles_json) THEN up.roles_json END) AS role
      WHERE role.value = 'archiver'
    )
)
UPDATE tracked_ups
SET source_priority = ranked.priority
FROM ranked
WHERE tracked_ups.uid = ranked.uid;
--> statement-breakpoint
DELETE FROM site_settings WHERE key = 'video_source_priority';
