# SwaVox medical adapter for NLLB-200: results

**What:** a LoRA adapter (1.7% of weights, rank 16, 3 epochs, about 25 s on one GPU) that adapts Meta's open NLLB-200 (distilled 1.3B) to doctor–patient language in Telugu and Hindi. The optional local translator (`docker compose --profile ai up`) uses it.

**Training data** (`data/train.jsonl`, 1561 pairs, built by `build_corpus.py`):
- medical sentence patterns built from SwaVox's Telugu/Hindi symptom word lists, with code-generated speech-recognition misspellings;
- **back-translation** (`backtranslate.py`): 105 varied English patient sentences, many with *no* symptom (injuries, follow-up instructions, a full stomach), translated to Telugu/Hindi by the base model and used in reverse. Without them, the first adapter learned to force sentences into symptoms ("BP tablets" became "breathlessness pills", and false alarms rose from 8% to 17–25%), so that version was rejected;
- the app's own English questions with their Telugu/Hindi versions.

**Held out, never trained on:** the 127 Telugu/Hindi answers in `tests/eval/intake-set.json` (different sentence patterns; its hand-written misspellings are removed from training word by word) and `heldout.json` (medical and everyday sentences with reference translations; checked for near-duplicates in training). Three training settings were compared on these sets, and the best one that passed every gate was kept, so treat the numbers as a development benchmark, not a clinical validation. The everyday sets are small (4–8 sentences each).

| Metric | Base NLLB-200 1.3B | + SwaVox medical adapter |
|---|---|---|
| Telugu answers: English names the right symptom | 64% | **90%** |
| Hindi answers: English names the right symptom | 73% | **98%** |
| False alarms on no-symptom sentences (te / hi) | 0% / 0% | **0% / 0%** |
| Symptoms invented on held-out medical sentences | 2 | **1** |
| chrF, medical Telugu → English | 35.5 | **61.3** |
| chrF, medical Hindi → English | 56.9 | **83.9** |
| chrF, everyday Telugu → English | 63.3 | **77.3** |
| chrF, everyday English → Telugu | 61.4 | **72.9** |
| chrF, everyday Hindi → English (4 short sentences) | 69.0 | **100.0** |
| chrF, everyday English → Hindi | 68.3 | 66.1 |

Gates for shipping: no more false alarms and no more invented symptoms than the base model, and everyday translation not clearly worse.

## Held-out medical sentences

| Patient said | Base model | With adapter | Reference |
|---|---|---|---|
| सीढ़ियाँ चढ़ते समय साँस फूलती है | Breathing heavily when climbing stairs | I have breathlessness when I climb stairs. | I get breathless when climbing stairs. |
| तीन दिन से बुखार और सिर दर्द है | Fever and headache for three days | I have had fever and headache for three days. | I have had fever and headache for three days. |
| पेट में दर्द और दस्त हो रहे हैं | abdominal pain and diarrhea | I have stomach pain and loose motions. | I have stomach pain and loose motions. |
| मुझे शुगर है और बीपी की दवा लेता हूँ | I have diabetes and I take blood pressure medication. | I have diabetes and am taking BP medicine. | I have diabetes and I take BP medicine. |
| మెట్లు ఎక్కినప్పుడు ఆయాసం వస్తోంది | When you climb stairs, you feel tired. | I feel breathless when I climb stairs. | I get breathless when I climb stairs. |
| రెండు రోజుల నుండి ఛాతీ లో నొప్పి, ఎడమ చేతికి పాకుతోంది | Pain in the chest and left arm for two days | I have had chest pain and tingling in my left arm for two days. | I have had chest pain for two days, and it spreads to my left arm. |
| జువరమ్ తో పాటు చలి వస్తోంది | It's cold with a fever. | I have a cold along with fever. | I have fever with chills. |
| కడుపులో నొప్పి, వాంతులు అవుతున్నాయి | I have stomach pains and vomiting | I have stomach pain and vomiting. | I have stomach pain and vomiting. |
| నాకు షుగర్ ఉంది, బీపీ మాత్రలు వాడుతున్నాను | I have diabetes, and I take blood pressure pills. | I have diabetes and am taking BP tablets. | I have diabetes and I take BP tablets. |
| రాత్రి పూట ఆయాసం ఎక్కువ అవుతోంది | In the evening, sleepiness increases. | The breathlessness is worse at night. | The breathlessness gets worse at night. |
| వారం రోజుల నుండి నీరసంగా ఉంది | It's been dull for weeks. | I have had weakness for a week. | I have been feeling weak for a week. |
| తల తిరుగుతోంది, కళ్ళు మసకబారుతున్నాయి | My head is spinning and my eyes are blurry. | I have dizziness and watering. | I feel dizzy and my vision is blurred. |
| మూత్రంలో మంటగా ఉంది, జ్వరం కూడా ఉంది | There is inflammation in the urine, there is also a fever | I have burning while passing urine and also fever. | There is burning while passing urine, and I also have fever. |
| దగ్గుతో పాటు కఫం పడుతోంది | Coughing and sneezing | I have cough and shivering. | I have a cough with phlegm. |

## Known limits

Still wrong with the adapter: "spreads to my left arm" became "tingling in my left arm", blurred vision became "watering", and phlegm became "shivering". That is why the doctor's screen always shows the patient's own words, the AI translation and SwaVox's rule-based reading side by side, and labels AI translation as possibly wrong. NLLB-200 is licensed CC-BY-NC-4.0 (non-commercial), and the adapter inherits that.

## Reproduce

Needs a GPU and `torch transformers peft sacrebleu`. Run from the repo root:

```bash
python translator/train/build_corpus.py
python translator/train/backtranslate.py
python translator/train/build_corpus.py      # again, to merge the back-translated pairs
python translator/train/train_lora.py --out translator/adapter
python translator/train/evaluate.py --adapter translator/adapter
```
