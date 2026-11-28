"""Evaluates NLLB-200 translation for SwaVox, with or without the LoRA adapter.

  A. Medical meaning: each Telugu/Hindi answer in tests/eval/intake-set.json is translated to
     English; correct if the English names the expected symptom(s); a "false alarm" if a
     no-symptom sentence comes back naming a symptom.
  B. Quality on held-out sentences (heldout.json, never trained on): chrF, medical vs general,
     so we can see that adaptation did not damage everyday translation.
Run: python translator/train/evaluate.py [--adapter translator/adapter] [--out results.json]
"""
import argparse
import json
import re
from pathlib import Path

import sacrebleu
import torch
from transformers import AutoModelForSeq2SeqLM, AutoTokenizer

ROOT = Path(__file__).resolve().parents[2]
CODES = {"en": "eng_Latn", "te": "tel_Telu", "hi": "hin_Deva"}
SYMPTOM = {
    "fever": r"fever|temperature",
    "headache": r"head ?ache|head pain|pain in (my|the) head",
    "chest pain": r"chest\W+(\w+\W+){0,2}pain|pain\W+(\w+\W+){0,3}chest",
    "breathlessness": r"breath|breathing",
    "cough": r"\bcough",
    "cold": r"\bcold\b|runny nose",
    "stomach pain": r"(stomach|abdom\w*|belly|tummy)\W+(\w+\W+){0,2}(pain|ache)|(pain|ache)\W+(\w+\W+){0,3}(stomach|abdom|belly|tummy)|stomach ?ache",
    "vomiting": r"vomit|throwing up",
    "loose motions": r"loose (motion|stool)|diarrh",
    "body pains": r"body (pain|ache)",
    "dizziness": r"dizz|giddi|spinning",
    "weakness": r"weak|tired|fatigue",
    "back pain": r"back ?(pain|ache)|lower back|waist",
    "joint pains": r"joint",
    "burning urination": r"burn\w*.{0,30}urin|urin\w*.{0,30}burn",
}


def load(adapter):
    tok = AutoTokenizer.from_pretrained(args.model)
    model = AutoModelForSeq2SeqLM.from_pretrained(args.model, dtype=torch.bfloat16).cuda().eval()
    if adapter:
        from peft import PeftModel
        model = PeftModel.from_pretrained(model, adapter).merge_and_unload().eval()
    return tok, model


@torch.inference_mode()
def translate(tok, model, texts, src, tgt, bs=32):
    out = []
    for i in range(0, len(texts), bs):
        tok.src_lang = CODES[src]
        b = tok(texts[i : i + bs], return_tensors="pt", padding=True, truncation=True, max_length=256).to("cuda")
        g = model.generate(**b, forced_bos_token_id=tok.convert_tokens_to_ids(CODES[tgt]), num_beams=4, max_new_tokens=128, max_length=None)
        out += tok.batch_decode(g, skip_special_tokens=True)
    return out


ap = argparse.ArgumentParser()
ap.add_argument("--model", default="facebook/nllb-200-distilled-1.3B")
ap.add_argument("--adapter")
ap.add_argument("--out")
args = ap.parse_args()
tok, model = load(args.adapter)

# A. medical meaning on the intake test set
cases = [c for c in json.loads((ROOT / "tests/eval/intake-set.json").read_text()) if c["lang"] in ("te", "hi")]
res = {"medical_meaning": {}, "chrf": {}, "examples": []}
for lang in ("te", "hi"):
    sub = [c for c in cases if c["lang"] == lang]
    hyps = translate(tok, model, [c["text"] for c in sub], lang, "en")
    found = want = false_alarm = none_n = 0
    for c, h in zip(sub, hyps):
        named = {k for k, rx in SYMPTOM.items() if re.search(rx, h, re.I)}
        if c["kind"] == "none":
            none_n += 1
            false_alarm += bool(named)
        for s in c["complaints"]:
            want += 1
            found += s in named
        if c["kind"] in ("noisy", "real") and len(res["examples"]) < 40:
            res["examples"].append({"src": c["text"], "en": h, "expected": c["complaints"]})
    res["medical_meaning"][lang] = {"symptom_named": found / want, "false_alarm": false_alarm / none_n, "n": len(sub)}

# B. chrF on held-out sentences
held = json.loads((Path(__file__).parent / "heldout.json").read_text())
groups = {}
for h in held:
    tgt = h.get("tgt_lang", "en")
    groups.setdefault((h["set"], h["src_lang"], tgt), []).append(h)
for (st, src, tgt), items in sorted(groups.items()):
    hyps = translate(tok, model, [i["src"] for i in items], src, tgt)
    res["chrf"][f"{st} {src}->{tgt}"] = round(sacrebleu.corpus_chrf(hyps, [[i["ref"] for i in items]]).score, 1)
    if tgt == "en":  # symptoms in the translation that the reference does not have = invented
        named = lambda t: {k for k, rx in SYMPTOM.items() if re.search(rx, t, re.I)}
        inv = [(i["src"], hy, sorted(named(hy) - named(i["ref"]))) for i, hy in zip(items, hyps) if named(hy) - named(i["ref"])]
        res.setdefault("invented", {})[f"{st} {src}->en"] = len(inv)
        res.setdefault("invented_examples", []).extend(inv)
    if st == "medical":
        res["examples"] += [{"src": i["src"], "en": hy, "ref": i["ref"]} for i, hy in zip(items, hyps)]

print(json.dumps({k: v for k, v in res.items() if k != "examples"}, indent=1))
if args.out:
    Path(args.out).write_text(json.dumps(res, ensure_ascii=False, indent=1))
