ALTER TABLE lessons ADD COLUMN IF NOT EXISTS created_by uuid REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE organisations ADD COLUMN IF NOT EXISTS class_lessons_module_id uuid REFERENCES modules(id) ON DELETE SET NULL;
