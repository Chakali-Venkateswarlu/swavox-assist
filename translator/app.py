"""SwaVox local translator: free-form Telugu/Hindi <-> English with no API key.

Uses Meta's NLLB-200 distilled model (1.3B by default, 600M for slow machines) (open weights, no login needed; licence CC-BY-NC-4.0,
fine for this non-commercial prototype). Runs on CPU, or GPU when available.

  POST /translate  {"text": "...", "from": "te", "to": "en"}  ->  {"text": "..."}
  GET  /health                                                ->  {"ok": true, "model": "..."}
"""
import json
import os
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import torch
from transformers import AutoModelForSeq2SeqLM, AutoTokenizer

MODEL = os.environ.get("TRANSLATOR_MODEL", "facebook/nllb-200-distilled-1.3B")
CODES = {"en": "eng_Latn", "te": "tel_Telu", "hi": "hin_Deva", "ta": "tam_Taml", "kn": "kan_Knda", "ml": "mal_Mlym", "mr": "mar_Deva", "bn": "ben_Beng"}
DEVICE = "cuda" if torch.cuda.is_available() else "cpu"

print(f"loading {MODEL} on {DEVICE} ...", flush=True)
tokenizer = AutoTokenizer.from_pretrained(MODEL)
model = AutoModelForSeq2SeqLM.from_pretrained(MODEL, dtype=torch.float16 if DEVICE == "cuda" else torch.float32).to(DEVICE).eval()

# SwaVox medical LoRA adapter (trained by train/train_lora.py; results in train/RESULTS.md).
# Used only with the base model it was trained on; USE_ADAPTER=0 turns it off.
ADAPTER = os.path.join(os.path.dirname(os.path.abspath(__file__)), "adapter")
adapter_used = False
if os.environ.get("USE_ADAPTER", "1") != "0" and os.path.exists(os.path.join(ADAPTER, "adapter_config.json")):
    base = json.load(open(os.path.join(ADAPTER, "adapter_config.json"))).get("base_model_name_or_path")
    if base == MODEL:
        from peft import PeftModel

        model = PeftModel.from_pretrained(model, ADAPTER).merge_and_unload().to(model.dtype).eval()
        adapter_used = True
    else:
        print(f"adapter is for {base}, not {MODEL}: using the base model", flush=True)
lock = threading.Lock()  # one generation at a time keeps memory predictable
print(f"ready (medical adapter: {'on' if adapter_used else 'off'})", flush=True)


def translate(text: str, src: str, tgt: str) -> str:
    tokenizer.src_lang = CODES[src]
    batch = tokenizer(text[:1000], return_tensors="pt", truncation=True, max_length=256).to(DEVICE)
    with lock, torch.inference_mode():
        out = model.generate(**batch, forced_bos_token_id=tokenizer.convert_tokens_to_ids(CODES[tgt]), num_beams=4 if DEVICE == "cuda" else 2, max_new_tokens=256)
    return tokenizer.batch_decode(out, skip_special_tokens=True)[0].strip()


class Handler(BaseHTTPRequestHandler):
    def _send(self, code: int, body: dict) -> None:
        data = json.dumps(body, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self) -> None:
        if self.path == "/health":
            return self._send(200, {"ok": True, "model": MODEL, "device": DEVICE, "medical_adapter": adapter_used})
        self._send(404, {"error": "not found"})

    def do_POST(self) -> None:
        if self.path != "/translate":
            return self._send(404, {"error": "not found"})
        try:
            b = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))) or b"{}")
            text, src, tgt = str(b.get("text", "")).strip(), b.get("from"), b.get("to")
            if not text or src not in CODES or tgt not in CODES:
                return self._send(400, {"error": "bad request"})
            self._send(200, {"text": text if src == tgt else translate(text, src, tgt)})
        except Exception as e:  # keep the service up; report the error
            self._send(500, {"error": str(e)[:200]})

    def log_message(self, fmt: str, *args) -> None:
        pass


if __name__ == "__main__":
    port = int(os.environ.get("PORT", "8000"))
    print(f"listening on :{port}", flush=True)
    ThreadingHTTPServer(("0.0.0.0", port), Handler).serve_forever()
