import fs from "node:fs";
import path from "node:path";
import express from "express";

// Serves the built React app from the same origin as the API, for hosts
// with one web service and no Nginx. The headers match nginx.conf.
const SITE_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "no-referrer",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  "Content-Security-Policy": "default-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; "
    + "object-src 'none'; script-src 'self'; "
    + "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdnjs.cloudflare.com; "
    + "font-src 'self' https://fonts.gstatic.com https://cdnjs.cloudflare.com data:; "
    + "img-src 'self' data: https://images.unsplash.com; connect-src 'self'; "
    + "media-src 'self' blob: https://*.blob.core.windows.net https://pub-735aa787016c48c6ae2320879efeac28.r2.dev;",
};

export function createStaticSite(distDir) {
  const root = path.resolve(distDir);
  const indexFile = path.join(root, "index.html");
  if (!fs.existsSync(indexFile)) {
    throw new Error(`FRONTEND_DIST has no index.html: ${root}`);
  }
  const files = express.static(root, { index: "index.html", fallthrough: true });
  const router = express.Router();
  router.use((request, response, next) => {
    if (request.path.startsWith("/api/") || !["GET", "HEAD"].includes(request.method)) {
      next();
      return;
    }
    for (const [name, value] of Object.entries(SITE_HEADERS)) response.setHeader(name, value);
    files(request, response, () => {
      // Page routes such as /pages/learner/dashboard.html are handled by the React router.
      const extension = path.extname(request.path);
      if (extension && extension !== ".html") {
        response.status(404).end();
        return;
      }
      response.sendFile(indexFile);
    });
  });
  return router;
}
