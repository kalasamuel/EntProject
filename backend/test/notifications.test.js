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

testOnBackends("notifications persist, read, deduplicate, and respect preferences", async (t, { pool, startBackend }) => {
  const suffix=crypto.randomUUID();
  const adminEmail=`phase24-admin-${suffix}@example.test`;
  const learnerEmail=`phase24-learner-${suffix}@example.test`;
  const passwordHash=await bcrypt.hash("Phase24Password123!",12);
  const roles=await pool.query("SELECT id,name FROM roles WHERE name IN ('organisation_admin','learner')");
  const roleMap=Object.fromEntries(roles.rows.map((row)=>[row.name,row.id]));
  const admin=await pool.query(`
    INSERT INTO users (email,password_hash,display_name,status)
    VALUES ($1,$2,'Phase 24 Admin','active') RETURNING id
  `,[adminEmail,passwordHash]);
  const learner=await pool.query(`
    INSERT INTO users (email,password_hash,display_name,status)
    VALUES ($1,$2,'Phase 24 Learner','active') RETURNING id
  `,[learnerEmail,passwordHash]);
  const org=await pool.query(`
    INSERT INTO organisations (name,slug,organisation_type,status)
    VALUES ('Phase 24 Organisation',$1,'school','active') RETURNING id
  `,[`phase24-${suffix}`]);
  await pool.query(`
    INSERT INTO organisation_memberships (organisation_id,user_id,role_id,status)
    VALUES ($1,$2,$3,'active'),($1,$4,$5,'active')
  `,[org.rows[0].id,admin.rows[0].id,roleMap.organisation_admin,learner.rows[0].id,roleMap.learner]);

  const dataDir=fs.mkdtempSync(path.join(os.tmpdir(),"edtech-notifications-"));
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
  const { app, db, baseUrl } = await startBackend(config, {
    email: {
      async send() {
        throw Object.assign(new Error("sensitive provider message"), { code: "ECONNREFUSED" });
      },
    },
  });
  const login=await fetch(`${baseUrl}/api/v1/auth/sessions`,{
    method:"POST",
    headers:{"Content-Type":"application/json"},
    body:JSON.stringify({email:adminEmail,password:"Phase24Password123!"}),
  });
  assert.equal(login.status,200);
  const cookies=cookieHeader(login);
  const csrf=cookies.match(/edtech_csrf=([^;]+)/)?.[1];
  const headers={"Content-Type":"application/json",Cookie:cookies,"X-CSRF-Token":csrf};

  const create=await fetch(`${baseUrl}/api/v1/notifications`,{
    method:"POST",headers,
    body:JSON.stringify({
      userId:learner.rows[0].id,
      organisationId:org.rows[0].id,
      title:"Course assigned",
      body:"You have been assigned a course.",
      channel:"in_app",
      eventType:"course_assigned",
      destination:"/pages/learner/my-learning.html",
      dedupeKey:`phase24-${suffix}`,
    }),
  });
  assert.equal(create.status,201);
  const notification=(await create.json()).notification;

  const emailFailure=await fetch(`${baseUrl}/api/v1/notifications`,{
    method:"POST",headers,
    body:JSON.stringify({
      userId:learner.rows[0].id,
      organisationId:org.rows[0].id,
      title:"Email notification",
      body:"Delivery will fail.",
      channel:"email",
      eventType:"course_assigned",
      dedupeKey:`email-failure-${suffix}`,
    }),
  });
  assert.equal(emailFailure.status,502);
  const failedNotification=(await emailFailure.json()).notificationId;
  const persistedFailure=await db.pool.query(
    "SELECT status,error FROM notifications WHERE id=$1",
    [failedNotification],
  );
  assert.equal(persistedFailure.rows[0].status,"failed");
  assert.equal(persistedFailure.rows[0].error,"ECONNREFUSED");

  const crossTenant=await fetch(`${baseUrl}/api/v1/notifications`,{
    method:"POST",headers,
    body:JSON.stringify({
      userId:learner.rows[0].id,
      organisationId:crypto.randomUUID(),
      title:"Cross-tenant attempt",
      body:"Should not create",
      dedupeKey:`cross-tenant-${suffix}`,
    }),
  });
  assert.equal(crossTenant.status,403);

  const duplicate=await fetch(`${baseUrl}/api/v1/notifications`,{
    method:"POST",headers,
    body:JSON.stringify({
      userId:learner.rows[0].id,
      organisationId:org.rows[0].id,
      title:"Duplicate",
      body:"Should not create",
      dedupeKey:`phase24-${suffix}`,
    }),
  });
  assert.equal(duplicate.status,200);
  assert.equal((await duplicate.json()).duplicate,true);

  const learnerLogin=await fetch(`${baseUrl}/api/v1/auth/sessions`,{
    method:"POST",
    headers:{"Content-Type":"application/json"},
    body:JSON.stringify({email:learnerEmail,password:"Phase24Password123!"}),
  });
  assert.equal(learnerLogin.status,200);
  const learnerCookies=cookieHeader(learnerLogin);
  const learnerCsrf=learnerCookies.match(/edtech_csrf=([^;]+)/)?.[1];
  const learnerHeaders={"Content-Type":"application/json",Cookie:learnerCookies,"X-CSRF-Token":learnerCsrf};

  const list=await fetch(`${baseUrl}/api/v1/notifications`,{
    headers:{Cookie:learnerCookies},
  });
  assert.equal(list.status,200);
  const listBody=await list.json();
  assert.equal(listBody.unreadCount,2);
  assert.ok(listBody.notifications.some((item) =>
    item.id === notification.id && item.title === "Course assigned"));

  const markRead=await fetch(`${baseUrl}/api/v1/notifications/${notification.id}/read`,{
    method:"PATCH",headers:learnerHeaders,
  });
  assert.equal(markRead.status,200);

  const preferences=await fetch(`${baseUrl}/api/v1/notification-preferences`,{
    method:"PUT",headers:learnerHeaders,
    body:JSON.stringify({inAppEnabled:true,emailEnabled:false,smsEnabled:false,eventPreferences:{course_assigned:true}}),
  });
  assert.equal(preferences.status,200);
  assert.equal((await preferences.json()).preferences.email_enabled,false);
});
