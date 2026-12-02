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
  maxProcessingChars = 100_000,
}) {
  return {
    async process(lessonId) {
      const lesson = db.getLesson(lessonId);
      if (!lesson) {
        throw new Error(`Lesson ${lessonId} does not exist.`);
      }

      try {
        db.setStatus(lessonId, "transcribing");
        const englishSegments = await transcriber.transcribe(lesson.video_path);
        if (!Array.isArray(englishSegments) || englishSegments.length === 0) {
          throw new Error("No English speech was detected.");
        }
        const transcriptCharacters = englishSegments.reduce(
          (total, segment) => total + (typeof segment.text === "string" ? segment.text.length : 0),
          0,
        );
        if (transcriptCharacters > maxProcessingChars) {
          throw new Error(`Transcript exceeds the ${maxProcessingChars}-character processing limit.`);
        }
        const englishSubtitles = toWebVtt(englishSegments);

        db.setStatus(lessonId, "generating");
        const englishLesson = await generator.generateLesson(englishSegments);
        const lessonError = validateLessonContent(englishLesson);
        if (lessonError) {
          throw new Error(`Generated lesson is invalid: ${lessonError}`);
        }

        db.setStatus(lessonId, "translating");
        const sourceValues = [
          ...englishSegments.map((segment) => segment.text),
          ...lessonTextValues(englishLesson),
        ];
        const translationCharacters = sourceValues.reduce((total, text) => total + text.length, 0);
        if (translationCharacters > maxProcessingChars) {
          throw new Error(`Lesson content exceeds the ${maxProcessingChars}-character translation limit.`);
        }
        const translatedValues = await translator.translateMany(sourceValues);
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

        db.completeLesson(lessonId, content, transcript, subtitles);
      } catch (error) {
        db.setStatus(lessonId, "failed", error.message);
        throw error;
      }
    },
  };
}
