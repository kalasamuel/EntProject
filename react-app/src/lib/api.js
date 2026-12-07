import { useEffect, useRef, useState } from "react";

export function csrfHeaders(headers = {}) {
  const cookie = typeof document === "undefined"
    ? undefined
    : document.cookie.split("; ").find((item) => item.startsWith("edtech_csrf="));
  return cookie
    ? { ...headers, "X-CSRF-Token": decodeURIComponent(cookie.split("=")[1]) }
    : headers;
}

export class ApiError extends Error {
  constructor(message, status, payload) {
    super(message);
    this.status = status;
    this.code = payload?.code;
    this.payload = payload;
  }
}

// JSON request with the session cookie and CSRF header. Throws ApiError on failure.
export async function apiRequest(path, { method = "GET", body, form } = {}) {
  const options = { method, credentials: "include", headers: method === "GET" ? {} : csrfHeaders() };
  if (form) {
    options.body = form;
  } else if (body !== undefined) {
    options.headers["Content-Type"] = "application/json";
    options.body = JSON.stringify(body);
  }
  let response;
  try {
    response = await fetch(path, options);
  } catch {
    throw new ApiError("Unable to reach the server. Check your connection and try again.", 0);
  }
  const payload = response.status === 204 ? {} : await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new ApiError(payload.error || `Request failed (${response.status}).`, response.status, payload);
  }
  return payload;
}

// Loads the signed-in user. status is "loading", "signed-in" or "signed-out".
export function useSession() {
  const [state, setState] = useState({ status: "loading", user: null, memberships: [] });
  useEffect(() => {
    let active = true;
    apiRequest("/api/v1/auth/session")
      .then((payload) => active && setState({ status: "signed-in", ...payload }))
      .catch(() => active && setState({ status: "signed-out", user: null, memberships: [] }));
    return () => { active = false; };
  }, []);
  return state;
}

export function organisationsWithRole(memberships, roles) {
  const seen = new Map();
  for (const membership of memberships) {
    if (roles.includes(membership.role) && !seen.has(membership.organisationId)) {
      seen.set(membership.organisationId, { id: membership.organisationId, name: membership.organisationName });
    }
  }
  return [...seen.values()];
}

export function dashboardFor(memberships = []) {
  const roles = memberships.map((membership) => membership.role);
  if (roles.includes("platform_admin")) return "/pages/admin/dashboard.html";
  if (roles.includes("organisation_admin")) return "/pages/organisation/dashboard.html";
  if (roles.includes("instructor")) return "/pages/instructor/dashboard.html";
  return "/pages/learner/dashboard.html";
}

// Loads JSON from a GET endpoint. Pass null as the path to wait.
export function useApi(path) {
  const [state, setState] = useState({ status: "loading", data: null, error: "" });
  const [version, setVersion] = useState(0);
  const loadedPath = useRef(null);
  useEffect(() => {
    if (!path) return undefined;
    let active = true;
    // A reload keeps the records on screen; a new path starts from empty.
    if (loadedPath.current !== path) setState({ status: "loading", data: null, error: "" });
    loadedPath.current = path;
    apiRequest(path)
      .then((data) => active && setState({ status: "ready", data, error: "" }))
      .catch((error) => active && setState({ status: "error", data: null, error: error.message }));
    return () => { active = false; };
  }, [path, version]);
  return { ...state, reload: () => setVersion((current) => current + 1) };
}

export const ROLE_LABELS = {
  learner: "Learner",
  instructor: "Instructor",
  organisation_admin: "Organisation admin",
  platform_admin: "Platform admin",
};

export function formatDate(value) {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? ""
    : date.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}
