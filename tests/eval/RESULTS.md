# Intake accuracy

Test set: `tests/eval/intake-set.json` (177 patient answers in Telugu, Hindi and English, hand-written: clean spelling, speech-recognition style spelling errors, real transcripts of our recordings, and no-symptom sentences that look like symptoms). Regenerate with `npm run eval`.

Exact word-list matching → with fuzzy matching:

| Set | Symptoms found (recall) | Correct when found (precision) | False alarms on no-symptom sentences | Duration correct |
|---|---|---|---|---|
| All (177) | 39% → **97%** | 100% → **100%** | 0% → **0%** | 99% → **99%** |
| Telugu | 37% → **96%** | 100% → **100%** | 0% → **0%** | 100% → **100%** |
| Hindi | 43% → **100%** | 100% → **100%** | 0% → **0%** | 100% → **100%** |
| English | 39% → **95%** | 100% → **100%** | 0% → **0%** | 98% → **98%** |
| Clean spelling | 100% → **100%** | 100% → **100%** | – | 100% → **100%** |
| Speech-recognition style errors | 5% → **95%** | 100% → **100%** | – | 99% → **99%** |
| Real transcripts | 33% → **100%** | 100% → **100%** | – | 100% → **100%** |

Still wrong with fuzzy matching:

- te noisy: "నాకు జొరమ్, రెండు రోజుల నుండి" missed fever
- te noisy: "వామ్తులు వస్తోంది నాలుగు రోజిల నుండి" missed vomiting
- te noisy: "నాకు నడుం నొప్పి, మూడు రోజుల నుండి" missed back pain
- en noisy: "chest pane for a week" missed chest pain
- en noisy: "I am having chest paain for 4 days now" missed chest pain
