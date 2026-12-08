// Phrase books for the languages added after Luganda, keyed by language code.
// Luganda keeps its own phrase book in phraseBook.js.
import { phraseBook as sw } from "./phrasebooks/sw.js";
import { phraseBook as nyn } from "./phrasebooks/nyn.js";
import { phraseBook as xog } from "./phrasebooks/xog.js";
import { phraseBook as nyo } from "./phrasebooks/nyo.js";

export const phraseBooks = { sw, nyn, xog, nyo };
