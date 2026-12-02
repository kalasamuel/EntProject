import json
import sys

from faster_whisper import WhisperModel


def main():
    if len(sys.argv) != 5:
        raise ValueError("Expected video path, model, device, and compute type.")

    video_path, model_name, device, compute_type = sys.argv[1:]
    model = WhisperModel(model_name, device=device, compute_type=compute_type)
    segments, _ = model.transcribe(video_path, language="en", vad_filter=True)

    result = [
        {
            "start": segment.start,
            "end": segment.end,
            "text": segment.text.strip(),
        }
        for segment in segments
        if segment.text.strip()
    ]
    print(json.dumps({"segments": result}, ensure_ascii=False))


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print(str(error), file=sys.stderr)
        sys.exit(1)
