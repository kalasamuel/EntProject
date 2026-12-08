import { Children, cloneElement, isValidElement } from "react";
import { phraseBook } from "./phraseBook.js";
import { buildPageTranslations, pageTranslations } from "./pageTranslations.js";
import { phraseBooks } from "./phrasebookIndex.js";
import { uiLanguageByName } from "./languages.js";

const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function createLanguagePack(book, pages) {
  const keys = Object.keys(book);
  return {
    book,
    pages,
    lower: Object.fromEntries(
      Object.entries(book).map(([key, value]) => [key.toLowerCase(), value]),
    ),
    pattern: keys.length
      ? new RegExp(
        keys
          .sort((left, right) => right.length - left.length)
          .map((key) => {
            const expression = escapeRegExp(key);
            return /^[A-Za-z]+$/.test(key) ? `\\b${expression}\\b` : expression;
          })
          .join("|"),
        "gi",
      )
      : null,
  };
}

// Luganda keeps its own phrase book and per-page dictionaries exactly as they are.
const languagePacks = new Map([
  ["Luganda", createLanguagePack(phraseBook, pageTranslations)],
]);

// Other languages are built from phrasebooks/<code>.js the first time they are
// used, the same way as Luganda. A key missing from the book keeps its English
// text. An empty value drops the word, as Luganda does for "the" and "a".
function languagePack(language) {
  if (languagePacks.has(language)) return languagePacks.get(language);
  const code = uiLanguageByName(language)?.code;
  const book = code ? phraseBooks[code] : undefined;
  if (!book) return null;
  const pack = createLanguagePack(book, buildPageTranslations(book));
  languagePacks.set(language, pack);
  return pack;
}

export function isTranslatedLanguage(language) {
  return languagePack(language) !== null;
}

const contentProps = new Set([
  "backLabel",
  "caption",
  "description",
  "eyebrow",
  "heading",
  "label",
  "meta",
  "text",
  "title",
  "visual",
]);
const contentRecordKeys = new Set([
  "description",
  "eyebrow",
  "label",
  "meta",
  "tag",
  "tags",
  "text",
  "title",
]);

export function translateText(value, language = "Luganda") {
  const pack = languagePack(language);
  if (!pack?.pattern) return value;
  return value.replace(
    pack.pattern,
    (match) => pack.book[match] ?? pack.lower[match.toLowerCase()] ?? match,
  );
}

function translatePageText(value, page, language) {
  if (!page) return translateText(value, language);
  const messages = languagePack(language)?.pages[page];
  if (!messages) return value;
  const exact = messages[value] ?? messages[value.trim()];
  if (exact !== undefined) return exact;
  const caseInsensitive = Object.keys(messages).find(
    (english) => english.toLowerCase() === value.trim().toLowerCase(),
  );
  if (caseInsensitive) return messages[caseInsensitive];
  // Text built with numbers (scores, counts, weeks) never matches a whole
  // entry, so translate its known phrases instead of leaving it in English.
  return /\d/.test(value) ? translateText(value, language) : value;
}

function isPreserved(element, insideCourseCard) {
  if (typeof element.type !== "string") {
    return false;
  }

  const { type, props } = element;
  const classNames = (props.className ?? "").split(/\s+/);

  return (
    ["script", "style", "noscript", "svg"].includes(type) ||
    props["aria-hidden"] === true ||
    props["aria-hidden"] === "true" ||
    classNames.includes("logo") ||
    classNames.includes("course-title") ||
    props["data-course-title"] !== undefined ||
    props["data-preserve-language"] !== undefined ||
    (insideCourseCard && ["h2", "h3"].includes(type))
  );
}

function translateChildren(children, insideCourseCard, language, page) {
  return Children.map(children, (child) => {
    if (typeof child === "string") {
      return isTranslatedLanguage(language)
        ? translatePageText(child, page, language)
        : child;
    }

    if (!isValidElement(child)) {
      return child;
    }

    if (isPreserved(child, insideCourseCard)) {
      return child;
    }

    const childInsideCourseCard =
      insideCourseCard || child.props["data-course-card"] !== undefined;
    const props = {};
    const isComponent = typeof child.type !== "string";

    for (const attribute of ["placeholder", "aria-label", "title", "alt"]) {
      if (typeof child.props[attribute] === "string") {
        props[attribute] =
          isTranslatedLanguage(language)
            ? translatePageText(child.props[attribute], page, language)
            : child.props[attribute];
      }
    }

    if (isComponent) {
      for (const [name, value] of Object.entries(child.props)) {
        if (contentProps.has(name)) {
          props[name] =
            isTranslatedLanguage(language)
              ? typeof value === "string"
                ? translatePageText(value, page, language)
                : translateChildren(value, childInsideCourseCard, language, page)
              : value;
        } else if (name === "item" && value && typeof value === "object") {
          props[name] =
            isTranslatedLanguage(language)
              ? translateContentRecord(value, page, language)
              : value;
        }
      }
    }

    props.children = translateChildren(
      child.props.children,
      childInsideCourseCard,
      language,
      page,
    );
    return cloneElement(child, props);
  });
}

function translateContentRecord(value, page, language, key) {
  if (typeof value === "string") {
    return contentRecordKeys.has(key)
      ? translatePageText(value, page, language)
      : value;
  }

  if (Array.isArray(value)) {
    return value.map((item) => translateContentRecord(item, page, language, key));
  }

  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([name, item]) => [
        name,
        translateContentRecord(item, page, language, name),
      ]),
    );
  }

  return value;
}

export function translateTree(children, language, page) {
  return translateChildren(children, false, language, page);
}
