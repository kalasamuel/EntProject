import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const workerPath = path.resolve(here, "..", "transcribe.py");

export function createTranscriber(config) {
  return {
    name: "faster-whisper",
    model: config.whisperModel,
    transcribe(videoPath, onProgress = () => {}) {
      return new Promise((resolve, reject) => {
        const child = spawn(config.pythonBin, [
          workerPath,
          videoPath,
          config.whisperModel,
          config.whisperDevice,
          config.whisperComputeType,
        ], { windowsHide: true });

        let stdoutBuffer = "";
        let stderr = "";
        let result;
        child.stdout.setEncoding("utf8");
        child.stderr.setEncoding("utf8");
        child.stdout.on("data", (chunk) => {
          stdoutBuffer += chunk;
          let newlineIndex = stdoutBuffer.indexOf("\n");
          while (newlineIndex !== -1) {
            const line = stdoutBuffer.slice(0, newlineIndex).trim();
            stdoutBuffer = stdoutBuffer.slice(newlineIndex + 1);
            if (line) {
              try {
                const message = JSON.parse(line);
                if (message.type === "progress"
                    && Number.isFinite(message.percent)
                    && Number.isFinite(message.seconds)
                    && Number.isFinite(message.duration)
                    && message.duration > 0) {
                  onProgress(message);
                } else if (message.type === "result") {
                  result = message;
                }
              } catch (error) {
                stderr += `Invalid Whisper output: ${error.message}\n`;
              }
            }
            newlineIndex = stdoutBuffer.indexOf("\n");
          }
        });
        child.stderr.on("data", (chunk) => { stderr += chunk; });
        child.on("error", (error) => reject(new Error(`Could not start Whisper: ${error.message}`)));
        child.on("close", (code) => {
          if (code !== 0) {
            reject(new Error(`Whisper transcription failed: ${stderr.trim() || `exit code ${code}`}`));
            return;
          }

          const lastLine = stdoutBuffer.trim();
          if (lastLine) {
            try {
              const message = JSON.parse(lastLine);
              if (message.type === "result") {
                result = message;
              }
            } catch (error) {
              reject(new Error(`Whisper returned invalid output: ${error.message}`));
              return;
            }
          }
          if (!Array.isArray(result?.segments) || result.segments.length === 0) {
            reject(new Error("No speech was detected in the uploaded video."));
            return;
          }
          resolve(result.segments);
        });
      });
    },
  };
}
