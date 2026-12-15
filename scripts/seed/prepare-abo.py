"""Prepare the reviewed The Drop style from the CC BY 4.0 ABO listings archive."""

import argparse
import gzip
import hashlib
import json
from pathlib import Path
import tarfile

ARCHIVE_SHA256 = "b7f7ceacb328fa5ab6e143b88e1f948443a877cfc95b67ff09c8ebabd50644e3"
ITEM = "B07RHCD19X"


def english(row, field):
    return [x["value"] for x in row.get(field, []) if x.get("language_tag") == "en_GB"]


def prepare(path):
    with path.open("rb") as stream:
        if hashlib.file_digest(stream, "sha256").hexdigest() != ARCHIVE_SHA256:
            raise ValueError("Review publisher archive checksum before proceeding.")
    matches = []
    total_listings = 0
    leotards = 0
    with tarfile.open(path) as archive:
        licence = archive.extractfile("LICENSE-CC-BY-4.0.txt").read().decode("utf-8")
        if "Creative Commons Attribution 4.0" not in licence:
            raise ValueError("Expected data license missing from archive.")
        for member in archive:
            if not member.name.startswith("listings/metadata/") or not member.name.endswith(".json.gz"):
                continue
            with gzip.GzipFile(fileobj=archive.extractfile(member)) as stream:
                for line in stream:
                    row = json.loads(line)
                    total_listings += 1
                    if any(entry["value"] == "LEOTARD" for entry in row.get("product_type", [])):
                        leotards += 1
                    if row["item_id"] == ITEM and row.get("country") == "GB":
                        matches.append(row)
    if len(matches) != 1:
        raise ValueError("The reviewed retailer listing is missing or ambiguous.")
    row = matches[0]
    if (english(row, "brand"), row.get("model_number"), english(row, "fabric_type"), row.get("domain_name")) != (
        ["The Drop"], [{"value": "023"}], ["95% Modal, 5% Elastane"], "amazon.co.uk"
    ) or "LEOTARD" not in {item["value"] for item in row["product_type"]}:
        raise ValueError("The reviewed style identity or whole-garment composition changed.")
    return {"source": "Amazon Berkeley Objects", "version": "ABO-listings-2022", "market": "GB",
            "collectedAt": "2026-12-09T12:20:28.923Z", "records": [{
                "brand": "The Drop", "externalId": ITEM, "canonicalId": "023", "catalogKind": "fashion",
                "name": english(row, "model_name")[0], "category": "bodysuit",
                "url": "https://www.amazon.co.uk/dp/" + ITEM,
                "identityEvidence": "ABO GB LEOTARD listing B07RHCD19X, The Drop manufacturer model 023",
                "shellVerified": True,
                "shellEvidence": "ABO GB listing B07RHCD19X has one whole-garment fabric type: 95% Modal, 5% Elastane",
                "garmentParts": [{"part": "shell", "composition": [
                    {"fiberId": "modal", "pct": 95}, {"fiberId": "elastane", "pct": 5},
                ]}],
            }]}, {"sourceListings": total_listings, "leotardObservations": leotards, "reviewedModels": len(matches)}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    payload, evidence = prepare(args.archive)
    encoded = (json.dumps(payload, ensure_ascii=False, separators=(",", ":")) + "\n").encode("utf-8")
    with args.output.open("xb") as stream:
        stream.write(encoded)
    print(json.dumps({**evidence, "preparedSha256": hashlib.sha256(encoded).hexdigest()}))
