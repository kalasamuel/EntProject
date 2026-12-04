import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { testOnBackends } from "./helpers/backend.js";

function cookieHeader(response) {
  const cookies = response.headers.getSetCookie?.() || [];
  if (cookies.length) return cookies.map((cookie) => cookie.split(";")[0]).join("; ");
  const cookie = response.headers.get("set-cookie");
  return cookie ? cookie.split(";")[0] : "";
}

testOnBackends("platform administrator creates course, module, lesson, translation and version", async (t, { pool, startBackend }) => {
  const suffix = crypto.randomUUID();
  const email = `phase17-${suffix}@example.test`;
  const passwordHash = await bcrypt.hash("Phase17Password123!", 12);
  const role = await pool.query("SELECT id FROM roles WHERE name='platform_admin'");
  const user = await pool.query(`
    INSERT INTO users (email,password_hash,display_name,status)
    VALUES ($1,$2,'Phase 17 Admin','active')
    RETURNING id
  `, [email,passwordHash]);
  const org = await pool.query(`
    INSERT INTO organisations (name,slug,organisation_type,status)
    VALUES ('Phase 17 Organisation',$1,'ngo','active')
    RETURNING id
  `, [`phase17-${suffix}`]);
  await pool.query(`
    INSERT INTO organisation_memberships (organisation_id,user_id,role_id,status)
    VALUES ($1,$2,$3,'active')
  `, [org.rows[0].id,user.rows[0].id,role.rows[0].id]);

  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "edtech-content-"));
  const config = {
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
    body:JSON.stringify({email,password:"Phase17Password123!"}),
  });
  assert.equal(login.status,200);
  const cookies=cookieHeader(login);
  const csrf=cookies.match(/edtech_csrf=([^;]+)/)?.[1];
  const headers={"Content-Type":"application/json",Cookie:cookies,"X-CSRF-Token":csrf};

  const courseResponse=await fetch(`${baseUrl}/api/v1/courses`,{
    method:"POST",headers,
    body:JSON.stringify({
      title:"Digital Foundations Pilot",
      description:"Platform digital literacy course",
      learningObjectives:["Recognise computer parts","Browse safely"],
      category:"Digital literacy",
      difficulty:"beginner",
      targetAudience:"Adult learners",
      estimatedDuration:"10 weeks",
      languages:["en","lg"],
      status:"draft",
    }),
  });
  assert.equal(courseResponse.status,201);
  const course=(await courseResponse.json()).course;

  const moduleResponse=await fetch(`${baseUrl}/api/v1/courses/${course.id}/modules`,{
    method:"POST",headers,
    body:JSON.stringify({
      title:"Introduction",
      description:"Getting started",
      learningObjectives:["Identify a computer"],
      position:0,
    }),
  });
  assert.equal(moduleResponse.status,201);
  const moduleRow=(await moduleResponse.json()).module;

  const lessonResponse=await fetch(`${baseUrl}/api/v1/modules/${moduleRow.id}/lessons`,{
    method:"POST",headers,
    body:JSON.stringify({
      title:"Introduction to Computers",
      objective:"Identify what a computer is",
      description:"A practical introduction",
      position:0,
      content:{
        en:{title:"Introduction to Computers",sections:["A computer is a tool"]},
        exercises:["Name one everyday use"],
      },
    }),
  });
  assert.equal(lessonResponse.status,201);
  const lesson=(await lessonResponse.json()).lesson;

  const updateResponse=await fetch(`${baseUrl}/api/v1/lessons/${lesson.id}`,{
    method:"PATCH",headers,
    body:JSON.stringify({
      title:"Introduction to Computers - revised",
      position:1,
      changeReason:"Correct terminology",
      content:{
        en:{title:"Introduction to Computers - revised",sections:["A computer processes information"]},
      },
    }),
  });
  assert.equal(updateResponse.status,200);

  const translationResponse=await fetch(`${baseUrl}/api/v1/lessons/${lesson.id}/translations`,{
    method:"POST",headers,
    body:JSON.stringify({
      language:"lg",
      status:"draft",
      content:{title:"Enyanjana y'ebyuma"},
    }),
  });
  assert.equal(translationResponse.status,201);

  const contentResponse=await fetch(`${baseUrl}/api/v1/courses/${course.id}/content`,{headers});
  assert.equal(contentResponse.status,200);
  const contentPayload=await contentResponse.json();
  const contentModule=contentPayload.modules.find((item)=>item.module_id===moduleRow.id);
  assert.deepEqual(contentModule.lessons.map((item)=>item.id),[lesson.id]);

  const translationList=await fetch(`${baseUrl}/api/v1/lessons/${lesson.id}/translations`,{headers});
  assert.equal(translationList.status,200);
  assert.ok((await translationList.json()).translations.some((item)=>item.language==="lg"));
  const translationEdit=await fetch(`${baseUrl}/api/v1/lessons/${lesson.id}/translations/lg`,{
    method:"PATCH",headers,
    body:JSON.stringify({content:{title:"Enyanjula ku kompyuta"},status:"draft"}),
  });
  assert.equal(translationEdit.status,200);
  assert.equal((await translationEdit.json()).translation.content_json.title,"Enyanjula ku kompyuta");

  const mediaResponse=await fetch(`${baseUrl}/api/v1/lessons/${lesson.id}/media`,{
    method:"POST",headers,
    body:JSON.stringify({storageKey:`lessons/${lesson.id}/handout.pdf`,role:"download",contentType:"application/pdf",sizeBytes:1024}),
  });
  assert.equal(mediaResponse.status,201);

  const licenseResponse=await fetch(`${baseUrl}/api/v1/courses/${course.id}/licenses/${org.rows[0].id}`,{
    method:"PUT",headers,body:JSON.stringify({status:"active"}),
  });
  assert.equal(licenseResponse.status,200);
  const licenses=await fetch(`${baseUrl}/api/v1/courses/${course.id}/licenses`,{headers});
  assert.deepEqual((await licenses.json()).licenses.map((item)=>item.organisation_id),[org.rows[0].id]);

  const unpublishDraft=await fetch(`${baseUrl}/api/v1/lessons/${lesson.id}/unpublish`,{method:"POST",headers,body:"{}"});
  assert.equal(unpublishDraft.status,409);

  const versions=await pool.query(
    "SELECT count(*)::int AS count FROM lesson_versions WHERE lesson_id=$1",
    [lesson.id],
  );
  assert.equal(versions.rows[0].count,2);

  const reasons=await pool.query(
    "SELECT reason FROM lesson_change_reasons WHERE lesson_id=$1",
    [lesson.id],
  );
  assert.equal(reasons.rows[0]?.reason,"Correct terminology");

  await pool.query(
    "UPDATE lessons SET status='processing_complete',editorial_status='pending_educational_review' WHERE id=$1",
    [lesson.id],
  );
  await pool.query(
    "UPDATE lesson_versions SET editorial_status='pending_educational_review' WHERE lesson_id=$1",
    [lesson.id],
  );

  const blockedPublish=await fetch(`${baseUrl}/api/v1/lessons/${lesson.id}/publish`,{
    method:"POST",headers,
  });
  assert.equal(blockedPublish.status,409);

  const educationalReview=await fetch(`${baseUrl}/api/v1/lessons/${lesson.id}/reviews`,{
    method:"POST",headers,
    body:JSON.stringify({
      reviewType:"educational",
      decision:"approved",
      comments:"Factually accurate.",
    }),
  });
  assert.equal(educationalReview.status,201);

  const languageReview=await fetch(`${baseUrl}/api/v1/lessons/${lesson.id}/reviews`,{
    method:"POST",headers,
    body:JSON.stringify({
      reviewType:"language",
      decision:"approved",
      comments:"Terminology is consistent.",
    }),
  });
  assert.equal(languageReview.status,201);

  const publish=await fetch(`${baseUrl}/api/v1/lessons/${lesson.id}/publish`,{
    method:"POST",headers,
  });
  assert.equal(publish.status,200);
  const published=await publish.json();
  assert.equal(published.status,"published");

  const progress=await fetch(`${baseUrl}/api/v1/learner/progress/lessons/${lesson.id}`,{
    method:"PUT",
    headers,
    body:JSON.stringify({progress:100,exerciseCompleted:true}),
  });
  assert.equal(progress.status,200);

  const dashboard=await fetch(`${baseUrl}/api/v1/learner/dashboard`,{
    headers:{Cookie:cookies},
  });
  assert.equal(dashboard.status,200);
  const dashboardBody=await dashboard.json();
  assert.ok(dashboardBody.lessonsCompleted >= 1);

  const profile=await fetch(`${baseUrl}/api/v1/users/me`,{
    method:"PATCH",
    headers,
    body:JSON.stringify({
      name:"Phase 17 Learner",
      locale:"lg",
      learningPreferences:{audioExplanations:true,reminders:false},
    }),
  });
  assert.equal(profile.status,200);

  const assessmentResponse=await fetch(`${baseUrl}/api/v1/assessments`,{
    method:"POST",headers,
    body:JSON.stringify({
      title:"Digital Safety Check",
      courseId:course.id,
      organisationId:org.rows[0].id,
      passMark:50,
      attemptLimit:3,
      timeLimitMinutes:30,
      eligibility:{mandatoryLessons:[lesson.id]},
      questions:[
        {
          type:"single_choice",
          prompt:"Which action is safest?",
          explanation:"Use a unique strong password.",
          points:1,
          options:[
            {text:"Reuse a password",correct:false},
            {text:"Use a unique strong password",correct:true},
          ],
        },
        {
          type:"single_choice",
          prompt:"Which is suspicious?",
          explanation:"Unexpected urgent requests need verification.",
          points:1,
          options:[
            {text:"A known colleague's normal message",correct:false},
            {text:"An unexpected urgent password request",correct:true},
          ],
        },
      ],
    }),
  });
  assert.equal(assessmentResponse.status,201);
  const assessment=(await assessmentResponse.json()).assessment;

  const publishAssessment=await fetch(`${baseUrl}/api/v1/assessments/${assessment.id}/publish`,{
    method:"PATCH",headers,body:"{}",
  });
  assert.equal(publishAssessment.status,200);

  const assessmentDetail=await fetch(`${baseUrl}/api/v1/assessments/${assessment.id}`,{
    headers:{Cookie:cookies},
  });
  assert.equal(assessmentDetail.status,200);
  const detail=await assessmentDetail.json();
  assert.equal(detail.questions.some((question)=>JSON.stringify(question).includes("correct")),false);

  const attemptResponse=await fetch(`${baseUrl}/api/v1/assessments/${assessment.id}/attempts`,{
    method:"POST",headers,body:"{}",
  });
  assert.equal(attemptResponse.status,201);
  const attempt=(await attemptResponse.json());

  const submit=await fetch(`${baseUrl}/api/v1/attempts/${attempt.attemptId}/submit`,{
    method:"POST",headers,
    body:JSON.stringify({
      responses:[
        {questionId:detail.questions[0].id,selectedOptionIds:[detail.questions[0].options[1].id]},
        {questionId:detail.questions[1].id,selectedOptionIds:[detail.questions[1].options[1].id]},
      ],
    }),
  });
  assert.equal(submit.status,200);
  const result=await submit.json();
  assert.equal(result.percentage,100);
  assert.equal(result.passed,true);

  const savedResult=await fetch(`${baseUrl}/api/v1/attempts/${attempt.attemptId}/result`,{
    headers:{Cookie:cookies},
  });
  assert.equal(savedResult.status,200);
});
