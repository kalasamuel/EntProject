import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import pg from "pg";
import bcrypt from "bcryptjs";
import { createBackend } from "../src/server.js";

function cookieHeader(response) {
  const cookies=response.headers.getSetCookie?.()||[];
  if(cookies.length) return cookies.map((cookie)=>cookie.split(";")[0]).join("; ");
  const cookie=response.headers.get("set-cookie");
  return cookie?cookie.split(";")[0]: "";
}

test("learning events deduplicate and organisation metrics are scoped", { skip: !process.env.DATABASE_URL }, async (t) => {
  const pool=new pg.Pool({connectionString:process.env.DATABASE_URL});
  t.after(()=>pool.end());
  const suffix=crypto.randomUUID();
  const email=`phase21-${suffix}@example.test`;
  const passwordHash=await bcrypt.hash("Phase21Password123!",12);
  const role=await pool.query("SELECT id FROM roles WHERE name='organisation_admin'");
  const user=await pool.query(`
    INSERT INTO users (email,password_hash,display_name,status)
    VALUES ($1,$2,'Phase 21 Admin','active')
    RETURNING id
  `,[email,passwordHash]);
  const org=await pool.query(`
    INSERT INTO organisations (name,slug,organisation_type,status)
    VALUES ('Phase 21 Organisation',$1,'school','active')
    RETURNING id
  `,[`phase21-${suffix}`]);
  await pool.query(`
    INSERT INTO organisation_memberships (organisation_id,user_id,role_id,status)
    VALUES ($1,$2,$3,'active')
  `,[org.rows[0].id,user.rows[0].id,role.rows[0].id]);

  const dataDir=fs.mkdtempSync(path.join(os.tmpdir(),"edtech-analytics-"));
  const config={
    nodeEnv:"test",
    databaseUrl:process.env.DATABASE_URL,
    dataDir,
    uploadsDir:path.join(dataDir,"uploads"),
    databasePath:path.join(dataDir,"lessons.sqlite"),
    frontendOrigin:"http://127.0.0.1:5173",
    instructorApiToken:"analytics-local-token-123",
    maxVideoBytes:1024*1024,
    maxProcessingChars:100000,
    geminiApiKey:"",
    googleTranslateApiKey:"",
    emailDeliveryMode:"local",
  };
  const {app,db}=createBackend(config);
  const server=app.listen(0,"127.0.0.1");
  await new Promise((resolve)=>server.once("listening",resolve));
  t.after(()=>server.close());
  t.after(()=>db.close());
  const baseUrl=`http://127.0.0.1:${server.address().port}`;
  const login=await fetch(`${baseUrl}/api/v1/auth/sessions`,{
    method:"POST",
    headers:{"Content-Type":"application/json"},
    body:JSON.stringify({email,password:"Phase21Password123!"}),
  });
  assert.equal(login.status,200);
  const cookies=cookieHeader(login);
  const csrf=cookies.match(/edtech_csrf=([^;]+)/)?.[1];
  const headers={"Content-Type":"application/json",Cookie:cookies,"X-CSRF-Token":csrf};

  const event={
    eventType:"lesson_completed",
    organisationId:org.rows[0].id,
    dedupeKey:`phase21-${suffix}-lesson-completed`,
    payload:{progress:100},
  };
  const first=await fetch(`${baseUrl}/api/v1/learning-events`,{
    method:"POST",headers,body:JSON.stringify(event),
  });
  assert.equal(first.status,201);
  const second=await fetch(`${baseUrl}/api/v1/learning-events`,{
    method:"POST",headers,body:JSON.stringify(event),
  });
  assert.equal(second.status,200);
  assert.equal((await second.json()).duplicate,true);

  const learnerAnalytics=await fetch(`${baseUrl}/api/v1/analytics/learner/me`,{
    headers:{Cookie:cookies},
  });
  assert.equal(learnerAnalytics.status,200);
  const learnerPayload=await learnerAnalytics.json();
  assert.ok(Array.isArray(learnerPayload.recentActivity));

  const organisationAnalytics=await fetch(
    `${baseUrl}/api/v1/analytics/organisation/${org.rows[0].id}`,
    {headers:{Cookie:cookies}},
  );
  assert.equal(organisationAnalytics.status,200);
  const organisationPayload=await organisationAnalytics.json();
  assert.equal(typeof organisationPayload.metrics.assessmentPassRate,"number");
  assert.ok(organisationPayload.definitions.completionRate.includes("eligible"));

  const csv=await fetch(
    `${baseUrl}/api/v1/reports/organisation/${org.rows[0].id}/learners.csv`,
    {headers:{Cookie:cookies}},
  );
  assert.equal(csv.status,200);
  assert.match(csv.headers.get("content-type"),/text\/csv/);
});
