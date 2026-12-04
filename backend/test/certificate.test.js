import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { testOnBackends } from "./helpers/backend.js";

function cookieHeader(response) {
  const cookies=response.headers.getSetCookie?.()||[];
  if(cookies.length) return cookies.map((cookie)=>cookie.split(";")[0]).join("; ");
  const cookie=response.headers.get("set-cookie");
  return cookie?cookie.split(";")[0]: "";
}

testOnBackends("certificate issuance, public verification, print, and revocation", async (t, { pool, startBackend }) => {
  const suffix=crypto.randomUUID();
  const adminEmail=`phase22-admin-${suffix}@example.test`;
  const learnerEmail=`phase22-learner-${suffix}@example.test`;
  const passwordHash=await bcrypt.hash("Phase22Password123!",12);
  const roles=await pool.query("SELECT id,name FROM roles WHERE name IN ('organisation_admin','learner')");
  const roleMap=Object.fromEntries(roles.rows.map((row)=>[row.name,row.id]));
  const admin=await pool.query(`
    INSERT INTO users (email,password_hash,display_name,status)
    VALUES ($1,$2,'Phase 22 Admin','active') RETURNING id
  `,[adminEmail,passwordHash]);
  const learner=await pool.query(`
    INSERT INTO users (email,password_hash,display_name,status)
    VALUES ($1,$2,'Phase 22 Learner','active') RETURNING id
  `,[learnerEmail,passwordHash]);
  const org=await pool.query(`
    INSERT INTO organisations (name,slug,organisation_type,status)
    VALUES ('Phase 22 Organisation',$1,'school','active') RETURNING id
  `,[`phase22-${suffix}`]);
  await pool.query(`
    INSERT INTO organisation_memberships (organisation_id,user_id,role_id,status)
    VALUES ($1,$2,$3,'active'),($1,$4,$5,'active')
  `,[org.rows[0].id,admin.rows[0].id,roleMap.organisation_admin,learner.rows[0].id,roleMap.learner]);
  const course=await pool.query(`
    INSERT INTO courses
      (organisation_id,ownership_type,title,description,status)
    VALUES ($1,'organisation','Digital Safety','Certificate test course','published')
    RETURNING id,title
  `,[org.rows[0].id]);
  await pool.query(`
    INSERT INTO enrolments
      (organisation_id,learner_id,course_id,scope_type,status)
    VALUES ($1,$2,$3,'course','active')
  `,[org.rows[0].id,learner.rows[0].id,course.rows[0].id]);
  await pool.query(`
    INSERT INTO course_progress
      (learner_id,course_id,progress,status,completed_at,last_activity_at)
    VALUES ($1,$2,100,'completed',now(),now())
  `,[learner.rows[0].id,course.rows[0].id]);

  const dataDir=fs.mkdtempSync(path.join(os.tmpdir(),"edtech-certificate-"));
  const config={
    nodeEnv:"test",
    dataDir,
    uploadsDir:path.join(dataDir,"uploads"),
    databasePath:path.join(dataDir,"edtech.sqlite"),
    frontendOrigin:"http://127.0.0.1:5173",
    maxVideoBytes:1024*1024,
    maxProcessingChars:100000,
    geminiApiKey:"",
    googleTranslateApiKey:"",
    emailDeliveryMode:"local",
  };
  const { app, db, baseUrl } = await startBackend(config);
  const login=await fetch(`${baseUrl}/api/v1/auth/sessions`,{
    method:"POST",
    headers:{"Content-Type":"application/json"},
    body:JSON.stringify({email:adminEmail,password:"Phase22Password123!"}),
  });
  assert.equal(login.status,200);
  const cookies=cookieHeader(login);
  const csrf=cookies.match(/edtech_csrf=([^;]+)/)?.[1];
  const headers={"Content-Type":"application/json",Cookie:cookies,"X-CSRF-Token":csrf};

  const issue=await fetch(`${baseUrl}/api/v1/certificates/issuances`,{
    method:"POST",headers,
    body:JSON.stringify({
      organisationId:org.rows[0].id,
      courseId:course.rows[0].id,
      learnerId:learner.rows[0].id,
      achievementType:"completion",
    }),
  });
  assert.equal(issue.status,201);
  const issued=(await issue.json()).certificate;
  assert.ok(issued.verification_code);
  assert.ok(issued.certificate_number);

  const unrelatedCourse=await pool.query(`
    INSERT INTO courses
      (organisation_id,ownership_type,title,description,status)
    VALUES ($1,'organisation','Unrelated Course','Assessment scope test','published')
    RETURNING id
  `,[org.rows[0].id]);
  const assessment=await pool.query(`
    INSERT INTO assessments (organisation_id,course_id,title,status)
    VALUES ($1,$2,'Unrelated assessment','published')
    RETURNING id
  `,[org.rows[0].id,unrelatedCourse.rows[0].id]);
  const assessmentVersion=await pool.query(`
    INSERT INTO assessment_versions (assessment_id,version,status)
    VALUES ($1,1,'published')
    RETURNING id
  `,[assessment.rows[0].id]);
  const attempt=await pool.query(`
    INSERT INTO assessment_attempts
      (assessment_version_id,learner_id,status,submitted_at)
    VALUES ($1,$2,'submitted',now())
    RETURNING id
  `,[assessmentVersion.rows[0].id,learner.rows[0].id]);
  await pool.query(`
    INSERT INTO assessment_results (attempt_id,score,max_score,passed,percentage)
    VALUES ($1,100,100,true,100)
  `,[attempt.rows[0].id]);
  const practicalSubmission=await pool.query(`
    INSERT INTO practical_submissions (attempt_id,submission_json)
    VALUES ($1,'{}'::jsonb)
    RETURNING id
  `,[attempt.rows[0].id]);
  await pool.query(`
    INSERT INTO practical_reviews (submission_id,reviewer_id,competence_outcome)
    VALUES ($1,$2,'achieved')
  `,[practicalSubmission.rows[0].id,admin.rows[0].id]);
  for(const [title,eligibility] of [
    ["Course-specific assessment eligibility",{assessmentMinimumScore:80}],
    ["Course-specific practical eligibility",{requirePracticalExercise:true}],
  ]) {
    const templateResponse=await fetch(`${baseUrl}/api/v1/certificate-templates`,{
      method:"POST",headers,
      body:JSON.stringify({
        organisationId:org.rows[0].id,
        title,
        achievementType:"assessed_competency",
        eligibility,
      }),
    });
    assert.equal(templateResponse.status,201);
    const template=(await templateResponse.json()).template;
    const ineligibleIssue=await fetch(`${baseUrl}/api/v1/certificates/issuances`,{
      method:"POST",headers,
      body:JSON.stringify({
        organisationId:org.rows[0].id,
        courseId:course.rows[0].id,
        learnerId:learner.rows[0].id,
        achievementType:"assessed_competency",
        templateId:template.id,
      }),
    });
    assert.equal(ineligibleIssue.status,409);
  }

  const publicVerification=await fetch(`${baseUrl}/verify-certificate/${issued.verification_code}`);
  assert.equal(publicVerification.status,200);
  const publicBody=await publicVerification.json();
  assert.equal(publicBody.certificate.status,"valid");
  assert.equal(publicBody.certificate.issuer,"Phase 22 Organisation");
  assert.equal("learnerEmail" in publicBody.certificate,false);
  assert.equal("evidence" in publicBody.certificate,false);

  const revoke=await fetch(`${baseUrl}/api/v1/certificates/${issued.id}/revoke`,{
    method:"POST",headers,
    body:JSON.stringify({reason:"Administrative correction"}),
  });
  assert.equal(revoke.status,200);

  const revokedVerification=await fetch(`${baseUrl}/verify-certificate/${issued.verification_code}`);
  assert.equal(revokedVerification.status,200);
  assert.equal((await revokedVerification.json()).certificate.status,"revoked");
});
