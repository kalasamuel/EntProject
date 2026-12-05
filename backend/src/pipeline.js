import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  lessonTextValues,
  translateLessonContent,
  validateLessonContent,
} from "./lesson-content.js";
import { toWebVtt } from "./subtitles.js";

export function createLessonPipeline({
  db,
  transcriber,
  generator,
  translator,
  mediaStorage,
  maxProcessingChars = 100_000,
}) {
  return {
    async process(lessonId) {
      const lesson = await db.getLesson(lessonId);
      if (!lesson) {
        throw new Error(`Lesson ${lessonId} does not exist.`);
      }

      let currentStage = lesson.content?.en
        ? "translating"
        : lesson.transcript?.en
          ? "generating"
          : "transcribing";
      let downloadedVideoPath = null;

      try {
        let videoPath = lesson.video_path;
        if (!videoPath && lesson.video_storage_key && mediaStorage) {
          downloadedVideoPath = path.join(os.tmpdir(), `edtech-${crypto.randomUUID()}.mp4`);
          videoPath = await mediaStorage.downloadToFile(
            lesson.video_storage_key,
            downloadedVideoPath,
          );
        }
        let englishSegments = lesson.transcript?.en;
        if (!Array.isArray(englishSegments) || englishSegments.length === 0) {
          if (!videoPath) throw new Error("The lesson source video is unavailable.");
          currentStage = "transcribing";
          await db.setStatus(lessonId, currentStage);
          englishSegments = await transcriber.transcribe(
            videoPath,
            ({ percent, seconds, duration }) => {
              const progress = Math.max(0, Math.min(99, Math.round(percent)));
              const elapsed = Math.floor(seconds);
              const total = Math.floor(duration);
              const formatTime = (value) =>
                `${Math.floor(value / 60)}:${String(value % 60).padStart(2, "0")}`;
              db.setProgress(
                lessonId,
                progress,
                `Transcribing audio: ${formatTime(elapsed)} of ${formatTime(total)}`,
              );
            },
          );
          if (!Array.isArray(englishSegments) || englishSegments.length === 0) {
            throw new Error("No English speech was detected.");
          }
        }
        await db.setProgress(lessonId, 100, "Transcription complete");
        const transcriptCharacters = englishSegments.reduce(
          (total, segment) => total + (typeof segment.text === "string" ? segment.text.length : 0),
          0,
        );
        if (transcriptCharacters > maxProcessingChars) {
          throw new Error(`Transcript exceeds the ${maxProcessingChars}-character processing limit.`);
        }
        const englishSubtitles = toWebVtt(englishSegments);
        if (!lesson.transcript?.en) {
          await db.saveEnglishTranscript(lessonId, englishSegments);
        }

        let englishLesson = lesson.content?.en;
        if (validateLessonContent(englishLesson)) {
          currentStage = "generating";
          await db.setStatus(lessonId, currentStage);
          englishLesson = await generator.generateLesson(englishSegments, {
            lessonTitle: lesson.title || "",
            instructorDescription: lesson.description || "",
            courseTitle: lesson.course_title || "",
            moduleTitle: lesson.module_title || "",
            learningObjectives: lesson.course_objectives || lesson.module_objectives || [],
            learnerLevel: "beginner",
            technicalVocabulary: [],
            desiredStructure: "introduction, explanations, demonstrations/examples, key points, quiz",
          });
          const lessonError = validateLessonContent(englishLesson, englishSegments);
          if (lessonError) {
            throw new Error(`Generated lesson is invalid: ${lessonError}`);
          }
          await db.saveEnglishLesson(lessonId, englishLesson);
        }

        currentStage = "translating";
        await db.setStatus(lessonId, currentStage);
        const sourceValues = [
          ...englishSegments.map((segment) => segment.text),
          ...lessonTextValues(englishLesson),
        ];
        const translationCharacters = sourceValues.reduce((total, text) => total + text.length, 0);
        if (translationCharacters > maxProcessingChars) {
          throw new Error(`Lesson content exceeds the ${maxProcessingChars}-character translation limit.`);
        }
        const translatedValues = await translator.translateMany(sourceValues, {
          onProgress: ({ completed, total, percent }) => {
            db.setProgress(
              lessonId,
              Math.max(0, Math.min(99, Math.round(percent))),
              `Translating to Luganda: ${completed} of ${total} text segments`,
            );
          },
        });
        if (!Array.isArray(translatedValues) || translatedValues.length !== sourceValues.length
            || translatedValues.some((text) => typeof text !== "string" || !text.trim())) {
          throw new Error("Translation returned incomplete Luganda content.");
        }
        const transcriptTranslationCount = englishSegments.length;
        const lugandaSegments = englishSegments.map((segment, index) => ({
          ...segment,
          text: translatedValues[index],
        }));
        const lugandaLesson = translateLessonContent(
          englishLesson,
          translatedValues.slice(transcriptTranslationCount),
        );
        const lugandaValidationError = validateLessonContent(lugandaLesson);
        if (lugandaValidationError) {
          throw new Error(`Translated lesson is invalid: ${lugandaValidationError}`);
        }
        const content = { en: englishLesson, lg: lugandaLesson };
        const transcript = { en: englishSegments, lg: lugandaSegments };
        const subtitles = {
          en: englishSubtitles,
          lg: toWebVtt(lugandaSegments),
        };

        await db.completeLesson(lessonId, content, transcript, subtitles);
      } catch (error) {
        await db.setStatus(
          lessonId,
          "failed",
          `Lesson processing failed during ${currentStage}.`,
          currentStage,
        );
        throw error;
      } finally {
        if (downloadedVideoPath) await fs.rm(downloadedVideoPath, { force: true });
      }
    },
  };
}
