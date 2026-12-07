import bcrypt from "bcryptjs";
import { enrolClassMember } from "./class-enrolment.js";

// Demo organisations for showing the platform to lecturers: one per plan,
// each with an admin, a lecturer, three students and a Digital Safety class.
// Running it again finds the same accounts instead of adding new ones.

export const DEMO_DOMAIN = "demo.example.org";
export const DEMO_DAYS = 90;
const DEMO_COURSE = "Digital Safety";
const DEMO_PLANS = [
  { planId: "free", label: "Free trial" },
  { planId: "small", label: "Small" },
  { planId: "medium", label: "Medium" },
  { planId: "large", label: "Large" },
];

async function findOrCreateUser(pool, { email, name, passwordHash }) {
  const existing = await pool.query("SELECT id FROM users WHERE email=$1", [email]);
  if (existing.rows[0]) return existing.rows[0].id;
  const now = new Date().toISOString();
  const created = await pool.query(`
    INSERT INTO users
      (email, password_hash, display_name, status, email_verified_at, terms_accepted_at, privacy_accepted_at, created_at, updated_at)
    VALUES ($1, $2, $3, 'active', $4, $4, $4, $4, $4)
    RETURNING id
  `, [email, passwordHash, name, now]);
  return created.rows[0].id;
}

async function ensureMembership(pool, organisationId, userId, role) {
  const existing = await pool.query(
    "SELECT 1 FROM organisation_memberships WHERE organisation_id=$1 AND user_id=$2",
    [organisationId, userId],
  );
  if (existing.rows.length) return;
  await pool.query(`
    INSERT INTO organisation_memberships (organisation_id, user_id, role_id, status, activated_at)
    SELECT $1, $2, id, 'active', now() FROM roles WHERE name=$3
  `, [organisationId, userId, role]);
}

// The demo class needs a published course, so its lessons and assessments
// are published here when a platform admin has not done it yet.
async function publishCourse(pool, courseId) {
  const lessons = await pool.query(`
    SELECT l.id FROM lessons l JOIN modules m ON m.id=l.module_id
    WHERE m.course_id=$1 AND l.status<>'published'
  `, [courseId]);
  let published = 0;
  for (const lesson of lessons.rows) {
    const version = await pool.query(
      "SELECT id FROM lesson_versions WHERE lesson_id=$1 ORDER BY version DESC LIMIT 1",
      [lesson.id],
    );
    if (!version.rows[0]) continue;
    const versionId = version.rows[0].id;
    await pool.query(`
      UPDATE lesson_versions
      SET editorial_status='approved', status='published', published_at=now(),
          english_approved_at=COALESCE(english_approved_at, now()),
          luganda_approved_at=COALESCE(luganda_approved_at, now())
      WHERE id=$1
    `, [versionId]);
    await pool.query(`
      UPDATE lessons
      SET status='published', editorial_status='published', published_lesson_version_id=$2, updated_at=now()
      WHERE id=$1
    `, [lesson.id, versionId]);
    await pool.query("INSERT INTO publication_records (lesson_version_id) VALUES ($1)", [versionId]);
    published++;
  }
  const assessments = await pool.query(
    "SELECT id FROM assessments WHERE course_id=$1 AND status<>'published'",
    [courseId],
  );
  for (const assessment of assessments.rows) {
    await pool.query("UPDATE assessments SET status='published', updated_at=now() WHERE id=$1", [assessment.id]);
    await pool.query(`
      UPDATE assessment_versions SET status='published'
      WHERE assessment_id=$1
        AND version=(SELECT max(version) FROM assessment_versions WHERE assessment_id=$1)
    `, [assessment.id]);
  }
  return { lessons: published, assessments: assessments.rows.length };
}

export async function seedDemo(db, { password }) {
  if (typeof password !== "string" || password.length < 12) {
    throw new Error("DEMO_PASSWORD must contain at least 12 characters.");
  }
  const pool = db.pool;
  const course = await pool.query(
    "SELECT id FROM courses WHERE title=$1 AND ownership_type='platform' ORDER BY created_at LIMIT 1",
    [DEMO_COURSE],
  );
  const courseId = course.rows[0]?.id;
  const lessons = courseId
    ? await pool.query("SELECT count(*) AS total FROM lessons l JOIN modules m ON m.id=l.module_id WHERE m.course_id=$1", [courseId])
    : null;
  if (!lessons || Number(lessons.rows[0].total) === 0) {
    throw new Error(`The ${DEMO_COURSE} course has no lessons yet. Run npm run seed:content first.`);
  }
  const published = await publishCourse(pool, courseId);
  const passwordHash = await bcrypt.hash(password, 12);
  const periodEnd = new Date(Date.now() + DEMO_DAYS * 24 * 60 * 60 * 1000).toISOString();
  const accounts = [];

  for (const { planId, label } of DEMO_PLANS) {
    const slug = `demo-${planId}`;
    let organisation = (await pool.query("SELECT id FROM organisations WHERE slug=$1", [slug])).rows[0];
    if (!organisation) {
      organisation = (await pool.query(`
        INSERT INTO organisations (name, slug, organisation_type, contact_email, status)
        VALUES ($1, $2, 'training_centre', $3, 'active')
        RETURNING id
      `, [`Demo ${label} School`, slug, `admin-${planId}@${DEMO_DOMAIN}`])).rows[0];
    }
    const organisationId = organisation.id;

    await pool.query(`
      INSERT INTO organisation_subscriptions
        (organisation_id, plan_id, status, provider, kind, current_period_end, requested_plan_id, updated_at)
      VALUES ($1, $2, 'active', 'demo', 'demo', $3, NULL, now())
      ON CONFLICT (organisation_id) DO UPDATE SET
        plan_id=EXCLUDED.plan_id, status='active', provider='demo', kind='demo',
        current_period_end=EXCLUDED.current_period_end, requested_plan_id=NULL, updated_at=now()
    `, [organisationId, planId, periodEnd]);

    const people = [
      { role: "organisation_admin", email: `admin-${planId}@${DEMO_DOMAIN}`, name: `${label} Admin` },
      { role: "instructor", email: `lecturer-${planId}@${DEMO_DOMAIN}`, name: `${label} Lecturer` },
      ...[1, 2, 3].map((number) => ({
        role: "learner",
        email: `student${number}-${planId}@${DEMO_DOMAIN}`,
        name: `${label} Student ${number}`,
      })),
    ];
    const ids = {};
    for (const person of people) {
      ids[person.email] = await findOrCreateUser(pool, { ...person, passwordHash });
      await ensureMembership(pool, organisationId, ids[person.email], person.role);
      accounts.push({ organisation: `Demo ${label} School`, role: person.role, email: person.email });
    }

    const lecturerId = ids[people[1].email];
    const title = `${DEMO_COURSE} demo class`;
    let classRow = (await pool.query(
      "SELECT * FROM classes WHERE organisation_id=$1 AND title=$2",
      [organisationId, title],
    )).rows[0];
    if (!classRow) {
      classRow = (await pool.query(`
        INSERT INTO classes (organisation_id, title, description, created_by, course_id)
        VALUES ($1, $2, $3, $4, $5)
        RETURNING *
      `, [organisationId, title, "A class for trying the platform.", lecturerId, courseId])).rows[0];
    }
    for (const student of people.filter((person) => person.role === "learner")) {
      const learnerId = ids[student.email];
      await pool.query(`
        INSERT INTO class_members (class_id, email, learner_id, status, added_by, joined_at)
        VALUES ($1, $2, $3, 'active', $4, now())
        ON CONFLICT (class_id, email) DO UPDATE SET learner_id=EXCLUDED.learner_id, status='active'
      `, [classRow.id, student.email, learnerId, lecturerId]);
      await enrolClassMember(pool, classRow, learnerId);
    }
  }

  return { accounts, periodEnd, published };
}
