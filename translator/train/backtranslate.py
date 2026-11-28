"""Back-translation: varied English patient sentences (bt_english.txt) -> Telugu/Hindi with the
BASE model, then used as (Telugu/Hindi -> original English) training pairs. This teaches the
adapter real vocabulary beyond the 15 symptoms (phlegm, blurred vision, BP tablets …), so it
does not learn to force every sentence into a symptom.
Run: python translator/train/backtranslate.py   (writes data/bt.jsonl)
"""
import json
from pathlib import Path

import torch
from transformers import AutoModelForSeq2SeqLM, AutoTokenizer

HERE = Path(__file__).parent
MODEL = "facebook/nllb-200-distilled-1.3B"
CODES = {"te": "tel_Telu", "hi": "hin_Deva"}
tok = AutoTokenizer.from_pretrained(MODEL, src_lang="eng_Latn")
model = AutoModelForSeq2SeqLM.from_pretrained(MODEL, dtype=torch.bfloat16).cuda().eval()
english = [l.strip() for l in (HERE / "bt_english.txt").read_text().splitlines() if l.strip()]

rows = []
with torch.inference_mode():
    for lang, code in CODES.items():
        b = tok(english, return_tensors="pt", padding=True).to("cuda")
        bos = tok.convert_tokens_to_ids(code)
        beam = model.generate(**b, forced_bos_token_id=bos, num_beams=4, max_new_tokens=96, max_length=None)
        torch.manual_seed(1)
        sampled = model.generate(**b, forced_bos_token_id=bos, do_sample=True, top_p=0.9, max_new_tokens=96, max_length=None)
        for outs in (beam, sampled):
            for en, src in zip(english, tok.batch_decode(outs, skip_special_tokens=True)):
                rows.append({"src_lang": lang, "src": src.strip(), "tgt_lang": "en", "tgt": en, "origin": "back-translation"})
uniq = {(r["src_lang"], r["src"]): r for r in rows if r["src"]}
(HERE / "data").mkdir(exist_ok=True)
with open(HERE / "data/bt.jsonl", "w") as f:
    for r in uniq.values():
        f.write(json.dumps(r, ensure_ascii=False) + "\n")
print(len(uniq), "back-translated pairs")
