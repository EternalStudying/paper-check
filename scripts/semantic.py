"""CPU-only E5 retrieval. Input and output are JSON on pipes, no text is stored."""
import json
import os
import re
import sys

import numpy as np
import onnxruntime as ort
from tokenizers import Tokenizer


def main(folder):
    os.chdir(folder)
    data = json.load(sys.stdin.buffer)
    tokenizer = Tokenizer.from_file("tokenizer.json")
    tokenizer.enable_truncation(max_length=160)
    tokenizer.enable_padding(pad_id=tokenizer.token_to_id("<pad>"), pad_token="<pad>")
    options = ort.SessionOptions()
    options.intra_op_num_threads = 4
    options.inter_op_num_threads = 1
    session = ort.InferenceSession("model_quantized.onnx", options, providers=["CPUExecutionProvider"])
    names = {item.name for item in session.get_inputs()}

    def encode(texts):
        out = []
        for i in range(0, len(texts), 8):
            tokens = tokenizer.encode_batch(texts[i:i+8])
            ids = np.array([row.ids for row in tokens], dtype=np.int64)
            mask = np.array([row.attention_mask for row in tokens], dtype=np.int64)
            feeds = {"input_ids": ids, "attention_mask": mask}
            if "token_type_ids" in names:
                feeds["token_type_ids"] = np.zeros_like(ids)
            hidden = session.run(None, feeds)[0]
            avg = (hidden * mask[:, :, None]).sum(1) / mask.sum(1, keepdims=True)
            out.append(avg / np.maximum(np.linalg.norm(avg, axis=1, keepdims=True), 1e-9))
        return np.vstack(out)

    topic, claim, bridge = encode(["query: " + data["topic"], "query: " + data["claim"],
                                   "query: " + (data.get("bridge") or data["claim"])])
    def similarity(vectors, texts):
        # Keep the original claim for every candidate; its English terms help cross-language retrieval.
        use_bridge = np.array([bool(data.get("bridge")) and not re.search(r"[一-鿿]", text[:80]) for text in texts])
        return np.where(use_bridge, vectors @ (.75 * bridge + .25 * claim), vectors @ claim)
    papers = data["papers"]
    vectors = encode(["passage: " + p["text"] for p in papers])
    by_topic, by_claim = vectors @ topic, similarity(vectors, [p["text"] for p in papers])
    combined = .45 * by_topic + .55 * by_claim
    # Locate passages only in the leading candidates. Send back indices, never generated quotes.
    leading = [i for i in np.argsort(-combined) if papers[i]["sentences"]][:10]
    picks = [(int(i), j, sentence) for i in leading
             for j, sentence in enumerate(papers[i]["sentences"])]
    rows = [{"topic": float(t), "claim": float(c), "sentence": -1} for t, c in zip(by_topic, by_claim)]
    if picks:
        lines = [s for _, _, s in picks]
        scores = similarity(encode(["passage: " + s for s in lines]), lines)
        for idx in np.argsort(-scores):
            i, j, _ = picks[idx]
            if rows[i]["sentence"] == -1:
                rows[i]["sentence"] = j
    json.dump(rows, sys.stdout, allow_nan=False)


if __name__ == "__main__":
    main(sys.argv[1])
