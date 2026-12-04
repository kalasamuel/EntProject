import { useEffect, useState } from "react";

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
