"""Read one English abstract from stdin. No network, persistent state or user files."""
import os
import re
import sys
from pathlib import Path

import ctranslate2
import sentencepiece as spm


# Protect domain phrases as a whole before translating surrounding prose.
TERMS = {
    "prewetting of ceramsite": "陶粒预湿", "pre-wetting of ceramsite": "陶粒预湿",
    "pre-wetted ceramsite": "预湿陶粒", "prewetted ceramsite": "预湿陶粒",
    "prewetting degree": "预湿程度", "ceramsite": "陶粒",
    "prewetting": "预湿", "pre-wetting": "预湿", "prewetting treatment": "预湿处理",
    "lightweight aggregate concrete": "轻骨料混凝土", "lightweight aggregates": "轻骨料",
    "lightweight aggregate": "轻骨料", "expanded clay aggregate": "膨胀黏土骨料",
    "early age autogeneous shrinkage": "早龄期自收缩", "autogeneous shrinkage": "自收缩",
    "early age shrinkage": "早龄期收缩", "prewetting degree of ceramsite": "陶粒预湿程度",
    "ordinary partland cement": "普通硅酸盐水泥", "water absorption": "吸水",
    "pore size distribution": "孔径分布", "splitting tensile strength": "劈裂抗拉强度",
    "elastic modulus": "弹性模量", "modulus of elasticity": "弹性模量",
    "early age autogenous shrinkage": "早龄期自收缩", "early-age autogenous shrinkage": "早龄期自收缩",
    "alkali-activated slag": "碱激发矿渣", "ordinary portland cement": "普通硅酸盐水泥",
    "water absorption and desorption": "吸水与释水", "internal relative humidity": "内部相对湿度",
    "content of prewetted ceramsite": "预湿陶粒掺量", "prewetted ceramsite content": "预湿陶粒掺量",
    "pore volume": "孔体积", "pore size": "孔径", "pore structure": "孔隙结构", "pores": "孔隙",
    "autogenous shrinkage": "自收缩", "drying shrinkage": "干燥收缩", "internal curing": "内养护",
    "compressive strength": "抗压强度", "flexural strength": "抗折强度", "tensile strength": "抗拉强度",
    "ultra-high-performance concrete": "超高性能混凝土", "high-performance concrete": "高性能混凝土",
    "alkali-activated slag concrete": "碱激发矿渣混凝土", "water-to-binder ratio": "水胶比",
    "working memory": "工作记忆", "cognitive load": "认知负荷", "selective attention": "选择性注意",
    "machine learning": "机器学习", "deep learning": "深度学习", "neural networks": "神经网络",
}
PATTERN = re.compile(r"\b(?:"+"|".join(map(re.escape, sorted(TERMS, key=len, reverse=True)))+r")\b", re.I)


def protect(sentence):
    mapping = {}
    if re.search(r"\bT\d+\b", sentence):
        return sentence, mapping

    def replace(m):
        key = "T%02d" % (len(mapping)+1)
        mapping[key] = TERMS[m[0].lower()]
        return key
    return PATTERN.sub(replace, sentence), mapping


def translate(text, root):
    # Native Windows libraries may interpret absolute paths using a legacy codepage.
    os.chdir(root)
    tokenizer = spm.SentencePieceProcessor(model_file="sentencepiece.model")
    model = ctranslate2.Translator("model", device="cpu",
                                   compute_type="int8", intra_threads=3, inter_threads=1)
    batches, inputs = [], []
    # Bound the number of tokens without silently truncating long sentences.
    for sentence in re.split(r"(?<=[.!?])\s+(?=[A-Z0-9([])|\n+", text):
        sentence = sentence.strip()
        if not sentence:
            continue
        masked, mapping = protect(sentence)
        tokens = tokenizer.encode(masked, out_type=str)
        start = len(batches)
        while tokens:
            end = min(len(tokens), 180)
            if len(tokens)>end:
                end = next((n for n in range(end, 90, -1) if tokens[n-1] in {",",";",":"}), end)
            batches.append(tokens[:end])
            tokens = tokens[end:]
        inputs.append((start, len(batches), sentence, mapping))
    results = model.translate_batch(batches, beam_size=3, max_batch_size=8,
                                    max_decoding_length=300, no_repeat_ngram_size=4, repetition_penalty=1.1)
    output = []
    for start, end, sentence, mapping in inputs:
        value = "".join(tokenizer.decode(r.hypotheses[0]) for r in results[start:end])
        # If a placeholder is lost or repeated, retry that sentence without placeholders.
        if mapping:
            value = re.sub(r"T\s+(\d{2})", r"T\1", value)
        if mapping and sorted(re.findall(r"T\d+", value)) != sorted(mapping):
            raw = tokenizer.encode(sentence, out_type=str)
            retry = model.translate_batch([raw[i:i+180] for i in range(0, len(raw), 180)], beam_size=3, no_repeat_ngram_size=4, repetition_penalty=1.1)
            value = "".join(tokenizer.decode(r.hypotheses[0]) for r in retry)
        elif mapping:
            value = re.sub(r"T\d+", lambda m: mapping[m[0]], value)
        value = value.replace("▁", " ").strip()
        # Ambiguous source wording is safer to show verbatim than to guess at the comparison.
        if (re.match(r"in contract to\s", sentence, re.I)
                or not value or re.search(r"(.{1,12})\1{5,}", value)
                or len(value) > max(90, len(sentence)*2)
                or (mapping and re.search(r"T\d{2}", value))):
            value = "【此句译文不可靠，保留原文】" + sentence
        output.append(value.replace(",", "，") if not re.search(r"\d,\d", value) and not value.startswith("【") else value)
    return "\n".join(output)


if __name__ == "__main__":
    source = sys.stdin.buffer.read(16384).decode("utf-8")
    result = translate(source, Path(sys.argv[1]))
    sys.stdout.buffer.write(result.encode("utf-8"))
