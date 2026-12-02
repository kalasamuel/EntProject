import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const workerPath = path.resolve(here, "..", "transcribe.py");

export function createTranscriber(config) {
  return {
    transcribe(videoPath) {
      return new Promise((resolve, reject) => {
        const child = spawn(config.pythonBin, [
          workerPath,
          videoPath,
          config.whisperModel,
          config.whisperDevice,
          config.whisperComputeType,
        ], { windowsHide: true });

        let stdout = "";
        let stderr = "";
        child.stdout.setEncoding("utf8");
        child.stderr.setEncoding("utf8");
        child.stdout.on("data", (chunk) => { stdout += chunk; });
        child.stderr.on("data", (chunk) => { stderr += chunk; });
        child.on("error", (error) => reject(new Error(`Could not start Whisper: ${error.message}`)));
        child.on("close", (code) => {
          if (code !== 0) {
            reject(new Error(`Whisper transcription failed: ${stderr.trim() || `exit code ${code}`}`));
            return;
          }

          try {
            const result = JSON.parse(stdout);
            if (!Array.isArray(result.segments) || result.segments.length === 0) {
              throw new Error("No speech was detected in the uploaded video.");
            }
            resolve(result.segments);
          } catch (error) {
            reject(new Error(`Whisper returned invalid output: ${error.message}`));
          }
        });
      });
    },
  };
}
