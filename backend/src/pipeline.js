import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  lessonTextValues,
  translateLessonContent,
  validateLessonContent,
} from "./lesson-content.js";
import { SUNBIRD_TARGET_LANGUAGES } from "./providers/sunbird-translate.js";
import { toWebVtt } from "./subtitles.js";

const SUNBIRD_TRANSLATION_SCOPE = "objectives_and_all_sections";

function log(logger, level, event, details) {
  const write = logger?.[level];
  if (typeof write === "function") write.call(logger, event, details);
}

function safeErrorDetails(error) {
  const message = error instanceof Error ? error.message : "";
  const httpStatus = Number(error?.httpStatus)
    || Number(/\((\d{3})\)/.exec(message)?.[1])
    || undefined;
  const code = typeof error?.code === "string" && /^[A-Za-z0-9_-]{1,60}$/.test(error.code)
    ? error.code
    : undefined;
  const causeCode = typeof error?.cause?.code === "string"
      && /^[A-Za-z0-9_-]{1,60}$/.test(error.cause.code)
    ? error.cause.code
    : undefined;
  const retryAfter = typeof error?.retryAfter === "string"
      && /^[A-Za-z0-9 ,:-]{1,60}$/.test(error.retryAfter)
    ? error.retryAfter
    : undefined;
  const providerErrorCode = Number.isSafeInteger(error?.providerErrorCode)
    ? error.providerErrorCode
    : typeof error?.providerErrorCode === "string"
        && /^[A-Za-z0-9_-]{1,60}$/.test(error.providerErrorCode)
      ? error.providerErrorCode
      : undefined;
  const providerErrorStatus = typeof error?.providerErrorStatus === "string"
      && /^[A-Za-z0-9_-]{1,60}$/.test(error.providerErrorStatus)
    ? error.providerErrorStatus
    : undefined;
  const providerErrorMessage = typeof error?.providerErrorMessage === "string"
      && /^((GEMINI|SUNBIRD|GOOGLE_TRANSLATE)_HTTP_ERROR)$/.test(code || "")
    ? error.providerErrorMessage
      .replace(/[\u0000-\u001f\u007f]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 300)
    : undefined;
  return {
    errorName: error instanceof Error ? error.name : "UnknownError",
    ...(httpStatus ? { httpStatus } : {}),
    ...(code ? { errorCode: code } : {}),
    ...(causeCode ? { errorCauseCode: causeCode } : {}),
    ...(retryAfter ? { retryAfter } : {}),
    ...(providerErrorCode !== undefined ? { providerErrorCode } : {}),
    ...(providerErrorStatus ? { providerErrorStatus } : {}),
    ...(providerErrorMessage ? { providerErrorMessage } : {}),
  };
}

export function createLessonPipeline({
  db,
  transcriber,
  generator,
  translator,
  mediaStorage,
  logger = console,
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
      const pipelineStartedAt = Date.now();
      const translationProvider = translator.name || "custom";
      let downloadedVideoPath = null;
      let currentTargetLanguage = null;
      let transcriptionStartedAt = null;

      try {
        const targetLanguages = Array.isArray(lesson.target_languages)
          ? [...new Set(lesson.target_languages)]
          : ["lg"];
        if (targetLanguages.length === 0
            || targetLanguages.some((language) =>
              !Object.hasOwn(SUNBIRD_TARGET_LANGUAGES, language))) {
          throw new Error("The lesson has an invalid target language selection.");
        }

        log(logger, "info", "lesson_pipeline_started", {
          lessonId,
          stage: currentStage,
          targetLanguages,
          translationProvider,
          transcriber: transcriber.name || "custom",
          transcriptionModel: transcriber.model || "custom",
          generationModel: generator.model || generator.name || "custom",
          transcriptCheckpointAvailable: Array.isArray(lesson.transcript?.en)
            && lesson.transcript.en.length > 0,
          englishLessonCheckpointAvailable: Boolean(lesson.content?.en),
        });

        let videoPath = lesson.video_path;
        if (!videoPath && lesson.video_storage_key && mediaStorage) {
          const downloadStartedAt = Date.now();
          log(logger, "info", "lesson_pipeline_media_download_started", { lessonId });
          downloadedVideoPath = path.join(os.tmpdir(), `edtech-${crypto.randomUUID()}.mp4`);
          videoPath = await mediaStorage.downloadToFile(
            lesson.video_storage_key,
            downloadedVideoPath,
          );
          log(logger, "info", "lesson_pipeline_media_download_completed", {
            lessonId,
            durationMs: Date.now() - downloadStartedAt,
          });
        }
        let englishSegments = lesson.transcript?.en;
        if (!Array.isArray(englishSegments) || englishSegments.length === 0) {
          if (!videoPath) throw new Error("The lesson source video is unavailable.");
          currentStage = "transcribing";
          log(logger, "info", "lesson_pipeline_stage_started", { lessonId, stage: currentStage });
          transcriptionStartedAt = Date.now();
          await db.setStatus(lessonId, currentStage);
          englishSegments = await transcriber.transcribe(
            videoPath,
            ({ percent, seconds, duration, message }) => {
              const progress = Math.max(0, Math.min(99, Math.round(percent)));
              if (typeof message === "string" && message) {
                db.setProgress(lessonId, progress, message);
                return;
              }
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
        } else {
          log(logger, "info", "lesson_pipeline_stage_skipped", {
            lessonId,
            stage: "transcribing",
            reason: "saved_checkpoint",
            segmentCount: englishSegments.length,
          });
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
        if (transcriptionStartedAt !== null) {
          log(logger, "info", "lesson_pipeline_stage_completed", {
            lessonId,
            stage: "transcribing",
            durationMs: Date.now() - transcriptionStartedAt,
            segmentCount: englishSegments.length,
          });
        }

        let englishLesson = lesson.content?.en;
        if (validateLessonContent(englishLesson)) {
          currentStage = "generating";
          log(logger, "info", "lesson_pipeline_stage_started", { lessonId, stage: currentStage });
          const stageStartedAt = Date.now();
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
          log(logger, "info", "lesson_pipeline_stage_completed", {
            lessonId,
            stage: currentStage,
            durationMs: Date.now() - stageStartedAt,
          });
        } else {
          log(logger, "info", "lesson_pipeline_stage_skipped", {
            lessonId,
            stage: "generating",
            reason: "saved_checkpoint",
          });
        }

        currentStage = "translating";
        const translationStartedAt = Date.now();
        log(logger, "info", "lesson_pipeline_stage_started", {
          lessonId,
          stage: currentStage,
          translationProvider,
          targetLanguages,
        });
        await db.setStatus(lessonId, currentStage);
        const sourceValues = [
          ...englishSegments.map((segment) => segment.text),
          ...lessonTextValues(englishLesson),
        ];
        const transcriptTranslationCount = englishSegments.length;
        const sunbirdObjectiveCount = englishLesson.objectives.length;
        const sunbirdSectionValues = englishLesson.sections
          .flatMap(({ heading, content: sectionContent }) => [heading, sectionContent]);
        const sunbirdTranslationValues = [
          ...englishLesson.objectives,
          ...sunbirdSectionValues,
        ];
        const fullTranslationCharacters = sourceValues.reduce(
          (total, text) => total + text.length,
          0,
        );
        const partialTranslationCharacters = sunbirdTranslationValues.reduce(
          (total, text) => total + text.length,
          0,
        );
        const plannedTranslationCharacters = targetLanguages.reduce(
          (total, language) => total + (
            language === "lg" ? fullTranslationCharacters : partialTranslationCharacters
          ),
          0,
        );
        if (plannedTranslationCharacters > maxProcessingChars) {
          throw new Error(`Selected-language translation input exceeds the ${maxProcessingChars}-character processing limit.`);
        }

        const content = { en: englishLesson };
        const transcript = { en: englishSegments };
        const subtitles = { en: englishSubtitles };
        let completedLanguages = 0;
        let completedTranslationItems = 0;
        const totalTranslationSegments = targetLanguages.reduce(
          (total, language) => total + (
            language === "lg" ? sourceValues.length : sunbirdTranslationValues.length
          ),
          0,
        );

        for (const targetLanguage of targetLanguages) {
          currentTargetLanguage = targetLanguage;
          const languageName = SUNBIRD_TARGET_LANGUAGES[targetLanguage].name;
          const languageTranslator = translator.nameForLanguage?.(targetLanguage)
            || translationProvider;
          const isFullTranslation = targetLanguage === "lg";
          const isSunbird = targetLanguage !== "lg" && languageTranslator === "sunbird";
          const languageSourceValues = isFullTranslation ? sourceValues : sunbirdTranslationValues;
          const languageStartedAt = Date.now();
          log(logger, "info", "lesson_pipeline_language_translation_started", {
            lessonId,
            translationProvider: languageTranslator,
            targetLanguage,
            translationScope: isFullTranslation
              ? "full_lesson_and_transcript"
              : SUNBIRD_TRANSLATION_SCOPE,
            itemCount: languageSourceValues.length,
          });
          const savedCheckpoints = lesson.translationCheckpoints?.[targetLanguage] || [];
          const translatedValues = [];
          const reportProgress = (languageCompleted, percent = 0) => {
            const overallCompleted = completedTranslationItems + languageCompleted;
            const overallPercent = totalTranslationSegments
              ? (overallCompleted / totalTranslationSegments) * 100
              : percent;
            db.setProgress(
              lessonId,
              Math.max(0, Math.min(99, Math.round(overallPercent))),
              `Translating to ${languageName}: ${languageCompleted} of ${languageSourceValues.length} text fields`,
            );
          };

          if (isSunbird) {
            for (const [index, sourceText] of languageSourceValues.entries()) {
              const checkpoint = savedCheckpoints[index];
              if (checkpoint?.source === sourceText
                  && typeof checkpoint.translated === "string"
                  && checkpoint.translated.trim()) {
                translatedValues.push(checkpoint.translated);
                reportProgress(index + 1);
                continue;
              }

              const response = await translator.translateMany([sourceText], { targetLanguage });
              if (!Array.isArray(response) || response.length !== 1
                  || typeof response[0] !== "string" || !response[0].trim()) {
                throw new Error(`Translation returned incomplete ${languageName} content.`);
              }
              const [translatedText] = response;
              await db.saveTranslationCheckpoint(
                lessonId,
                targetLanguage,
                index,
                sourceText,
                translatedText,
              );
              translatedValues.push(translatedText);
              log(logger, "info", "lesson_pipeline_translation_request_completed", {
                lessonId,
                translationProvider: languageTranslator,
                targetLanguage,
                requestIndex: index + 1,
                requestCount: languageSourceValues.length,
                completedItems: index + 1,
                totalItems: languageSourceValues.length,
                fieldIndex: index + 1,
                fieldCount: languageSourceValues.length,
              });
              reportProgress(index + 1);
            }
          } else {
            const translations = await translator.translateMany(languageSourceValues, {
              targetLanguage,
              onProgress: ({ completed, percent, requestIndex, requestCount }) => {
                if (Number.isInteger(requestIndex) && Number.isInteger(requestCount)) {
                  log(logger, "info", "lesson_pipeline_translation_request_completed", {
                    lessonId,
                    translationProvider: languageTranslator,
                    targetLanguage,
                    requestIndex,
                    requestCount,
                    completedItems: completed,
                    totalItems: languageSourceValues.length,
                  });
                }
                reportProgress(completed, percent);
              },
            });
            if (!Array.isArray(translations)) {
              throw new Error(`Translation returned incomplete ${languageName} content.`);
            }
            translatedValues.push(...translations);
          }
          if (!Array.isArray(translatedValues)
              || translatedValues.length !== languageSourceValues.length
              || translatedValues.some((text) => typeof text !== "string" || !text.trim())) {
            throw new Error(`Translation returned incomplete ${languageName} content.`);
          }

          let translatedSegments = englishSegments;
          let translatedLesson;
          if (isFullTranslation) {
            translatedSegments = englishSegments.map((segment, index) => ({
              ...segment,
              text: translatedValues[index],
            }));
            translatedLesson = translateLessonContent(
              englishLesson,
              translatedValues.slice(transcriptTranslationCount),
            );
          } else {
            translatedLesson = {
              ...englishLesson,
              objectives: translatedValues.slice(0, sunbirdObjectiveCount),
              sections: englishLesson.sections.map((section, index) => (
                {
                  ...section,
                  heading: translatedValues[sunbirdObjectiveCount + index * 2],
                  content: translatedValues[sunbirdObjectiveCount + index * 2 + 1],
                }
              )),
            };
          }
          const validationError = validateLessonContent(translatedLesson);
          if (validationError) {
            throw new Error(`Translated ${languageName} lesson is invalid: ${validationError}`);
          }

          content[targetLanguage] = translatedLesson;
          transcript[targetLanguage] = translatedSegments;
          subtitles[targetLanguage] = toWebVtt(translatedSegments);
          completedLanguages += 1;
          completedTranslationItems += languageSourceValues.length;
          log(logger, "info", "lesson_pipeline_language_translation_completed", {
            lessonId,
            translationProvider: languageTranslator,
            targetLanguage,
            itemCount: translatedValues.length,
            translationScope: isFullTranslation
              ? "full_lesson_and_transcript"
              : SUNBIRD_TRANSLATION_SCOPE,
            durationMs: Date.now() - languageStartedAt,
          });
        }

        await db.completeLesson(
          lessonId,
          content,
          transcript,
          subtitles,
          translator.name || "custom",
        );
        log(logger, "info", "lesson_pipeline_stage_completed", {
          lessonId,
          stage: currentStage,
          translationProvider,
          durationMs: Date.now() - translationStartedAt,
          completedLanguageCount: completedLanguages,
        });
        log(logger, "info", "lesson_pipeline_completed", {
          lessonId,
          durationMs: Date.now() - pipelineStartedAt,
        });
      } catch (error) {
        log(logger, "error", "lesson_pipeline_failed", {
          lessonId,
          stage: currentStage,
          ...(currentTargetLanguage ? { targetLanguage: currentTargetLanguage } : {}),
          ...(currentStage === "translating"
            ? {
              translationProvider: translator.nameForLanguage?.(currentTargetLanguage)
                || translationProvider,
            }
            : {}),
          durationMs: Date.now() - pipelineStartedAt,
          ...safeErrorDetails(error),
        });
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
