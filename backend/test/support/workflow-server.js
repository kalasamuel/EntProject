// Starts the backend for the browser workflow tests with stand-in AI services,
// so a video upload is processed without Whisper, Gemini or network access.
// A video whose bytes contain "silent" has no speech, so processing fails.
import fs from "node:fs/promises";
import { loadConfig } from "../../src/config.js";
import { createBackend } from "../../src/server.js";

const luganda = {
  "Check a mobile money message": "Kebera obubaka bwa mobile money",
  "Check the sender and the amount before you act on a mobile money message.":
    "Kebera eyaweereza n’omuwendo nga tonnakola kintu ku bubaka bwa mobile money.",
  "Read who sent the message and compare the amount with your balance.":
    "Soma ani eyaweereza obubaka era ogeraageranye omuwendo ne ssente z’olina.",
  "Look at the sender": "Tunuulira eyaweereza",
  "A real message comes from the network's short code, not from a personal phone number.":
    "Obubaka obwa nnamaddala buva ku namba ennyimpi ey’omukutu, so si ku namba y’essimu y’omuntu.",
  "Real messages come from the network's short code.": "Obubaka obwa nnamaddala buva ku namba ennyimpi ey’omukutu.",
  "Who sends a real mobile money message?": "Ani aweereza obubaka bwa mobile money obwa nnamaddala?",
  "The network's short code": "Namba ennyimpi ey’omukutu",
  "A personal phone number": "Namba y’essimu y’omuntu",
  "Networks send confirmations from their short code.": "Emikutu giweereza obubaka bw’okukakasa okuva ku namba yaagyo ennyimpi.",
};

const providers = {
  transcriber: {
    name: "workflow-transcriber",
    async transcribe(videoPath) {
      const bytes = await fs.readFile(videoPath);
      if (bytes.includes("silent")) return [];
      return [{ start: 0, end: 8, text: "Read who sent the message and compare the amount with your balance." }];
    },
  },
  generator: {
    name: "workflow-generator",
    async generateLesson() {
      return {
        title: "Check a mobile money message",
        objectives: ["Check the sender and the amount before you act on a mobile money message."],
        sections: [{
          heading: "Look at the sender",
          content: "A real message comes from the network's short code, not from a personal phone number.",
          startTime: 0,
          endTime: 8,
        }],
        keyPoints: ["Real messages come from the network's short code."],
        quiz: [{
          question: "Who sends a real mobile money message?",
          options: ["The network's short code", "A personal phone number"],
          correctAnswerIndex: 0,
          explanation: "Networks send confirmations from their short code.",
        }],
      };
    },
  },
  translator: {
    name: "workflow-translator",
    async translateMany(values) {
      return values.map((value) => luganda[value] || `(Luganda) ${value}`);
    },
  },
};

const config = loadConfig();
const { app, db, queue } = await createBackend(config, { providers });
const server = app.listen(config.port, config.host, () => {
  console.log(`Workflow backend listening on http://${config.host}:${config.port}`);
});
queue.resumeQueued();

const shutdown = () => {
  server.close(() => {
    db.close();
    process.exit(0);
  });
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
