import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { testOnBackends } from "./helpers/backend.js";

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

  const allowed=await fetch(`${baseUrl}/api/health`,{
    headers:{Origin:"http://127.0.0.1:5173"},
  });
  assert.equal(allowed.status,200);
  assert.equal(allowed.headers.get("x-frame-options"),"DENY");
  assert.equal(allowed.headers.get("x-content-type-options"),"nosniff");
  assert.match(allowed.headers.get("content-security-policy"),/frame-ancestors 'none'/);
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
