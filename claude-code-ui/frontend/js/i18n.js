/*
 * The interface's language: French when the browser is French, English
 * otherwise (the browser tests run in English). `t(fr, en)` picks one;
 * `LOCALE` is what dates and times are formatted with.
 */
export const FR = /^fr/i.test(navigator.language || '');
export const t = (fr, en) => (FR ? fr : en);
export const LOCALE = FR ? 'fr-BE' : undefined;
