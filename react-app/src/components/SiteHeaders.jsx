import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import LanguageToggle from "./LanguageToggle.jsx";
import { LocalizedContent, useLanguage } from "../context/LanguageContext.jsx";
import { apiRequest } from "../lib/api.js";

const publicLinks = [
  ["Courses", "/pages/public/courses.html"],
  ["For Organisations", "/pages/public/organisations.html"],
  ["About Us", "/pages/public/about.html"],
  ["Features", "/#features"],
  ["Contact Us", "/pages/public/contact.html"],
];

const learnerLinks = [
  ["Dashboard", "/pages/learner/dashboard.html"],
  ["My Learning", "/pages/learner/my-learning.html"],
  ["Courses", "/pages/public/courses.html"],
  ["Assessments", "/pages/learner/assessment.html"],
  ["Progress", "/pages/learner/progress.html"],
  ["Certificates", "/pages/learner/certificates.html"],
];

const instructorLinks = [
  ["Dashboard", "/pages/instructor/dashboard.html"],
  ["My Classes", "/pages/instructor/classes.html"],
  ["Learners", "/pages/instructor/learner-detail.html"],
  ["Practical work", "/pages/instructor/practical-work.html"],
  ["Reports", "/pages/instructor/reports.html"],
];

const organisationLinks = [
  ["Dashboard", "/pages/organisation/dashboard.html"],
  ["Programmes", "/pages/organisation/programmes.html"],
  ["Cohorts", "/pages/organisation/cohort-detail.html"],
  ["Learners", "/pages/organisation/learners.html"],
  ["Reports", "/pages/organisation/reports.html"],
  ["Certificates", "/pages/organisation/certificates.html"],
];

const adminLinks = [
  ["Dashboard", "/pages/admin/dashboard.html"],
  ["Organisations", "/pages/admin/organisations.html"],
  ["Users", "/pages/admin/users.html"],
  ["Courses", "/pages/admin/content-library.html"],
  ["Translations", "/pages/admin/translations.html"],
  ["Certificates", "/pages/admin/certificates.html"],
  ["Subscriptions", "/pages/admin/subscriptions.html"],
];

function SiteLogo({ landing = false }) {
  return (
    <Link
      className="logo"
      to="/"
      aria-label={landing ? "YigaTech home" : undefined}
    >
      YigaTech
    </Link>
  );
}

function SiteNavigation({
  links,
  currentPath,
  className = "",
  landing = false,
}) {
  const { t } = useLanguage();

  return (
    <nav
      className={`site-nav${className ? ` ${className}` : ""}`}
      aria-label="Primary navigation"
    >
      {links.map(([label, href]) => {
        const target = href.split("#")[0];
        const isCurrent = !href.includes("#") && currentPath === target;
        return (
          <Link
            key={label}
            to={href}
            aria-current={isCurrent ? "page" : undefined}
          >
            {t(label)}
            {landing && label === "Courses" && (
              <i
                className="fas fa-chevron-down nav-icon"
                aria-hidden="true"
              />
            )}
          </Link>
        );
      })}
    </nav>
  );
}

function HeaderActions({ children }) {
  return (
    <LocalizedContent>
      <div className="header-actions">{children}</div>
    </LocalizedContent>
  );
}

function SignOutButton() {
  const { t } = useLanguage();

  function signOut() {
    if (!window.confirm("Signing out removes downloaded lessons and unsynchronised activity from this device. Continue?")) {
      return;
    }
    try {
      localStorage.setItem("edtech-local-logout-pending", "true");
      window.dispatchEvent(new Event("edtech-logout-pending"));
    } catch {
      window.alert("Secure sign out could not start because browser storage is unavailable.");
    }
  }

  return (
    <button className="btn btn-secondary" type="button" onClick={signOut} style={{ whiteSpace: "nowrap" }}>
      {t("Sign out")}
    </button>
  );
}

export function NotificationBell() {
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return undefined;
    let active = true;
    setError("");
    apiRequest("/api/v1/notifications")
      .then((payload) => {
        if (!active) return;
        setNotifications(payload.notifications || []);
        setUnreadCount(payload.unreadCount || 0);
      })
      .catch((requestError) => {
        if (active) setError(requestError.message || "Notifications could not be loaded.");
      });
    return () => { active = false; };
  }, [open]);

  async function markRead(notification) {
    if (!notification.read_at) {
      try {
        await apiRequest(`/api/v1/notifications/${notification.id}/read`, { method: "PATCH" });
        setNotifications((current) => current.map((item) =>
          item.id === notification.id ? { ...item, read_at: new Date().toISOString() } : item));
        setUnreadCount((count) => Math.max(0, count - 1));
      } catch (requestError) {
        setError(requestError.message || "Notification could not be marked as read.");
      }
    }
  }

  return (
    <div style={{ position: "relative" }}>
      <button className="icon-btn" type="button" aria-label={`${unreadCount} unread notifications`} onClick={() => setOpen((value) => !value)}>
        <i className="fas fa-bell" aria-hidden="true" />
        {unreadCount > 0 && <span className="tag" style={{ position: "absolute", top: "-8px", right: "-8px" }}>{unreadCount}</span>}
      </button>
      {open && (
        <div className="card" style={{ position: "absolute", right: 0, top: "calc(100% + 8px)", width: "320px", maxHeight: "360px", overflow: "auto", zIndex: 100 }}>
          <h2>Notifications</h2>
          {error && <p role="alert">{error}</p>}
          {notifications.length === 0 && !error && <p>No notifications.</p>}
          {notifications.map((notification) => (
            <article key={notification.id} style={{ padding: "0.75rem 0", borderBottom: "1px solid #ddd" }}>
              <strong>{notification.title}</strong>
              <p>{notification.body}</p>
              {notification.destination && (
                <Link to={notification.destination} onClick={() => markRead(notification)}>Open</Link>
              )}
            </article>
          ))}
        </div>
      )}
    </div>
  );
}

export function LandingNavigation({ currentPath }) {
  return (
    <SiteNavigation links={publicLinks} currentPath={currentPath} landing />
  );
}

export function PublicNavigation({ currentPath }) {
  return <SiteNavigation links={publicLinks} currentPath={currentPath} />;
}

export function AuthNavigation({
  backTo = "/",
  backLabel = "Back to home",
}) {
  return (
    <Link className="btn btn-secondary" to={backTo}>
      {backLabel}
    </Link>
  );
}

export function LearnerNavigation({ currentPath }) {
  return (
    <SiteNavigation
      links={learnerLinks}
      currentPath={currentPath}
      className="learner-nav"
    />
  );
}

export function InstructorNavigation({ currentPath }) {
  return <SiteNavigation links={instructorLinks} currentPath={currentPath} />;
}

export function OrganisationNavigation({ currentPath }) {
  return <SiteNavigation links={organisationLinks} currentPath={currentPath} />;
}

export function AdminNavigation({ currentPath }) {
  return <SiteNavigation links={adminLinks} currentPath={currentPath} />;
}

export function LandingHeader({ currentPath }) {
  return (
    <LocalizedContent>
      <header className="site-header landing-header">
        <SiteLogo landing />
        <LandingNavigation currentPath={currentPath} />
        <HeaderActions>
          <button
            className="icon-btn"
            type="button"
            aria-label="Search courses"
            data-search-toggle
          >
            <i className="fas fa-search" aria-hidden="true" />
          </button>
          <Link className="btn btn-secondary" to="/pages/auth/login.html">
            Login
          </Link>
          <Link className="btn btn-primary" to="/pages/auth/register.html">
            Join Us
          </Link>
        </HeaderActions>
        <LanguageToggle />
      </header>
    </LocalizedContent>
  );
}

export function PublicHeader({ currentPath }) {
  return (
    <LocalizedContent>
      <header className="site-header">
        <SiteLogo />
        <PublicNavigation currentPath={currentPath} />
        <HeaderActions>
          <Link className="btn btn-secondary" to="/pages/auth/login.html">
            Login
          </Link>
          <Link className="btn btn-primary" to="/pages/auth/register.html">
            Join Us
          </Link>
        </HeaderActions>
        <LanguageToggle />
      </header>
    </LocalizedContent>
  );
}

export function AuthHeader({ backTo, backLabel } = {}) {
  return (
    <LocalizedContent>
      <header className="site-header">
        <SiteLogo />
        <AuthNavigation backTo={backTo} backLabel={backLabel} />
        <LanguageToggle />
      </header>
    </LocalizedContent>
  );
}

export function LearnerHeader({ currentPath }) {
  return (
    <LocalizedContent>
      <header className="site-header">
        <SiteLogo />
        <LearnerNavigation currentPath={currentPath} />
        <HeaderActions>
          <NotificationBell />
          <SignOutButton />
        </HeaderActions>
        {currentPath === "/pages/learner/dashboard.html" && (
          <HeaderActions>
            <Link
              className="btn btn-secondary"
              to="/pages/learner/profile.html"
            >
              Profile
            </Link>
          </HeaderActions>
        )}
        <LanguageToggle />
      </header>
    </LocalizedContent>
  );
}

export function InstructorHeader({ currentPath }) {
  return (
    <LocalizedContent>
      <header className="site-header">
        <SiteLogo />
        <InstructorNavigation currentPath={currentPath} />
        <HeaderActions>
          <NotificationBell />
          <SignOutButton />
        </HeaderActions>
        {currentPath === "/pages/instructor/dashboard.html" && (
          <HeaderActions>
            <Link
              className="btn btn-secondary"
              to="/pages/learner/dashboard.html"
            >
              Learner view
            </Link>
          </HeaderActions>
        )}
        <LanguageToggle />
      </header>
    </LocalizedContent>
  );
}

export function OrganisationHeader({ currentPath }) {
  return (
    <LocalizedContent>
      <header className="site-header">
        <SiteLogo />
        <OrganisationNavigation currentPath={currentPath} />
        <HeaderActions>
          <NotificationBell />
          <SignOutButton />
        </HeaderActions>
        {currentPath === "/pages/organisation/dashboard.html" && (
          <HeaderActions>
            <Link
              className="btn btn-secondary"
              to="/pages/organisation/settings.html"
            >
              Settings
            </Link>
          </HeaderActions>
        )}
        <LanguageToggle />
      </header>
    </LocalizedContent>
  );
}

export function AdminHeader({ currentPath }) {
  return (
    <LocalizedContent>
      <header className="site-header">
        <SiteLogo />
        <AdminNavigation currentPath={currentPath} />
        <HeaderActions>
          <NotificationBell />
          <SignOutButton />
        </HeaderActions>
        <LanguageToggle />
      </header>
    </LocalizedContent>
  );
}
