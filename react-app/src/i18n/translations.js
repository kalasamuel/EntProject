import { Children, cloneElement, isValidElement } from "react";
import { phraseBook } from "./phraseBook.js";
import { pageTranslations } from "./pageTranslations.js";

const phraseBookLower = Object.fromEntries(
  Object.entries(phraseBook).map(([key, value]) => [key.toLowerCase(), value]),
);
const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const phrasePattern = new RegExp(
  Object.keys(phraseBook)
    .sort((left, right) => right.length - left.length)
    .map((key) => {
      const expression = escapeRegExp(key);
      return /^[A-Za-z]+$/.test(key) ? `\\b${expression}\\b` : expression;
    })
    .join("|"),
  "gi",
);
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

export function translateText(value) {
  return value.replace(
    phrasePattern,
    (match) => phraseBook[match] ?? phraseBookLower[match.toLowerCase()] ?? match,
  );
}

function translatePageText(value, page) {
  if (!page) return translateText(value);
  const messages = pageTranslations[page];
  if (!messages) return value;
  const exact = messages[value] ?? messages[value.trim()];
  if (exact !== undefined) return exact;
  const caseInsensitive = Object.keys(messages).find(
    (english) => english.toLowerCase() === value.trim().toLowerCase(),
  );
  if (caseInsensitive) return messages[caseInsensitive];
  // Text built with numbers (scores, counts, weeks) never matches a whole
  // entry, so translate its known phrases instead of leaving it in English.
  return /\d/.test(value) ? translateText(value) : value;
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
      return language === "Luganda"
        ? translatePageText(child, page)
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
          language === "Luganda"
            ? translatePageText(child.props[attribute], page)
            : child.props[attribute];
      }
    }

    if (isComponent) {
      for (const [name, value] of Object.entries(child.props)) {
        if (contentProps.has(name)) {
          props[name] =
            language === "Luganda"
              ? typeof value === "string"
                ? translatePageText(value, page)
                : translateChildren(value, childInsideCourseCard, language, page)
              : value;
        } else if (name === "item" && value && typeof value === "object") {
          props[name] =
            language === "Luganda" ? translateContentRecord(value, page) : value;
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

function translateContentRecord(value, page, key) {
  if (typeof value === "string") {
    return contentRecordKeys.has(key)
      ? translatePageText(value, page)
      : value;
  }

  if (Array.isArray(value)) {
    return value.map((item) => translateContentRecord(item, page, key));
  }

  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([name, item]) => [
        name,
        translateContentRecord(item, page, name),
      ]),
    );
  }

  return value;
}

export function translateTree(children, language, page) {
  return translateChildren(children, false, language, page);
}
