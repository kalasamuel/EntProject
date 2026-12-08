import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { LanguageProvider, LocalizedContent, useLanguage } from "../context/LanguageContext.jsx";
import LanguageToggle from "../components/LanguageToggle.jsx";
import { UI_LANGUAGES, normaliseLanguageName } from "./languages.js";
import { translateText } from "./translations.js";

// A small fixed Swahili book so the test does not depend on the draft wording
// in phrasebooks/sw.js.
vi.mock("./phrasebookIndex.js", () => ({
  phraseBooks: {
    sw: {
      "Back to home": "Rudi mwanzo",
      "Language": "Lugha",
      "Switch language to": "Badilisha lugha kuwa",
      "English": "Kiingereza",
      "Lessons": "Masomo",
    },
    nyn: {},
    xog: {},
    nyo: {},
  },
}));

function Code() {
  const { languageCode } = useLanguage();
  return <p data-testid="code">{languageCode}</p>;
}

function renderPage() {
  return render(
    <LanguageProvider>
      <LanguageToggle />
      <Code />
      <LocalizedContent page="/pages/auth/login.html">
        <p>Back to home</p>
        <p>Only in English</p>
        <p>3 Lessons</p>
      </LocalizedContent>
    </LanguageProvider>,
  );
}

afterEach(() => window.localStorage.removeItem("edtech-language"));

describe("website languages", () => {
  it("lists every website language by its own name", () => {
    renderPage();
    const options = Array.from(screen.getByRole("combobox", { name: "Language" }).options);
    expect(options.map((option) => option.textContent)).toEqual(
      UI_LANGUAGES.map((language) => language.nativeName),
    );
    expect(options.map((option) => option.value)).not.toContain("Rukiga");
  });

  it("switches to Swahili, translates known text and keeps English for missing keys", () => {
    renderPage();
    fireEvent.change(screen.getByRole("combobox", { name: "Language" }), {
      target: { value: "Swahili" },
    });

    expect(screen.getByText("Rudi mwanzo")).toBeInTheDocument();
    expect(screen.getByText("Only in English")).toBeInTheDocument();
    expect(screen.getByText("3 Masomo")).toBeInTheDocument();
    expect(document.documentElement.lang).toBe("sw");
    expect(screen.getByTestId("code")).toHaveTextContent("sw");
    expect(window.localStorage.getItem("edtech-language")).toBe("Swahili");
    expect(screen.getByRole("combobox", { name: "Lugha" })).toHaveValue("Swahili");

    fireEvent.click(screen.getByRole("button", { name: "Badilisha lugha kuwa Kiingereza" }));
    expect(screen.getByText("Back to home")).toBeInTheDocument();
    expect(document.documentElement.lang).toBe("en");
  });

  it("falls back to English for an unknown stored language", () => {
    window.localStorage.setItem("edtech-language", "Klingon");
    renderPage();
    expect(screen.getByText("Back to home")).toBeInTheDocument();
    expect(document.documentElement.lang).toBe("en");
    expect(screen.getByTestId("code")).toHaveTextContent("en");
    expect(screen.getByRole("button", { name: "Switch language to Luganda" })).toHaveAttribute("aria-pressed", "false");
    expect(normaliseLanguageName(undefined)).toBe("English");
    expect(normaliseLanguageName("Runyankole")).toBe("English");
  });

  it("still renders Luganda as before and the toggle still switches English and Luganda", () => {
    window.localStorage.setItem("edtech-language", "Luganda");
    renderPage();
    expect(screen.getByText("Ddayo ku ntandikwa")).toBeInTheDocument();
    expect(document.documentElement.lang).toBe("lg");
    expect(screen.getByTestId("code")).toHaveTextContent("lg");
    const toggle = screen.getByRole("button", { name: "Kyusa olulimi okudda ku Lungereza" });
    expect(toggle).toHaveAttribute("aria-pressed", "true");
    expect(translateText("Back to home")).toBe("Ddayo ku ntandikwa");

    fireEvent.click(toggle);
    expect(screen.getByText("Back to home")).toBeInTheDocument();
    expect(window.localStorage.getItem("edtech-language")).toBe("English");

    fireEvent.click(screen.getByRole("button", { name: "Switch language to Luganda" }));
    expect(screen.getByText("Ddayo ku ntandikwa")).toBeInTheDocument();
    expect(window.localStorage.getItem("edtech-language")).toBe("Luganda");
  });
});
