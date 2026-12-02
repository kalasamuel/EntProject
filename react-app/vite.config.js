import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

const projectRoot = path.dirname(fileURLToPath(import.meta.url));
const backendEnvDirectory = path.resolve(projectRoot, "../backend");

export default defineConfig(({ mode }) => {
  const backendEnv = loadEnv(mode, backendEnvDirectory, "");
  const instructorToken = backendEnv.INSTRUCTOR_API_TOKEN;

  return {
    plugins: [react()],
    server: {
      proxy: {
        "/api": {
          target: "http://127.0.0.1:3001",
          changeOrigin: true,
          configure(proxy) {
            proxy.on("proxyReq", (proxyRequest, request) => {
              if (request.url?.startsWith("/api/instructor/") && instructorToken) {
                proxyRequest.setHeader("Authorization", `Bearer ${instructorToken}`);
              }
            });
          },
        },
      },
    },
    test: {
      environment: "jsdom",
      globals: true,
    },
  };
});
