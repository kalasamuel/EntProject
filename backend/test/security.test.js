import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createMember, signIn, testConfig, testOnBackends } from "./helpers/backend.js";

testOnBackends("API rejects foreign origin and adds security headers", async (t, { pool, startBackend }) => {
  const dataDir=fs.mkdtempSync(path.join(os.tmpdir(),"edtech-security-"));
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

  const response=await fetch(`${baseUrl}/api/health`,{
    headers:{Origin:"https://attacker.example"},
  });
  assert.equal(response.status,403);

  const live = await fetch(`${baseUrl}/api/health/live`);
  assert.equal(live.status, 200);
  assert.deepEqual(await live.json(), { status: "ok" });

  const allowed=await fetch(`${baseUrl}/api/health`,{
    headers:{Origin:"http://127.0.0.1:5173"},
  });
  assert.equal(allowed.status,200);
  assert.equal(allowed.headers.get("x-frame-options"),"DENY");
  assert.equal(allowed.headers.get("x-content-type-options"),"nosniff");
  assert.match(allowed.headers.get("content-security-policy"),/frame-ancestors 'none'/);
  assert.equal(allowed.headers.get("cache-control"), "no-store");

  const ready = await fetch(`${baseUrl}/api/health/ready`);
  assert.equal(ready.status, 200);
  assert.deepEqual((await ready.json()).checks, { database: "ok", mediaStorage: "ok" });

  const anonymousMetrics = await fetch(`${baseUrl}/api/v1/admin/operations/metrics`);
  assert.equal(anonymousMetrics.status, 401);

  const admin = await createMember(pool, { role: "learner" });
  await pool.query("INSERT INTO platform_administrators (user_id) VALUES ($1)", [admin.userId]);
  const session = await signIn(baseUrl, admin.email);
  const metricsResponse = await fetch(`${baseUrl}/api/v1/admin/operations/metrics`, {
    headers: session.headers,
  });
  assert.equal(metricsResponse.status, 200);
  const metrics = await metricsResponse.json();
  assert.equal(metrics.database.status, "available");
  assert.equal(metrics.storage.status, "available");
  assert.equal(metrics.jobs.enabled, true);
  assert.ok(metrics.requests.endpoints.every((endpoint) => !endpoint.route.includes("token-")));
});

testOnBackends("production session cookies are Secure and retain their intended HttpOnly split", async (_t, { pool, startBackend }) => {
  const { baseUrl } = await startBackend(testConfig({ nodeEnv: "production" }), {
    email: { async send() { return { mode: "test" }; } },
    mediaStorage: {
      provider: "azure",
      isRemote: true,
      stagingDir: os.tmpdir(),
      async checkReady() { throw new Error("storage is not configured in this test"); },
      async getMetrics() { return { status: "unavailable", totalBytes: null, availableBytes: null }; },
    },
  });
  const live = await fetch(`${baseUrl}/api/health/live`);
  assert.equal(live.status, 200);
  const ready = await fetch(`${baseUrl}/api/health/ready`);
  assert.equal(ready.status, 503);
  assert.deepEqual((await ready.json()).checks, {
    database: "ok",
    mediaStorage: "unavailable",
  });
  const learner = await createMember(pool, { role: "learner" });
  const login = await fetch(`${baseUrl}/api/v1/auth/sessions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: learner.email, password: "CorrectHorseBattery!" }),
  });
  assert.equal(login.status, 200);
  const cookies = login.headers.getSetCookie();
  const sessionCookie = cookies.find((cookie) => cookie.startsWith("edtech_session="));
  const csrfCookie = cookies.find((cookie) => cookie.startsWith("edtech_csrf="));
  assert.match(sessionCookie, /; Secure(?:;|$)/);
  assert.match(sessionCookie, /; HttpOnly(?:;|$)/);
  assert.match(sessionCookie, /; SameSite=Lax(?:;|$)/);
  assert.match(csrfCookie, /; Secure(?:;|$)/);
  assert.doesNotMatch(csrfCookie, /; HttpOnly(?:;|$)/);
});

testOnBackends("mutating requests are bounded by a rate limit", async (t, { pool, startBackend }) => {
  const dataDir=fs.mkdtempSync(path.join(os.tmpdir(),"edtech-rate-"));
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
  let limited=false;
  for(let index=0;index<65;index+=1) {
    const response=await fetch(`${baseUrl}/api/v1/auth/sessions`,{
      method:"POST",
      headers:{"Content-Type":"application/json"},
      body:"{}",
    });
    if(response.status===429) limited=true;
  }
  assert.equal(limited,true);
});
