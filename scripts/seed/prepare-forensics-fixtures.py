"""Extract a small labelled test subset from the publisher's FabricSpotDefect ZIP."""

import argparse
import hashlib
import io
import json
from pathlib import Path, PurePosixPath
import re
import subprocess
from zipfile import ZipFile

URL = "https://data.mendeley.com/public-api/zip/6574nhzm8x/download/1?view=master"


class RemoteZip(io.RawIOBase):
    def __init__(self):
        self.position = 0
        self.downloaded = 0
        _, self.length = self.fetch(0, 0)

    def fetch(self, first, last):
        length = last - first + 1
        self.downloaded += length
        if self.downloaded > 12_000_000:
            raise ValueError("Test subset download budget exceeded.")
        result = subprocess.run(
            ["curl.exe", "-fsSL", "--range", f"{first}-{last}", "--max-time", "30",
             "--max-filesize", str(length), "--include", URL], capture_output=True, check=True,
        ).stdout
        header = re.search(rb"(?im)^content-range: bytes (\d+)-(\d+)/(\d+)\r?$", result)
        if not header or (int(header[1]), int(header[2])) != (first, last):
            raise ValueError("Publisher did not return the requested ZIP range.")
        return result[-length:], int(header[3])

    def tell(self):
        return self.position

    def seekable(self):
        return True

    def seek(self, offset, whence=0):
        self.position = (0, self.position, self.length)[whence] + offset
        return self.position

    def read(self, size=-1):
        remaining = self.length - self.position
        remaining = min(remaining, size) if size >= 0 else remaining
        data = bytearray()
        while remaining > 0:
            size = min(remaining, 1_048_576)
            result, _ = self.fetch(self.position, self.position + size - 1)
            data.extend(result)
            remaining -= size
            self.position += size
        return bytes(data)


def extract_subset(folder):
    with ZipFile(RemoteZip()) as archive:
        annotation_file, = [info for info in archive.infolist()
                            if info.filename.endswith("/Orginal/test/_annotations.coco.json")]
        annotation_bytes = archive.read(annotation_file)
        coco = json.loads(annotation_bytes)
        by_image = {}
        for item in coco["annotations"]:
            by_image.setdefault(item["image_id"], []).append(item)
        parent = PurePosixPath(annotation_file.filename).parent
        available = []
        for item in coco["images"]:
            if item["id"] in by_image and PurePosixPath(item["file_name"]).name == item["file_name"]:
                entry = archive.getinfo(str(parent / item["file_name"]))
                available.append((entry.file_size, entry.filename, item))
        selected = []
        for _, filename, item in sorted(available)[:3]:
            content = archive.read(filename)
            annotations = by_image[item["id"]]
            for annotation in annotations:
                x, y, width, height = annotation["bbox"]
                if not (x >= 0 and y >= 0 and width > 0 and height > 0 and
                        x + width <= item["width"] + 1 and y + height <= item["height"] + 1):
                    raise ValueError("Original test image contains an out-of-bounds annotation.")
            (folder / item["file_name"]).write_bytes(content)
            selected.append({"archiveMember": filename, "image": item, "sha256": hashlib.sha256(content).hexdigest(),
                             "annotations": annotations})
    return {
        "doi": "10.17632/6574nhzm8x.1", "licence": "CC BY 4.0", "attribution": "Sumaya et al. (2024)",
        "publisher": "https://data.mendeley.com/datasets/6574nhzm8x/1",
        "scope": "Original (publisher path Orginal) test split, three smallest annotated photographs",
        "annotationMember": annotation_file.filename, "originalSplitImageCount": len(coco["images"]),
        "annotationSha256": hashlib.sha256(annotation_bytes).hexdigest(),
        "categories": coco["categories"], "samples": selected,
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    parser.add_argument("manifest", type=Path)
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    result = extract_subset(args.output)
    args.manifest.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"{len(result['samples'])} original annotated images verified by publisher ZIP member CRC and SHA-256.")
