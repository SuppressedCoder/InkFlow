-- A page in a deleted group is as gone as one in a deleted section.
DROP VIEW live_page;
CREATE VIEW live_page AS
  SELECT p.id, p.title, p.section_id, s.name AS section, s.color, n.id AS notebook_id, n.name AS notebook
  FROM page p
  JOIN section s ON s.id = p.section_id AND s.deleted_at IS NULL
  JOIN notebook n ON n.id = s.notebook_id AND n.deleted_at IS NULL
  LEFT JOIN section_group g ON g.id = s.group_id
  WHERE p.deleted_at IS NULL AND g.deleted_at IS NULL;
