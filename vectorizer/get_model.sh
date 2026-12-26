#!/bin/bash
# Creates vectorizer/model/ (needed by app.py and the Dockerfile): downloads the
# pinned bge-m3 (MIT, 2.3 GB) and converts it to 8-bit, which is ~9x faster on
# 2 cores and a quarter of the size, with near-identical search results.
# Not a Docker build step because the conversion needs over 8 GB of memory.
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p model model-src
URL=https://huggingface.co/BAAI/bge-m3/resolve/5617a9f61b028005a4858fdac845db406aefb181/onnx
while read -r sha file; do
  echo "$sha  model-src/$file" | shasum -a 256 -c - >/dev/null 2>&1 && continue
  curl -fL --retry 5 "$URL/$file" -o "model-src/$file"
  echo "$sha  model-src/$file" | shasum -a 256 -c -
done <<'EOF'
1eebfb28493f67bba03ce0ef64bfdc7fc5a3bd9d7493f818bb1d78cd798416b4 model.onnx_data
f84251230831afb359ab26d9fd37d5936d4d9bb5d1d5410e66442f630f24435b model.onnx
cdf16f72c5d07b36484056e601ed9687f78477e5d85cee85a34f2406b7fb5906 Constant_7_attr__value
6710678b12670bc442b99edc952c4d996ae309a7020c1fa0096dd245c2faf790 tokenizer.json
EOF
python3 -m venv model-src/venv
model-src/venv/bin/pip install -q --only-binary=:all: onnxruntime==1.23.2 onnx==1.19.1 numpy==2.4.6 sympy
model-src/venv/bin/python - <<'EOF'
from onnxruntime.quantization import QuantType, quantize_dynamic
quantize_dynamic("model-src/model.onnx", "model/model.onnx", weight_type=QuantType.QInt8, per_channel=True,
                 op_types_to_quantize=["MatMul", "Gather"], extra_options={"MatMulConstBOnly": True})
EOF
cp model-src/tokenizer.json model/
echo "Done. model-src/ can be deleted."
