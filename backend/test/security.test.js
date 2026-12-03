import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import pg from "pg";
import { createBackend } from "../src/server.js";

test("API rejects foreign origin and adds security headers", { skip: !process.env.DATABASE_URL }, async (t) => {
  const dataDir=fs.mkdtempSync(path.join(os.tmpdir(),"edtech-security-"));
  const config={
    nodeEnv:"test",
    databaseUrl:process.env.DATABASE_URL,
    dataDir,
    uploadsDir:path.join(dataDir,"uploads"),
    databasePath:path.join(dataDir,"lessons.sqlite"),
    frontendOrigin:"http://127.0.0.1:5173",
    instructorApiToken:"security-local-token-123",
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

test("mutating requests are bounded by a rate limit", { skip: !process.env.DATABASE_URL }, async (t) => {
  const dataDir=fs.mkdtempSync(path.join(os.tmpdir(),"edtech-rate-"));
  const config={
    nodeEnv:"test",
    databaseUrl:process.env.DATABASE_URL,
    dataDir,
    uploadsDir:path.join(dataDir,"uploads"),
    databasePath:path.join(dataDir,"lessons.sqlite"),
    frontendOrigin:"http://127.0.0.1:5173",
    instructorApiToken:"security-rate-token-123",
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
