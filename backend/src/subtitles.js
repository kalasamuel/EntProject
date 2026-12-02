function toTimestamp(seconds) {
  const milliseconds = Math.max(0, Math.round(seconds * 1000));
  const hours = Math.floor(milliseconds / 3_600_000);
  const minutes = Math.floor((milliseconds % 3_600_000) / 60_000);
  const wholeSeconds = Math.floor((milliseconds % 60_000) / 1000);
  const remainder = milliseconds % 1000;

  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(wholeSeconds).padStart(2, "0")}.${String(remainder).padStart(3, "0")}`;
}

export function toWebVtt(segments) {
  const cues = segments.map((segment, index) => {
    if (!Number.isFinite(segment.start) || !Number.isFinite(segment.end)
        || segment.start < 0 || segment.end <= segment.start
        || typeof segment.text !== "string" || !segment.text.trim()) {
      throw new Error("Transcript contains an invalid subtitle segment.");
    }

    return `${index + 1}\n${toTimestamp(segment.start)} --> ${toTimestamp(segment.end)}\n${segment.text.trim()}`;
  });

  return `WEBVTT\n\n${cues.join("\n\n")}\n`;
}
