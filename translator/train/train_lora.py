"""LoRA domain adaptation of NLLB-200 on the SwaVox medical corpus (data/train.jsonl).
Only small adapter matrices are trained (~1% of weights), which limits forgetting of
general translation; evaluate.py checks that on held-out everyday sentences.
Run: python translator/train/train_lora.py --out translator/adapter
"""
import argparse
import json
import math
import random
from pathlib import Path

import torch
from peft import LoraConfig, get_peft_model
from transformers import AutoModelForSeq2SeqLM, AutoTokenizer, get_linear_schedule_with_warmup

CODES = {"en": "eng_Latn", "te": "tel_Telu", "hi": "hin_Deva"}
ap = argparse.ArgumentParser()
ap.add_argument("--model", default="facebook/nllb-200-distilled-1.3B")
ap.add_argument("--data", default=str(Path(__file__).parent / "data/train.jsonl"))
ap.add_argument("--out", required=True)
ap.add_argument("--epochs", type=int, default=3)
ap.add_argument("--lr", type=float, default=2e-4)
ap.add_argument("--rank", type=int, default=16)
ap.add_argument("--bs", type=int, default=16)
args = ap.parse_args()
torch.manual_seed(0)
random.seed(0)

tok = AutoTokenizer.from_pretrained(args.model)
model = AutoModelForSeq2SeqLM.from_pretrained(args.model, dtype=torch.bfloat16).cuda()
model = get_peft_model(model, LoraConfig(
    r=args.rank, lora_alpha=2 * args.rank, lora_dropout=0.05, task_type="SEQ_2_SEQ_LM",
    target_modules=["q_proj", "k_proj", "v_proj", "out_proj", "fc1", "fc2"],
))
for p in model.parameters():
    if p.requires_grad:
        p.data = p.data.float()  # adapters train in fp32 for stability
model.print_trainable_parameters()

rows = [json.loads(l) for l in open(args.data)]
examples = []
for r in rows:
    tok.src_lang, tok.tgt_lang = CODES[r["src_lang"]], CODES[r["tgt_lang"]]
    e = tok(r["src"], text_target=r["tgt"], truncation=True, max_length=128)
    examples.append((e["input_ids"], e["labels"]))

def batches():
    order = list(range(len(examples)))
    random.shuffle(order)
    for i in range(0, len(order), args.bs):
        chunk = [examples[j] for j in order[i : i + args.bs]]
        L = max(len(x) for x, _ in chunk)
        T = max(len(y) for _, y in chunk)
        ids = torch.tensor([x + [tok.pad_token_id] * (L - len(x)) for x, _ in chunk])
        att = (ids != tok.pad_token_id).long()
        lab = torch.tensor([y + [-100] * (T - len(y)) for _, y in chunk])
        yield ids.cuda(), att.cuda(), lab.cuda()

steps = args.epochs * math.ceil(len(examples) / args.bs)
opt = torch.optim.AdamW([p for p in model.parameters() if p.requires_grad], lr=args.lr, weight_decay=0.01)
sched = get_linear_schedule_with_warmup(opt, int(0.06 * steps), steps)
model.train()
step = 0
for epoch in range(args.epochs):
    total = n = 0
    for ids, att, lab in batches():
        with torch.autocast("cuda", dtype=torch.bfloat16):
            loss = model(input_ids=ids, attention_mask=att, labels=lab).loss
        loss.backward()
        torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
        opt.step(); sched.step(); opt.zero_grad()
        total += loss.item(); n += 1; step += 1
    print(f"epoch {epoch + 1}/{args.epochs}  loss {total / n:.3f}", flush=True)

model.save_pretrained(args.out)
(Path(args.out) / "TRAINING.json").write_text(json.dumps({
    "base_model": args.model, "pairs": len(examples), "epochs": args.epochs, "lr": args.lr, "rank": args.rank,
    "data": "translator/train/data/train.jsonl (built by build_corpus.py)",
}, indent=1))
print("saved adapter to", args.out)
