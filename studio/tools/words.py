# Word-level transcript for one audio file, printed as JSON on stdout.
#   python tools/words.py <audio.wav> [model]
# Prints {"model", "device", "words": [{"text", "start", "end"}], "text"}.
# Needs: pip install openai-whisper  (uses your GPU automatically when CUDA is there)
#
# English and Roman Urdu, mixed the way people talk: the default model ("small") is Whisper's
# multilingual one, told the speech is English and primed with a line of Roman Urdu. It then writes
# Urdu in Roman letters ("Lekin in teeno ke beech...") instead of Urdu or Hindi script, and English
# as English. An ".en" model (small.en) is English only. RAVYN_WHISPER_PROMPT changes the priming line.
# The multilingual model downloads once (about 460 MB); with no internet it falls back to small.en.
import json, os, sys

PRIME = os.environ.get("RAVYN_WHISPER_PROMPT", "Haan bhai, kya haal hai? Aaj main aap ko batata hoon. So this is the story, yaar.")

def main():
    import torch, whisper
    src = sys.argv[1]
    name = sys.argv[2] if len(sys.argv) > 2 else "small"
    dev = "cuda" if torch.cuda.is_available() else "cpu"
    try:
        model = whisper.load_model(name, device=dev)
    except Exception as e:   # no internet for the first download: the English model the kit always had
        if name.endswith(".en"): raise
        print(f"could not load {name} ({e}); using small.en", file=sys.stderr)
        name = "small.en"; model = whisper.load_model(name, device=dev)
    kw = {} if name.endswith(".en") else {"language": "en", "initial_prompt": PRIME}
    r = model.transcribe(src, word_timestamps=True, fp16=(dev == "cuda"), condition_on_previous_text=False, **kw)
    words = []
    for seg in r.get("segments", []):
        for w in seg.get("words", []):
            t = w["word"].strip()
            if t:
                words.append({"text": t, "start": round(float(w["start"]), 3), "end": round(float(w["end"]), 3)})
    print(json.dumps({"model": name, "device": dev, "words": words, "text": r.get("text", "").strip()}))

if __name__ == "__main__":
    main()
