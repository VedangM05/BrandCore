# AWS Lambda (arm64) image for app.py. Run get_model.sh first, then:
#   docker build --provenance=false -t brandcore-vectorizer vectorizer
# (Lambda rejects the multi-part image format that provenance adds)
FROM public.ecr.aws/lambda/python:3.13

# First, so code and dependency changes do not re-upload the model.
COPY model/ model/
COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY app.py ./
CMD ["app.handler"]
