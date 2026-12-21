import io, re, threading, zipfile
from xml.etree import ElementTree as ET

import httpx, pymupdf
from fastapi import HTTPException

LIMIT = 32 * 1024 * 1024
pdf_lock = threading.Lock()


def download(link):
    match = re.fullmatch(r"https?://(?:www\.)?arxiv\.org/(?:abs|pdf)/((?:\d{4}\.\d{4,5}|[a-zA-Z.-]+/\d{7})(?:v\d+)?)(?:\.pdf)?/?(?:[?#].*)?", link.strip())
    if not match:
        raise HTTPException(400, "请粘贴 arxiv.org 的摘要页或 PDF 链接")
    paper_id = match[1]
    data = bytearray()
    try:
        with httpx.stream("GET", "https://arxiv.org/pdf/"+paper_id, timeout=30, follow_redirects=False) as r:
            r.raise_for_status()
            for chunk in r.iter_bytes(65536):
                data.extend(chunk)
                if len(data) > LIMIT:
                    raise HTTPException(413, "论文超过 32 MB")
    except httpx.HTTPError:
        raise HTTPException(502, "未能从 arXiv 下载，请检查链接和网络，或上传本地 PDF")
    return paper_id, bytes(data)


def extract(raw, kind):
    try:
        if kind == "DOCX":
            with zipfile.ZipFile(io.BytesIO(raw)) as z:
                if z.getinfo("word/document.xml").file_size > LIMIT:
                    raise HTTPException(413, "Word 正文过大")
                xml = z.read("word/document.xml")
                if b"<!DOCTYPE" in xml:
                    raise ValueError
                doc = ET.fromstring(xml)
            rows = ["".join(t.text or "" for t in p.findall(".//{*}t")).strip()
                    for p in doc.findall(".//{*}p")]
            sections = ["\n".join(filter(None, rows))]
            title = next((t for t in rows if t), "")
        else:
            if not raw.startswith(b"%PDF-"):
                raise ValueError
            with pdf_lock, pymupdf.open(stream=raw, filetype="pdf") as doc:
                if doc.needs_pass:
                    raise HTTPException(400, "请上传已解除密码保护的 PDF")
                if not doc.is_pdf or not len(doc):
                    raise ValueError
                sections = [p.get_text().strip() for p in doc]
                title = doc.metadata.get("title") or ""
                if not title:
                    spans = (s for b in doc[0].get_text("dict",flags=0)["blocks"]
                             for line in b.get("lines",[]) for s in line["spans"]
                             if line["dir"][0] > 0.95 and len(s["text"].strip())>=4)
                    title = max(spans,key=lambda s:s["size"],default={"text":""})["text"]
    except HTTPException:
        raise
    except Exception as error:
        raise HTTPException(400, "无法解析，请检查文档格式和文件完整性") from error
    if not any(sections):
        raise HTTPException(400, "未提取到文字。扫描件请先做 OCR，再导入。")
    return title.strip()[:180], sections

