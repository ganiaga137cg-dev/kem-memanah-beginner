const SHORT_SCORE_NAMES = [
  "mujahid",
  "rayyan",
  "naufal",
  "qayyum",
  "zikry",
  "ariana",
  "iyman",
  "hanan",
  "ellisya",
  "humaira",
  "faryana",
  "farzana",
  "aisyah",
] as const;

/**
 * Shortens registered participant names for score-entry screens only.
 * The original full name remains unchanged in the database and records.
 */
export function scoreDisplayName(fullName: string, nickname?: string | null): string {
  const savedNickname = nickname?.trim();
  if (savedNickname) return savedNickname;
  const normalized = fullName
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("ms-MY");
  const nameParts = new Set<string>(normalized.match(/[a-z]+/g) ?? []);
  const matchedName = SHORT_SCORE_NAMES.find((name) => nameParts.has(name));

  if (!matchedName) return fullName.trim() || fullName;
  return matchedName.charAt(0).toLocaleUpperCase("ms-MY") + matchedName.slice(1);
}
