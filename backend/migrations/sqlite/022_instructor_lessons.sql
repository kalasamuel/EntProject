ALTER TABLE lessons ADD COLUMN created_by TEXT REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE organisations ADD COLUMN class_lessons_module_id TEXT REFERENCES modules(id) ON DELETE SET NULL;
