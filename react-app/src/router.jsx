import { useEffect, useState } from "react";
import { BrowserRouter, Route, Routes, useLocation } from "react-router-dom";
import Phase2Preview, { getPageVariant } from "./Phase2Preview.jsx";
import {
  LanguageProvider,
  LocalizedContent,
  useLanguage,
} from "./context/LanguageContext.jsx";
import {
  AboutPage,
  ContactPage,
  CourseDetailPage,
  CoursesPage,
  LandingPage,
  OrganisationsPage,
} from "./pages/PublicPages.jsx";
import {
  ForgotPasswordPage,
  LoginPage,
  RegisterPage,
  ResetPasswordPage,
  VerifyEmailPage,
} from "./pages/AuthPages.jsx";
import {
  AssessmentPage,
  CertificatesPage,
  DashboardPage,
  LessonPage,
  MyLearningPage,
  ProfilePage,
  ProgressPage,
} from "./pages/LearnerPages.jsx";
import {
  ClassDetailPage,
  ClassesPage,
  DashboardPage as InstructorDashboardPage,
  LearnerDetailPage,
  PracticalWorkPage,
  ReportsPage,
} from "./pages/InstructorPages.jsx";
import {
  CertificatesPage as OrganisationCertificatesPage,
  CohortDetailPage,
  DashboardPage as OrganisationDashboardPage,
  LearnersPage,
  ProgrammesPage,
  ReportsPage as OrganisationReportsPage,
  SettingsPage,
} from "./pages/OrganisationPages.jsx";
import {
  CertificatesPage as AdminCertificatesPage,
  ContentLibraryPage,
  DashboardPage as AdminDashboardPage,
  LessonEditorPage,
  OrganisationsPage as AdminOrganisationsPage,
  SubscriptionsPage,
  TranslationsPage,
  UsersPage,
} from "./pages/AdminPages.jsx";

const sourceRoutes = [
  "/",
  "/index.html",
  "/pages/public/courses.html",
  "/pages/public/course-detail.html",
  "/pages/public/organisations.html",
  "/pages/public/about.html",
  "/pages/public/contact.html",
  "/pages/auth/login.html",
  "/pages/auth/register.html",
  "/pages/auth/forgot-password.html",
  "/pages/auth/reset-password.html",
  "/pages/auth/verify-email.html",
  "/pages/learner/dashboard.html",
  "/pages/learner/my-learning.html",
  "/pages/learner/lesson.html",
  "/pages/learner/assessment.html",
  "/pages/learner/progress.html",
  "/pages/learner/certificates.html",
  "/pages/learner/profile.html",
  "/pages/instructor/dashboard.html",
  "/pages/instructor/classes.html",
  "/pages/instructor/class-detail.html",
  "/pages/instructor/learner-detail.html",
  "/pages/instructor/practical-work.html",
  "/pages/instructor/reports.html",
  "/pages/organisation/dashboard.html",
  "/pages/organisation/programmes.html",
  "/pages/organisation/cohort-detail.html",
  "/pages/organisation/learners.html",
  "/pages/organisation/reports.html",
  "/pages/organisation/certificates.html",
  "/pages/organisation/settings.html",
  "/pages/admin/dashboard.html",
  "/pages/admin/organisations.html",
  "/pages/admin/users.html",
  "/pages/admin/content-library.html",
  "/pages/admin/lesson-editor.html",
  "/pages/admin/translations.html",
  "/pages/admin/certificates.html",
  "/pages/admin/subscriptions.html",
];

const migratedPages = {
  "/pages/public/courses.html": {
    Page: CoursesPage,
    title: "Courses - EdTech",
    bodyClass: "public-page",
  },
  "/pages/public/course-detail.html": {
    Page: CourseDetailPage,
    title: "Course details - EdTech",
    bodyClass: "public-page",
  },
  "/pages/public/organisations.html": {
    Page: OrganisationsPage,
    title: "For Organisations - EdTech",
    bodyClass: "public-page",
  },
  "/pages/public/about.html": {
    Page: AboutPage,
    title: "About EdTech",
    bodyClass: "public-page",
  },
  "/pages/public/contact.html": {
    Page: ContactPage,
    title: "Contact EdTech",
    bodyClass: "public-page",
  },
  "/pages/auth/login.html": {
    Page: LoginPage,
    title: "Login - EdTech",
    bodyClass: "auth-page",
  },
  "/pages/auth/register.html": {
    Page: RegisterPage,
    title: "Join EdTech",
    bodyClass: "auth-page",
  },
  "/pages/auth/forgot-password.html": {
    Page: ForgotPasswordPage,
    title: "Forgot Password - EdTech",
    bodyClass: "auth-page",
  },
  "/pages/auth/reset-password.html": {
    Page: ResetPasswordPage,
    title: "Reset Password - EdTech",
    bodyClass: "auth-page",
  },
  "/pages/auth/verify-email.html": {
    Page: VerifyEmailPage,
    title: "Verify Email - EdTech",
    bodyClass: "auth-page",
  },
  "/pages/learner/dashboard.html": {
    Page: DashboardPage,
    title: "Learner Dashboard - EdTech",
    bodyClass: "learner-page",
  },
  "/pages/learner/my-learning.html": {
    Page: MyLearningPage,
    title: "My Learning - EdTech",
    bodyClass: "learner-page",
  },
  "/pages/learner/lesson.html": {
    Page: LessonPage,
    title: "Lesson - EdTech",
    bodyClass: "learner-page",
  },
  "/pages/learner/assessment.html": {
    Page: AssessmentPage,
    title: "Assessment - EdTech",
    bodyClass: "learner-page",
  },
  "/pages/learner/progress.html": {
    Page: ProgressPage,
    title: "Progress - EdTech",
    bodyClass: "learner-page",
  },
  "/pages/learner/certificates.html": {
    Page: CertificatesPage,
    title: "Certificates - EdTech",
    bodyClass: "learner-page",
  },
  "/pages/learner/profile.html": {
    Page: ProfilePage,
    title: "Profile - EdTech",
    bodyClass: "learner-page",
  },
  "/pages/instructor/dashboard.html": {
    Page: InstructorDashboardPage,
    title: "Instructor Dashboard - EdTech",
    bodyClass: "instructor-page",
  },
  "/pages/instructor/classes.html": {
    Page: ClassesPage,
    title: "My Classes - EdTech",
    bodyClass: "instructor-page",
  },
  "/pages/instructor/class-detail.html": {
    Page: ClassDetailPage,
    title: "Class Detail - EdTech",
    bodyClass: "instructor-page",
  },
  "/pages/instructor/learner-detail.html": {
    Page: LearnerDetailPage,
    title: "Learner Detail - EdTech",
    bodyClass: "instructor-page",
  },
  "/pages/instructor/practical-work.html": {
    Page: PracticalWorkPage,
    title: "Practical Work - EdTech",
    bodyClass: "instructor-page",
  },
  "/pages/instructor/reports.html": {
    Page: ReportsPage,
    title: "Teaching Reports - EdTech",
    bodyClass: "instructor-page",
  },
  "/pages/organisation/dashboard.html": {
    Page: OrganisationDashboardPage,
    title: "Organisation Overview - EdTech",
    bodyClass: "organisation-page",
  },
  "/pages/organisation/programmes.html": {
    Page: ProgrammesPage,
    title: "Training Programmes - EdTech",
    bodyClass: "organisation-page",
  },
  "/pages/organisation/cohort-detail.html": {
    Page: CohortDetailPage,
    title: "Cohort Detail - EdTech",
    bodyClass: "organisation-page",
  },
  "/pages/organisation/learners.html": {
    Page: LearnersPage,
    title: "Manage Learners - EdTech",
    bodyClass: "organisation-page",
  },
  "/pages/organisation/reports.html": {
    Page: OrganisationReportsPage,
    title: "Programme Performance - EdTech",
    bodyClass: "organisation-page",
  },
  "/pages/organisation/certificates.html": {
    Page: OrganisationCertificatesPage,
    title: "Certificates and Achievements - EdTech",
    bodyClass: "organisation-page",
  },
  "/pages/organisation/settings.html": {
    Page: SettingsPage,
    title: "Organisation Settings - EdTech",
    bodyClass: "organisation-page",
  },
  "/pages/admin/dashboard.html": {
    Page: AdminDashboardPage,
    title: "Platform Overview - EdTech",
    bodyClass: "admin-page",
  },
  "/pages/admin/organisations.html": {
    Page: AdminOrganisationsPage,
    title: "Organisations - EdTech",
    bodyClass: "admin-page",
  },
  "/pages/admin/users.html": {
    Page: UsersPage,
    title: "User Management - EdTech",
    bodyClass: "admin-page",
  },
  "/pages/admin/content-library.html": {
    Page: ContentLibraryPage,
    title: "Learning Content - EdTech",
    bodyClass: "admin-page",
  },
  "/pages/admin/lesson-editor.html": {
    Page: LessonEditorPage,
    title: "Lesson Editor - EdTech",
    bodyClass: "admin-page",
  },
  "/pages/admin/translations.html": {
    Page: TranslationsPage,
    title: "Translation Management - EdTech",
    bodyClass: "admin-page",
  },
  "/pages/admin/certificates.html": {
    Page: AdminCertificatesPage,
    title: "Certificate Registry - EdTech",
    bodyClass: "admin-page",
  },
  "/pages/admin/subscriptions.html": {
    Page: SubscriptionsPage,
    title: "Subscriptions - EdTech",
    bodyClass: "admin-page",
  },
};

function CertificateVerificationPage() {
  const { pathname }=useLocation();
  const code=decodeURIComponent(pathname.split("/").pop()||"");
  const [result,setResult]=useState(null);
  const [error,setError]=useState("");

  useEffect(()=>{
    let active=true;
    fetch(`/api/v1/public/certificates/${encodeURIComponent(code)}`)
      .then(async (response)=>{
        const payload=await response.json();
        if(!response.ok) throw new Error(payload.error||"Certificate not found.");
        if(active) setResult(payload.certificate);
      })
      .catch((requestError)=>{
        if(active) setError(requestError.message);
      });
    return ()=>{active=false};
  },[code]);

  return (
    <main className="page-main" style={{minHeight:"60vh",padding:"var(--space-8)"}}>
      <section className="card" style={{maxWidth:"680px",margin:"0 auto"}}>
        <span className="eyebrow">EdTech certificate verification</span>
        <h1>Credential status</h1>
        {error && <p role="alert">{error}</p>}
        {result && (
          <div>
            <h2>{result.status==="valid"?"Valid certificate":"Revoked certificate"}</h2>
            <p><strong>Issuer:</strong> {result.issuer||"EdTech"}</p>
            <p><strong>Course:</strong> {result.course||"Learning programme"}</p>
            <p><strong>Achievement:</strong> {result.achievementType==="completion"?"Certificate of completion":"Certificate of assessed competency"}</p>
            <p><strong>Issued:</strong> {new Date(result.issuedAt).toLocaleDateString("en-UG")}</p>
            <p><strong>Certificate ID:</strong> {result.certificateNumber}</p>
            {result.status==="revoked" && <p><strong>Revoked:</strong> {result.revokedAt?new Date(result.revokedAt).toLocaleDateString("en-UG"):"Unknown date"}</p>}
          </div>
        )}
      </section>
    </main>
  );
}

function FoundationPage() {
  const { pathname, hash } = useLocation();
  const { t } = useLanguage();
  const variant = getPageVariant(pathname);
  const isLanding = pathname === "/" || pathname === "/index.html";
  const migratedPage = migratedPages[pathname];

  useEffect(() => {
    document.body.className =
      migratedPage?.bodyClass ?? (isLanding ? "landing-page" : variant.bodyClass);
    const title = isLanding
      ? "EdTech - Digital Skills in Local Languages"
      : migratedPage
        ? migratedPage.title
        : variant.title;
    document.title = t(title);
  }, [isLanding, migratedPage, t, variant]);

  useEffect(() => {
    if (!hash) return;
    requestAnimationFrame(() => {
      document
        .getElementById(decodeURIComponent(hash.slice(1)))
        ?.scrollIntoView();
    });
  }, [hash, pathname]);

  if (isLanding) {
    return (
      <LocalizedContent>
        <LandingPage />
      </LocalizedContent>
    );
  }
  if (migratedPage) {
    const Page = migratedPage.Page;
    return (
      <LocalizedContent>
        <Page currentPath={pathname} />
      </LocalizedContent>
    );
  }

  return (
    <LocalizedContent>
      <Phase2Preview currentPath={pathname} variant={variant} />
    </LocalizedContent>
  );
}

export default function AppRouter() {
  return (
    <LanguageProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/verify-certificate/:code" element={<CertificateVerificationPage />} />
          {sourceRoutes.map((path) => (
            <Route key={path} path={path} element={<FoundationPage />} />
          ))}
          <Route path="*" element={<FoundationPage />} />
        </Routes>
      </BrowserRouter>
    </LanguageProvider>
  );
}
