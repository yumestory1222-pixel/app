#!/usr/bin/env python3
"""Nano Banana (Gemini image model) CLI: prompt -> image file.

Usage:
  python3 scripts/nanobanana.py "a cat astronaut, watercolor" [-o generated-images] [-a 16:9] [-i ref.png ...]

API key: GEMINI_API_KEY (or GOOGLE_API_KEY). In Claude Code cloud sessions a
network secret for generativelanguage.googleapis.com is injected by the proxy,
so a dummy value is used when no key is set.
Model: NANOBANANA_MODEL env or --model (default gemini-2.5-flash-image).
Prints the saved image paths, one per line.
"""
import argparse, base64, datetime, json, mimetypes, os, re, sys, urllib.request, urllib.error

DEFAULT_MODEL = os.environ.get("NANOBANANA_MODEL", "gemini-2.5-flash-image")
ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
EXT = {"image/png": ".png", "image/jpeg": ".jpg", "image/webp": ".webp"}


def slug(text, n=40):
    s = re.sub(r"[^\w]+", "-", text.lower(), flags=re.UNICODE).strip("-")
    return (s[:n].strip("-") or "image")


def main():
    p = argparse.ArgumentParser(description="Generate images with Nano Banana (Gemini).")
    p.add_argument("prompt", help="image prompt")
    p.add_argument("-o", "--out", default="generated-images", help="output folder")
    p.add_argument("-a", "--aspect", help="aspect ratio, e.g. 1:1, 16:9, 9:16, 4:3, 3:4")
    p.add_argument("-i", "--image", action="append", default=[], help="reference/input image to edit (repeatable)")
    p.add_argument("-m", "--model", default=DEFAULT_MODEL)
    a = p.parse_args()

    key = os.environ.get("GEMINI_API_KEY") or os.environ.get("GOOGLE_API_KEY") or "proxy-injected"

    parts = [{"text": a.prompt}]
    for path in a.image:
        mime = mimetypes.guess_type(path)[0] or "image/png"
        with open(path, "rb") as f:
            parts.append({"inline_data": {"mime_type": mime, "data": base64.b64encode(f.read()).decode()}})

    body = {"contents": [{"parts": parts}],
            "generationConfig": {"responseModalities": ["TEXT", "IMAGE"]}}
    if a.aspect:
        body["generationConfig"]["imageConfig"] = {"aspectRatio": a.aspect}

    req = urllib.request.Request(
        ENDPOINT.format(model=a.model), data=json.dumps(body).encode(),
        headers={"Content-Type": "application/json", "x-goog-api-key": key}, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=180) as r:
            data = json.load(r)
    except urllib.error.HTTPError as e:
        sys.exit(f"API error {e.code}: {e.read().decode(errors='replace')[:2000]}")

    os.makedirs(a.out, exist_ok=True)
    stamp = datetime.datetime.now().strftime("%Y%m%d-%H%M%S")
    saved, notes = [], []
    for cand in data.get("candidates", []):
        for part in (cand.get("content") or {}).get("parts", []):
            inline = part.get("inlineData") or part.get("inline_data")
            if inline:
                mime = inline.get("mimeType") or inline.get("mime_type") or "image/png"
                path = os.path.join(a.out, f"{stamp}-{slug(a.prompt)}-{len(saved)+1}{EXT.get(mime, '.png')}")
                with open(path, "wb") as f:
                    f.write(base64.b64decode(inline["data"]))
                saved.append(os.path.abspath(path))
            elif part.get("text"):
                notes.append(part["text"])

    if notes:
        print("MODEL NOTE: " + " ".join(notes).strip(), file=sys.stderr)
    if not saved:
        reason = json.dumps(data.get("promptFeedback") or data.get("candidates", [{}])[0].get("finishReason"), ensure_ascii=False)
        sys.exit(f"No image returned. Reason: {reason}")
    print("\n".join(saved))


if __name__ == "__main__":
    main()
