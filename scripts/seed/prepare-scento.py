"""Prepare the Scento release files for the shared MongoDB import CLI."""

import argparse
import collections
import csv
import hashlib
import io
import json
import pathlib
import re
import unicodedata
from datetime import date


def verified_bytes(folder, manifest, name):
    content = (folder / name).read_bytes()
    if hashlib.sha256(content).hexdigest() != manifest["files"][name]["sha256"]:
        raise ValueError(f"The reviewed SHA-256 does not match {name}")
    return content


def name_key(name):
    return unicodedata.normalize("NFKC", name).strip().casefold()


def prepare(folder, manifest, collection_date):
    license_text = verified_bytes(folder, manifest, "LICENSE").decode("utf-8-sig")
    if "creativecommons.org/licenses/by/4.0/" not in license_text:
        raise ValueError("The reviewed CC BY 4.0 license text is missing")
    material_bytes = verified_bytes(folder, manifest, "materials.csv")
    perfume_bytes = verified_bytes(folder, manifest, "perfumes.jsonl")
    materials = list(csv.DictReader(io.StringIO(material_bytes.decode("utf-8-sig"))))
    raw = perfume_bytes.decode("utf-8-sig").splitlines()

    notes = []
    ids = set()
    names = {}
    for row in materials:
        slug = row["id"].strip()
        name = row["name"].strip()
        if not re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", slug) or slug in ids or name_key(name) in names:
            raise ValueError("A material identity is invalid or ambiguous")
        ids.add(slug)
        names[name_key(name)] = slug
        notes.append({"id": slug, "name": name, "family": row["material_family"].strip() or None, "url": row["url"]})

    perfumes = []
    rejected = collections.Counter()
    seen = set()
    unmapped_notes = set()
    missing_pyramid = 0
    for line in raw:
        item = json.loads(line)
        key = item["id"].strip()
        if key in seen:
            rejected["duplicateId"] += 1
            continue
        if not all(isinstance(item[field], str) and item[field].strip() for field in ("id", "house", "name", "url")):
            rejected["missingIdentityOrSource"] += 1
            continue
        layers = {layer: item[f"{layer}_notes"] for layer in ("top", "heart", "base")}
        unknown = {name for values in layers.values() for name in values if name_key(name) not in names}
        if unknown:
            unmapped_notes.update(unknown)
            rejected["unmappedNote"] += 1
            continue
        seen.add(key)
        if not any(layers.values()):
            missing_pyramid += 1
        # The publisher defines empty source layers as unrecorded.
        normalized = {layer: list(dict.fromkeys(names[name_key(name)] for name in values)) or None
                      for layer, values in layers.items()}
        perfumes.append({"id": key, "externalId": key, "name": item["name"], "house": item["house"],
                         "url": item["url"], **normalized})

    dataset = {"version": manifest["revision"], "datasetSha256": hashlib.sha256(perfume_bytes).hexdigest(),
               "license": "CC BY 4.0", "collectedAt": f"{date.fromisoformat(collection_date)}T00:00:00.000Z",
               "perfumes": perfumes, "notes": notes}
    summary = {"version": dataset["version"], "datasetSha256": dataset["datasetSha256"],
               "license": dataset["license"], "rawPerfumes": len(raw), "rawMaterials": len(materials),
               "eligiblePerfumes": len(perfumes), "eligibleNotes": len(notes), "missingPyramid": missing_pyramid,
               "rejected": dict(rejected), "unmappedNotes": sorted(unmapped_notes)}
    dataset["reconciliation"] = {key: summary[key] for key in ("rawPerfumes", "rawMaterials", "eligiblePerfumes",
                                                              "eligibleNotes", "missingPyramid", "rejected")}
    return dataset, summary


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--source-dir", required=True, type=pathlib.Path)
    parser.add_argument("--manifest", required=True, type=pathlib.Path)
    parser.add_argument("--date", required=True, help="Snapshot date from the dataset publisher")
    parser.add_argument("--output", required=True, type=pathlib.Path)
    parser.add_argument("--reference-output", type=pathlib.Path)
    args = parser.parse_args()
    manifest = json.loads(args.manifest.read_text(encoding="utf-8"))
    dataset, summary = prepare(args.source_dir, manifest, args.date)
    encoded = (json.dumps(dataset, ensure_ascii=False, separators=(",", ":")) + "\n").encode("utf-8")
    with args.output.open("xb") as stream:
        stream.write(encoded)
    if args.reference_output:
        houses = verified_bytes(args.source_dir, manifest, "houses.csv")
        materials = verified_bytes(args.source_dir, manifest, "materials.csv")
        perfumes = verified_bytes(args.source_dir, manifest, "perfumes.jsonl")
        reference = {
            "version": manifest["revision"],
            "datasetSha256": dataset["datasetSha256"],
            "houses": list(csv.DictReader(io.StringIO(houses.decode("utf-8-sig")))),
            "aliases": [{"id": row["id"], "aliases": [value.strip() for value in row["aliases"].split(";") if value.strip()]}
                        for row in csv.DictReader(io.StringIO(materials.decode("utf-8-sig")))],
            "profiles": [{key: row[key] for key in ("id", "house_id", "year", "family", "secondary_family")}
                         for row in (json.loads(line) for line in perfumes.decode("utf-8-sig").splitlines())],
        }
        reference_json = json.dumps(reference, ensure_ascii=False, separators=(",", ":")) + "\n"
        with args.reference_output.open("xb") as stream:
            stream.write(reference_json.encode("utf-8"))
    print(json.dumps({**summary, "fileHash": hashlib.sha256(encoded).hexdigest()}, indent=2))


if __name__ == "__main__":
    main()
