const readingWeightPerMinute = 600;
export const underOneMinute = "<1min";

export function remainingTime(weight: number) {
  if (weight <= 0) return "";
  if (weight < readingWeightPerMinute) return underOneMinute;
  const minutes = Math.round(weight / readingWeightPerMinute);
  if (minutes < 60) return `~${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  return `~${hours} h${remainder ? ` ${String(remainder).padStart(2, "0")}` : ""}`;
}
