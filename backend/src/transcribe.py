import json
import sys

from faster_whisper import WhisperModel


def emit(value):
    print(json.dumps(value, ensure_ascii=False), flush=True)


def main():
    if len(sys.argv) != 5:
        raise ValueError("Expected video path, model, device, and compute type.")

    video_path, model_name, device, compute_type = sys.argv[1:]
    model = WhisperModel(model_name, device=device, compute_type=compute_type)
    segments, info = model.transcribe(video_path, language="en", vad_filter=True)
    duration = info.duration
    result = []
    last_progress = -1

    for segment in segments:
        text = segment.text.strip()
        if text:
            result.append(
                {
                    "start": segment.start,
                    "end": segment.end,
                    "text": text,
                }
            )

        if duration and duration > 0:
            percent = min(99, int(segment.end / duration * 100))
            if percent > last_progress:
                emit({
                    "type": "progress",
                    "percent": percent,
                    "seconds": segment.end,
                    "duration": duration,
                })
                last_progress = percent

    emit({"type": "result", "segments": result})


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print(str(error), file=sys.stderr)
        sys.exit(1)
