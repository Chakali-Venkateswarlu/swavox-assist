# Optional local translator (no API key). Started only with: docker compose --profile ai up
FROM python:3.12-slim
WORKDIR /app
# CPU-only PyTorch keeps the image much smaller than the CUDA build.
RUN pip install --no-cache-dir torch --index-url https://download.pytorch.org/whl/cpu
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
# 1.3B is clearly better for Telugu -> English; use facebook/nllb-200-distilled-600M on slow laptops.
ARG TRANSLATOR_MODEL=facebook/nllb-200-distilled-1.3B
ENV HF_HOME=/models TRANSLATOR_MODEL=${TRANSLATOR_MODEL}
# Download the model at build time so the service starts offline and fast.
RUN python -c "from transformers import AutoModelForSeq2SeqLM, AutoTokenizer as T; import os; m=os.environ['TRANSLATOR_MODEL']; T.from_pretrained(m); AutoModelForSeq2SeqLM.from_pretrained(m)"
COPY adapter/ ./adapter/
COPY app.py .
EXPOSE 8000
CMD ["python", "app.py"]
