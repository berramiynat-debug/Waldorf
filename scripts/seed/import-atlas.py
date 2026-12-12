"""Validate, import and reconcile pinned WALDORF research datasets on Atlas."""

import argparse
from collections import Counter
import csv
from datetime import date, datetime
from decimal import Decimal, InvalidOperation
import hashlib
from io import BytesIO, StringIO
from itertools import islice
import json
import math
import os
from pathlib import Path
import re
import sys
import unicodedata
from urllib.parse import urlsplit
from zipfile import ZipFile

from bson import BSON
from dotenv import dotenv_values
from openpyxl import load_workbook
from pymongo import MongoClient
from pymongo.errors import BulkWriteError, PyMongoError

DB = "waldorf"
ATLAS_HOST = "waldorf-cluster.ipflhif.mongodb.net"
FREE_STORAGE_BYTES = 500_000_000
STORAGE_RESERVE_BYTES = 50_000_000
BATCH_SIZE = 500
LICENSE_URL = "https://creativecommons.org/licenses/by/4.0/"
ZENODO_MD5 = "897e53b6c305065ee1f2ba2e13a2af95"
ZENODO_SHA256 = "099197f5420d1900f967562b7f6f4628ad6bc5cdf5a1dc78c5bc5ea8729d83cb"
KNITTING_FILE = "knitting_dataset.csv"
KNITTING_XLSX = "raw_data_production_reports_20222.xlsx"
KNITTING_HASHES = {
    KNITTING_FILE: "6fdf972d3ee4027502d357fa84a8152a77b7b6f02aa3f37982450e860ec7a999",
    KNITTING_XLSX: "52a886f5eb01d5c114d56dcc54fa0698cfb82a73563536bbff2c93ffed9f2f7f",
}
ZENODO_SOURCE = {
    "doi": "10.5281/zenodo.20006389", "version": "1.0.0",
    "authors": ["Kai Li", "Grit Walther"],
    "title": "A harmonized fast-fashion garment-variant dataset for textile circularity and sustainability assessment",
    "license": "CC BY 4.0", "licenseUrl": LICENSE_URL,
    "recordUrl": "https://zenodo.org/records/20006389",
    "modification": "Original dataset record wrapped with source attribution and deterministic line identifier; no composition values altered.",
}
KNITTING_SOURCE = {
    "doi": "10.17632/vs2vjzkw5h.1", "version": "1", "authors": ["Toufique Ahmed"],
    "title": "knitting-dataset", "license": "CC BY 4.0", "licenseUrl": LICENSE_URL,
    "recordUrl": "https://data.mendeley.com/datasets/vs2vjzkw5h/1",
}
VARIANT_FIELDS = ("brand", "region", "parent_product_id", "variant_colour")
COMPOSITION_LABELS = {
    "Cotton": ["cotton"], "Polyester": ["polyester"],
    "Cotton_Elastan": ["cotton", "elastane"], "Cotton_Polyester": ["cotton", "polyester"],
    "Cotton_Viscose": ["cotton", "viscose"], "other_cotton_blend": ["cotton"],
}
CONSTRUCTIONS = {
    "S/J": "single-jersey", "LS/J": "ls-j", "Rib": "rib", "Fleece_terry": "fleece-terry",
    "Mesh": "mesh", "Pique": "pique", "Interlock": "interlock", "other": "other",
}
ZARA_SOURCE = "https://doi.org/10.5281/zenodo.4261101"
ZARA_FILES = {
    "fastFasionItemsDim.csv": "f684258d2dc30fa6fa8856e94d9c7745",
    "fastFashionCompDim.csv": "ccb23f420fb1f78a39647e669c7b0251",
}
ZARA_FIBERS = {
    "acrilico": "acrylic", "algodon": "cotton", "camello": "camel-hair", "cupro": "cupro",
    "elastano": "elastane", "fibra metalizada": "metallised-fibre", "lana": "wool",
    "lino": "linen", "liocel": "lyocell", "modal": "modal", "nailon": "nylon",
    "poliamida": "nylon", "poliester": "polyester", "viscosa": "viscose",
}
WORKBOOK_ANCHORS = ("Lot", "Color", "M/C Dia & Gauge", "GSM", "SHIFT-A", "SHIFT-B", "SHIFT-C", "Shift Total")
WORKBOOK_FIBERS = {
    "cotton": "cotton", "bci cotton": "cotton", "bci ctn": "cotton", "cmia cotton": "cotton",
    "organic cotton": "cotton", "virgin cotton": "cotton", "recycle cotton": "cotton",
    "recycled cotton": "cotton", "bci cotton combed compact": "cotton",
    "polyester": "polyester", "poly": "polyester", "sd polyester": "polyester", "cd polyester": "polyester",
    "cd polyster": "polyester", "mvs polyester": "polyester", "recycle polyester": "polyester",
    "recycled polyester": "polyester", "sd recycled polyester": "polyester",
    "grs recycled polyester": "polyester", "elastan": "elastane", "elasten": "elastane",
    "elastane": "elastane", "lycra": "elastane", "spandex": "elastane", "viscose": "viscose",
    "nylon": "nylon", "polyamide": "nylon", "modal": "modal", "lyocell": "lyocell",
    "wool": "wool", "linen": "linen", "acrylic": "acrylic",
}
WORKBOOK_FIBER_PATTERN = "|".join(re.escape(label) for label in sorted(WORKBOOK_FIBERS, key=len, reverse=True))
WORKBOOK_PERCENT = r"(\d{1,3}(?:\.\d{1,2})?)\s*%"
WORKBOOK_COMPOSITION_PATTERNS = (
    re.compile(rf"{WORKBOOK_PERCENT}\s*({WORKBOOK_FIBER_PATTERN})"),
    re.compile(rf"({WORKBOOK_FIBER_PATTERN})\s*{WORKBOOK_PERCENT}"),
)
MEASUREMENTS = {
    "gsm": ("GSM", True), "machineGauge": ("m/c_gauge", True),
    "machineDiameterInches": ("m/c_dia", True), "fabricDiameter1Inches": ("fabric_dia_1", False),
    "fabricDiameter2Inches": ("fabric_dia_2", False), "feederCount": ("number_of_feeders", True),
    "stitchLengthMm": ("stitch_1", True), "stitchLength2Mm": ("stitch_2", False),
    "stitchLength3Mm": ("stitch_3", False), "yarnLinearDensityTex": ("yarn_count_tex_1", True),
    "yarnLinearDensity2Tex": ("yarn_count_tex_2", False),
    "yarnLinearDensity3Tex": ("yarn_count_tex_3", False),
    "tightnessFactor": ("tightness_factor", True),
}


def digest(value):
    payload = json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False)
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()


def sha256_file(path):
    with path.open("rb") as handle:
        return hashlib.file_digest(handle, "sha256").hexdigest()


def load_zenodo(path):
    with path.open("rb") as handle:
        md5 = hashlib.file_digest(handle, "md5").hexdigest()
    if md5 != ZENODO_MD5 or sha256_file(path) != ZENODO_SHA256:
        raise ValueError("Zenodo source fingerprint mismatch.")
    with path.open(encoding="utf-8") as handle:
        rows = [(line, json.loads(raw)) for line, raw in enumerate(handle, 1) if raw.strip()]
    if len(rows) != 47522 or any(not isinstance(row, dict) for _, row in rows):
        raise ValueError("Zenodo source row count or shape mismatch.")
    return rows


def variant_key(row):
    return tuple(row[field] for field in VARIANT_FIELDS)


def material_name(label):
    value = unicodedata.normalize("NFKC", label).casefold().strip()
    aliases = {"polyamide": "nylon", "elastan": "elastane", "polyethylene terephthalate": "polyester",
               "australian wool": "wool", "european linen®": "linen", "european linen ®": "linen"}
    return aliases.get(value, value)


def percent(value):
    if value is None:
        return None
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value) or not 0 <= value <= 100:
        raise ValueError("Invalid reported composition percentage.")
    return value


def zenodo_archive(rows):
    for line, row in rows:
        yield {"_id": f"zenodo-20006389-v1:{line}", "source": ZENODO_SOURCE, "sourceLine": line, "raw": row}


def zenodo_variants(groups):
    for key, observations in groups.items():
        brand, region, parent, color = key
        yield {
            "_id": "zenodo-variant-v1:" + digest(key),
            "brand": brand, "market": {"au": "AU", "gb": "GB", "uk": "GB"}[region],
            "parentProductId": parent, "color": color,
            "sourceLineIds": [f"zenodo-20006389-v1:{line}" for line, _ in observations],
            "observations": [{
                "name": row["product_name"], "category": row["detail_category"], "url": row["url"],
                "observedAt": row["scraped_at"], "genderSection": row["gender_section"],
                "components": [{
                    "name": component["component_name_norm"], "class": component["component_class"],
                    "path": component["component_path_raw"],
                    "materials": [{
                        "fiber": material_name(material["material"]), "sourceLabel": material["material"],
                        "percent": percent(material["pct"]), "recycledPercentReported": percent(material["recycled_pct"]),
                    } for material in component["materials"]],
                } for component in row["components_structured"]],
            } for _, row in observations],
            "sourceDoi": ZENODO_SOURCE["doi"], "historical": True,
        }


def load_knitting(path):
    with ZipFile(path) as archive:
        files = {}
        for filename, expected in KNITTING_HASHES.items():
            item = archive.getinfo("knitting-dataset/" + filename)
            if item.file_size > 4_000_000:
                raise ValueError("Unexpected Mendeley file size.")
            content = archive.read(item)
            if hashlib.sha256(content).hexdigest() != expected:
                raise ValueError("Mendeley member fingerprint mismatch.")
            files[filename] = content
    workbook = load_workbook(BytesIO(files[KNITTING_XLSX]), read_only=True, data_only=True)
    try:
        if len(workbook.worksheets) != 1:
            raise ValueError("Unexpected Mendeley workbook layout.")
        sheet = workbook.worksheets[0]
        sheet.reset_dimensions()
        sheet_rows = [(line, row) for line, row in enumerate(sheet.values, 1)
                      if any(cell not in (None, "") for cell in row)]
    finally:
        workbook.close()
    header = sheet_rows[0][1]
    if len(sheet_rows) != 12570 or len(header) != 21 or set(WORKBOOK_ANCHORS) - set(header):
        raise ValueError("Mendeley workbook row count or shape mismatch.")
    reader = csv.DictReader(StringIO(files[KNITTING_FILE].decode("cp1252"), newline=""))
    rows = list(enumerate(reader, 1))
    if len(rows) != 12569 or len(reader.fieldnames) != 38 or any(
        None in row or None in row.values() for _, row in rows
    ):
        raise ValueError("Mendeley source row count or shape mismatch.")
    original = [(line, dict(zip(header, row, strict=True))) for line, row in sheet_rows[1:]]
    return rows, original


def knitting_archive(rows):
    for line, row in rows:
        yield {"_id": f"mendeley-knitting-v1:{line}", "sourceRow": line,
               "source": KNITTING_SOURCE, "sourceFile": KNITTING_FILE, "raw": row}


def measured_number(text, required):
    cleaned = text.strip()
    if not cleaned or not re.fullmatch(r"[+-]?\d+(?:\.\d+)?(?:[Ee][+-]?\d+)?", cleaned):
        if required:
            raise ValueError("Missing or unparseable required knitting measurement.")
        return None
    value = float(cleaned)
    if not math.isfinite(value) or value < 0:
        raise ValueError("Invalid knitting measurement.")
    return int(value) if value.is_integer() else value


def knitting_samples(groups):
    for fingerprint, items in groups.items():
        line, row = items[0]
        label = row["composition"].strip()
        construction = row["construction"].strip()
        yield {
            "_id": "knitting-sample-v1:" + fingerprint,
            "sourceRow": line, "sourceLineIds": [f"mendeley-knitting-v1:{n}" for n, _ in items],
            "sourceDoi": KNITTING_SOURCE["doi"], "compositionLabel": label,
            "fiberIds": COMPOSITION_LABELS[label], "compositionPercentages": None,
            "construction": CONSTRUCTIONS[construction], "constructionLabel": construction,
            "bodyPart": row["body_part"].strip().casefold(), "yarnCountLabel": row["Yarn_Count"].strip(),
            **{key: measured_number(row[field], required) for key, (field, required) in MEASUREMENTS.items()},
        }


def workbook_archive(rows):
    for line, row in rows:
        yield {"_id": f"mendeley-knitting-workbook-v1:{line}", "worksheetRow": line,
               "source": KNITTING_SOURCE, "sourceFile": KNITTING_XLSX,
               "raw": {key: value.isoformat() if isinstance(value, (datetime, date)) else value
                       for key, value in row.items()}}


def cell_key(value):
    return " ".join(str(value if value is not None else "").casefold().split())


def numeric_anchor(value):
    text = cell_key(value)
    try:
        return str(Decimal(text.replace(",", "")).normalize())
    except InvalidOperation:
        return text


def workbook_key(row):
    return tuple(cell_key(row[field]) if index < 3 else numeric_anchor(row[field])
                 for index, field in enumerate(WORKBOOK_ANCHORS))


def workbook_composition(value):
    label = cell_key(value)
    for pattern in WORKBOOK_COMPOSITION_PATTERNS:
        matches = list(pattern.finditer(label))
        if not matches or pattern.sub("", label).strip(" ,+;/%-"):
            continue
        percentages = Counter()
        for match in matches:
            first, second = match.groups()
            fiber, number = (first, second) if first in WORKBOOK_FIBERS else (second, first)
            percentages[WORKBOOK_FIBERS[fiber]] += Decimal(number)
        if sum(percentages.values()) == 100 and all(0 < amount <= 100 for amount in percentages.values()):
            return [{"fiberId": key, "pct": float(amount)} for key, amount in sorted(percentages.items())]
    return None


def workbook_compositions(csv_input, workbook_input, groups):
    verified = {}
    statistics = Counter()
    reported = {}
    for _, row in workbook_input:
        reported.setdefault(workbook_key(row), set()).add(cell_key(row["Composition"]))
    for (csv_row, csv_values), (sheet_row, sheet_values) in zip(csv_input, workbook_input, strict=True):
        key = workbook_key(csv_values)
        if key != workbook_key(sheet_values):
            statistics["anchorMismatch"] += 1
        elif len(reported[key]) != 1:
            statistics["conflictingWorkbookLabels"] += 1
        else:
            vector = workbook_composition(sheet_values["Composition"])
            if vector is None:
                statistics["noUnambiguousCompletePercentages"] += 1
            else:
                verified[csv_row] = (sheet_row, vector)
                statistics["verifiedPercentages"] += 1
    compositions = []
    for fingerprint, rows in groups.items():
        observed = [verified.get(line) for line, _ in rows]
        if None in observed or any(value[1] != observed[0][1] for value in observed):
            continue
        sample_id = "knitting-sample-v1:" + fingerprint
        compositions.append({
            "_id": sample_id, "sourceDoi": KNITTING_SOURCE["doi"],
            "compositionPercentages": observed[0][1],
            "workbookRowIds": [f"mendeley-knitting-workbook-v1:{item[0]}" for item in observed],
        })
    return compositions, dict(statistics)


def group_rows(rows, key):
    groups = {}
    for number, row in rows:
        groups.setdefault(key(row), []).append((number, row))
    return groups


def prepare(dataset, path):
    if dataset == "zenodo":
        rows = load_zenodo(path)
        groups = group_rows(rows, variant_key)
        report = {"sourceRows": len(rows), "sha256": ZENODO_SHA256, "publisherMd5": ZENODO_MD5,
                  "marketColorKeys": len(groups), "sharedKeyExtraRows": len(rows) - len(groups),
                  "brandStyleKeys": len({(key[0], key[2]) for key in groups}),
                  "brandMarketStyleKeys": len({key[:3] for key in groups}),
                  "variantsByBrand": dict(Counter(row["brand"] for _, row in rows)),
                  "categoryCount": len({row["detail_category"] for _, row in rows})}
        return report, [
            ("garment_variants_zenodo_v1", lambda: zenodo_archive(rows), [("sourceLine", 1)]),
            ("garment_variants_normalized_v1", lambda: zenodo_variants(groups),
             [("market", 1), ("brand", 1), ("parentProductId", 1)]),
        ]
    rows, workbook = load_knitting(path)
    groups = group_rows(rows, digest)
    report = {"sourceRows": len(rows), "sourceColumns": 38, "fileSha256": KNITTING_HASHES,
              "workbookDataRows": len(workbook), "normalizedSamples": len(groups),
              "identicalSourceRows": len(rows) - len(groups), "reportedCompositionPercentages": 0,
              "unparsedFabricDiameter1": sum(measured_number(row["fabric_dia_1"], False) is None for _, row in rows),
              "unparsedFabricDiameter2": sum(measured_number(row["fabric_dia_2"], False) is None for _, row in rows)}
    if dataset == "knitting-workbook":
        compositions, statistics = workbook_compositions(rows, workbook, groups)
        report = {"workbookDataRows": len(workbook), "workbookColumns": 21,
                  "sourceFileSha256": KNITTING_HASHES[KNITTING_XLSX], "csvRowReconciliation": statistics,
                  "normalizedSamplesWithPercentages": len(compositions),
                  "normalizedSamplesWithoutVerifiedPercentages": len(groups) - len(compositions)}
        return report, [
            ("knitting_workbook_mendeley_v1", lambda: workbook_archive(workbook), [("worksheetRow", 1)]),
            ("knitting_compositions_mendeley_v1", lambda: iter(compositions),
             [("compositionPercentages.fiberId", 1)]),
        ]
    return report, [
        ("knitting_rows_mendeley_v1", lambda: knitting_archive(rows), [("sourceRow", 1)]),
        ("knitting_samples_normalized_v1", lambda: knitting_samples(groups),
         [("construction", 1), ("gsm", 1)]),
    ]


def batches(rows):
    iterator = iter(rows)
    while batch := list(islice(iterator, BATCH_SIZE)):
        yield batch


def compare(batch, stored):
    existing = {row["_id"]: row for row in stored}
    missing = []
    for row in batch:
        prior = existing.get(row["_id"])
        if prior is None:
            missing.append(row)
        elif prior != row:
            raise ValueError("An existing deterministic ID has different content. Inspect the collection before resuming.")
    return missing


def atlas_client(env_file):
    uri = os.environ.get("MONGODB_URI")
    if not uri and env_file:
        uri = dotenv_values(env_file, interpolate=False).get("MONGODB_URI")
    if not uri or urlsplit(uri).scheme != "mongodb+srv" or urlsplit(uri).hostname != ATLAS_HOST:
        raise ValueError("Set a MongoDB SRV URI for the verified Waldorf cluster through the environment or --env-file.")
    return MongoClient(uri, serverSelectionTimeoutMS=15000, timeoutMS=120000, retryWrites=True)


def storage_usage(client):
    total = 0
    for name in client.list_database_names():
        if name in ("admin", "config", "local"):
            continue
        stats = client[name].command("dbStats")
        total += stats["dataSize"] + stats["indexSize"]
    return total


def inspect(db):
    return {name: {"count": db[name].count_documents({}), "indexes": sorted(db[name].index_information())}
            for name in sorted(db.list_collection_names())}


def check_links(parent, child, field):
    ids = set(parent.distinct("_id"))
    seen = set()
    duplicate_links = 0
    missing_links = 0
    from_children = 0
    for row in child.find({}, {field: 1}):
        linked = row[field]
        from_children += len(linked)
        for key in linked:
            if key in seen:
                duplicate_links += 1
            seen.add(key)
            if key not in ids:
                missing_links += 1
    return {"sourceRows": len(ids), "linkedRows": from_children, "unlinkedRows": len(ids - seen),
            "duplicateLinks": duplicate_links, "danglingLinks": missing_links}


def audit_legacy_knitting(db):
    cursor = db["fabric_samples_knitting_v1"].find({})
    rows = list(cursor)
    source_ids = {row["sourceRow"] + offset for row in rows for offset in (-1, 0, 1)}
    archived = {row["sourceRow"]: row["raw"] for row in db["knitting_rows_mendeley_v1"].find(
        {"sourceRow": {"$in": sorted(source_ids)}})}
    equal_by_offset = {}
    for offset in (-1, 0, 1):
        matches = 0
        for row in rows:
            source_row = archived.get(row["sourceRow"] + offset, {})
            if source_row and row["compositionLabel"] == source_row["composition"].strip() and (
                row["construction"] == source_row["construction"].strip() and
                row["gsm"] == measured_number(source_row["GSM"], True) and
                row["stitchLengthMm"] == measured_number(source_row["stitch_1"], True)
            ):
                matches += 1
        equal_by_offset[str(offset)] = matches
    return {"legacySamples": len(rows), "matchingCsvRecordsByOffset": equal_by_offset}


def verify_links(db):
    checks = {
        "zenodoVariantArchive": check_links(db["garment_variants_zenodo_v1"], db["garment_variants_normalized_v1"],
                                          "sourceLineIds"),
        "knittingCsvArchive": check_links(db["knitting_rows_mendeley_v1"], db["knitting_samples_normalized_v1"],
                                        "sourceLineIds"),
        "knittingWorkbookComposition": check_links(db["knitting_workbook_mendeley_v1"],
                                                   db["knitting_compositions_mendeley_v1"], "workbookRowIds"),
    }
    base_samples = set(db["knitting_samples_normalized_v1"].distinct("_id"))
    compositions = set(db["knitting_compositions_mendeley_v1"].distinct("_id"))
    if compositions - base_samples or any(counts["danglingLinks"] or counts["duplicateLinks"]
                                          for counts in checks.values()) or any(
        checks[key]["unlinkedRows"] for key in ("zenodoVariantArchive", "knittingCsvArchive")
    ):
        raise ValueError("Atlas contains broken or repeated source relationships.")
    return {**checks, "knittingSamplesWithoutVerifiedPercentages": len(base_samples - compositions),
            "legacyKnitting": audit_legacy_knitting(db)}


def product_field_audit(db):
    required = ("brand", "market", "externalId", "name", "category", "url", "garmentParts", "canonicalKey",
                "identityEvidence", "shellEvidence", "source.license", "source.fetchedAt", "attribution")
    optional = ("price", "currency", "stock", "imageUrl", "pattern", "structure", "colorHex", "intendedUse")
    missing = {
        field.replace(".", "_"): {"$sum": {"$cond": [{"$eq": [{"$ifNull": ["$" + field, None]}, None]}, 1, 0]}}
        for field in (*required, *optional)
    }
    totals = next(db["products"].aggregate([
        {"$match": {"provider": "Zenodo", "dataVersion": "10.5281/zenodo.20006389-v1.0.0"}},
        {"$group": {"_id": None, "documents": {"$sum": 1}, **missing}},
    ]), None)
    if totals is None:
        return {"documents": 0}
    absent = {field: totals[field.replace(".", "_")] for field in required}
    if any(absent.values()):
        raise ValueError("A published archive projection is missing required fields.")
    return {"documents": totals["documents"], "missingRequired": absent,
            "unknownOptional": {field: totals[field] for field in optional}}


def csv_rows(path, delimiter=","):
    with path.open(encoding="utf-8-sig", newline="") as source:
        reader = csv.DictReader(source, delimiter=delimiter)
        rows = list(reader)
    if any(None in row or None in row.values() for row in rows):
        raise ValueError(f"Malformed CSV row in {path.name}.")
    return rows


def zara_records(folder):
    tables = []
    for name, expected in ZARA_FILES.items():
        path = folder / name
        with path.open("rb") as handle:
            if hashlib.file_digest(handle, "md5").hexdigest() != expected:
                raise ValueError("Zara publisher fingerprint mismatch.")
        tables.append(csv_rows(path, delimiter="|"))
    items, compositions = tables
    item_ids = {row["item_code"] for row in items}
    if len(item_ids) != len(items) or any(row["item_code"] not in item_ids for row in compositions):
        raise ValueError("Zara item and composition source keys do not reconcile.")
    parts = {}
    for row in compositions:
        values = parts.setdefault(row["item_code"], {}).setdefault(row["part_name"], [])
        label = row["material"]
        material = {"fiberOriginal": label, "fiber": ZARA_FIBERS[label],
                    "percent": percent(int(row["percent"].removesuffix("%")))}
        if material not in values:
            values.append(material)
    records = []
    for item in items:
        pid = item["item_code"]
        components = parts.get(pid, {})
        records.append({
            "_id": "zara-research:" + pid, "brand": "Zara", "productId": pid, "name": item["item_name"],
            "composition": components.get("EXTERIOR") or None,
            "components": [{"name": name, "materials": values} for name, values in components.items()],
            "historical": True, "sourceObservedAt": "2020-11-07", "sourceDataset": ZARA_SOURCE,
            "sourceAttribution": "Ana Marrodan Badell & Mireia Solanich Ventura (2020)",
            "sourceLicense": "CC BY 1.0", "sourceLicenseUrl": "https://creativecommons.org/licenses/by/1.0/",
            "sourceLicenseStatus": "Publisher lists CC BY 1.0 and describes educational research use",
            "identityStatus": "dataset item ID; retailer product ID not available",
            "visibility": "research_only", "publicDisplayAllowed": False,
        })
    return records, len(compositions)


def reconcile_zara(folder, db=None, apply=False):
    rows, composition_count = zara_records(folder)
    report = {"datasetDescriptionItems": 277, "itemsInPublishedCsv": len(rows),
              "compositionRows": composition_count, "itemsWithExteriorComposition": sum(
                  row["composition"] is not None for row in rows), "publicDisplayAllowed": False}
    if db is None:
        return report
    collection = db["fashion_products_zara_research_v1"]
    records = list(collection.find({}, {"sourceDataset": 1, "visibility": 1, "publicDisplayAllowed": 1,
                                       "composition": 1, "components": 1}))
    source_ids = {row["_id"] for row in rows}
    existing_ids = {row["_id"] for row in records}
    if existing_ids - source_ids or any(row.get("sourceDataset") != ZARA_SOURCE or
                                       row.get("visibility") != "research_only" or
                                       row.get("publicDisplayAllowed") is not False for row in records):
        raise ValueError("Existing Zara collection contains unrelated or differently scoped documents.")
    missing = [row for row in rows if row["_id"] not in existing_ids]
    report.update({"before": len(existing_ids), "missingIds": sorted(row["_id"] for row in missing)})
    if apply:
        for batch in batches(missing):
            for row in batch:
                collection.update_one({"_id": row["_id"]}, {"$setOnInsert": row}, upsert=True)
        collection.create_index([("sourceDataset", 1), ("productId", 1)])
    actual_ids = set(collection.distinct("_id"))
    current = {row["_id"]: row for row in collection.find({}, {"components": 1})}
    source_components = {row["_id"]: row["components"] for row in rows}
    component_signature = lambda items: {(part["name"], fiber["fiberOriginal"], fiber["percent"])
                                         for part in items for fiber in part["materials"]}
    mismatches = [key for key in sorted(actual_ids & source_ids) if
                  component_signature(current[key].get("components", [])) != component_signature(source_components[key])]
    report.update({"actual": len(actual_ids), "stillMissing": len(source_ids - actual_ids),
                   "componentMismatchIds": mismatches,
                   "indexes": sorted(collection.index_information())})
    if apply and actual_ids != source_ids:
        raise ValueError("Zara research IDs did not reconcile.")
    return report


def reconcile_scento(folder, db):
    manifest = json.loads((Path(__file__).parents[2] / "docs/evidence/rev03/scento-source.json").read_text(encoding="utf-8"))
    for filename, details in manifest["files"].items():
        if sha256_file(folder / filename) != details["sha256"]:
            raise ValueError("The pinned Scento source fingerprint does not match.")
    with (folder / "perfumes.jsonl").open(encoding="utf-8-sig") as handle:
        perfumes = [json.loads(line) for line in handle]
    materials = csv_rows(folder / "materials.csv")
    houses = csv_rows(folder / "houses.csv")
    report = {"sourceRevision": manifest["revision"], "collections": {}}
    for name, rows in (("perfumes_scento_v1", perfumes), ("perfume_notes_scento_v1", materials),
                       ("perfume_houses_scento_v1", houses)):
        expected = {row["id"] for row in rows}
        actual = list(db[name].find({}, {"id": 1, "sourceLicense": 1}))
        actual_ids = {row.get("id") for row in actual}
        report["collections"][name] = {"source": len(rows), "atlas": len(actual),
                                       "missingIds": sorted(expected - actual_ids),
                                       "unexpectedIds": sorted(actual_ids - expected, key=str),
                                       "duplicates": len(actual) - len(actual_ids),
                                       "withoutCcBy40": sum(row.get("sourceLicense") != "CC BY 4.0" for row in actual)}
    names = {row["name"].strip().casefold() for row in materials}
    house_ids = {row["id"] for row in houses}
    published_houses = set(db["perfume_houses_scento_v1"].distinct("id"))
    report.update({
        "sourceUnknownHouseIds": len({row["house_id"] for row in perfumes} - house_ids),
        "atlasUnknownHouseIds": len(set(db["perfumes_scento_v1"].distinct("house_id")) - published_houses),
        "sourceUnmappedNoteNames": len({name.strip().casefold() for row in perfumes
                                        for layer in ("top_notes", "heart_notes", "base_notes")
                                        for name in row[layer]} - names),
        "observedFibers": db["fiber_library_observed_v1"].count_documents({}),
        "observedFibersWithVerifiedProperties": db["fiber_library_observed_v1"].count_documents(
            {"propertiesVerified": True}),
    })
    return report


def reconcile_collection(collection, factory, index, apply):
    expect = 0
    inserted = 0
    for batch in batches(factory()):
        identity = {"_id": {"$in": [row["_id"] for row in batch]}}
        missing = compare(batch, collection.find(identity))
        if apply and missing:
            try:
                inserted += len(collection.insert_many(missing, ordered=False).inserted_ids)
            except BulkWriteError as error:
                if error.details.get("writeConcernErrors") or any(
                    entry["code"] != 11000 for entry in error.details["writeErrors"]
                ):
                    raise
                inserted += error.details["nInserted"]
                if compare(batch, collection.find(identity)):
                    raise ValueError("Concurrent insert did not reconcile.") from None
        elif missing:
            raise ValueError(f"Verification found missing source IDs in {collection.name}.")
        expect += len(batch)
        if apply and expect % 5000 == 0:
            print(f"{collection.name}: checked {expect:,} rows", file=sys.stderr, flush=True)
    actual = collection.count_documents({})
    if actual != expect:
        raise ValueError(f"Unexpected row count in {collection.name}: {actual} instead of {expect}.")
    if apply:
        collection.create_index(index)
        if collection.name == "knitting_samples_normalized_v1":
            collection.create_index([("fiberIds", 1), ("gsm", 1)])
    return {"expected": expect, "actual": actual, "inserted": inserted,
            "indexes": sorted(collection.index_information()), "matchingSourceDocuments": expect}


def plan_collection(db, name, factory):
    collection = db[name]
    pending = 0
    found = 0
    for batch in batches(factory()):
        identity = {"_id": {"$in": [row["_id"] for row in batch]}}
        missing = compare(batch, collection.find(identity))
        pending += sum(len(BSON.encode(row)) + 512 for row in missing)
        found += len(batch) - len(missing)
    if found != collection.count_documents({}):
        raise ValueError(f"{name} contains IDs outside this source release.")
    return pending


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("dataset", choices=("zenodo", "knitting", "knitting-workbook", "zara", "scento-audit", "inventory"))
    parser.add_argument("--file", type=Path)
    parser.add_argument("--source-dir", type=Path)
    parser.add_argument("--mode", choices=("dry-run", "apply", "verify"), default="dry-run")
    parser.add_argument("--env-file", type=Path)
    args = parser.parse_args()
    if args.dataset == "inventory":
        if args.mode == "apply":
            parser.error("inventory is read-only.")
        with atlas_client(args.env_file) as client:
            used = storage_usage(client)
            result = {"database": DB, "logicalStorageBytes": used,
                      "freeStorageLimitBytes": FREE_STORAGE_BYTES,
                      "freeStorageRemainingBytes": FREE_STORAGE_BYTES - used,
                      "collections": inspect(client[DB])}
            if args.mode == "verify":
                result["relationships"] = verify_links(client[DB])
                result["zenodoProductFields"] = product_field_audit(client[DB])
    elif args.dataset == "zara":
        if not args.source_dir:
            parser.error("Zara needs --source-dir containing the two pinned CSV files.")
        if args.mode == "dry-run":
            result = reconcile_zara(args.source_dir)
        else:
            with atlas_client(args.env_file) as client:
                result = reconcile_zara(args.source_dir, client[DB], args.mode == "apply")
    elif args.dataset == "scento-audit":
        if not args.source_dir or args.mode != "verify":
            parser.error("Scento audit uses --source-dir and --mode verify.")
        with atlas_client(args.env_file) as client:
            result = reconcile_scento(args.source_dir, client[DB])
    else:
        if not args.file:
            parser.error("a pinned source --file is required")
        result, targets = prepare(args.dataset, args.file)
        result["mode"] = args.mode
        result["sourceCollectionSizes"] = {
            name: {"documents": count, "bsonBytes": size}
            for name, factory, _ in targets
            for count, size in [measure(factory)]
        }
        if args.mode != "dry-run":
            with atlas_client(args.env_file) as client:
                if not client.admin.command("hello").get("setName"):
                    raise ValueError("Waldorf requires a MongoDB replica set.")
                db = client[DB]
                if args.dataset == "knitting-workbook" and (
                    db["knitting_rows_mendeley_v1"].count_documents({}) != 12569 or
                    db["knitting_samples_normalized_v1"].count_documents({}) != 12563
                ):
                    raise ValueError("Import the verified Mendeley CSV before linking workbook compositions.")
                results = {}
                for name, factory, index in targets:
                    if args.mode == "apply":
                        current = storage_usage(client)
                        pending = plan_collection(db, name, factory)
                        if current + pending + STORAGE_RESERVE_BYTES > FREE_STORAGE_BYTES:
                            raise ValueError("Projected logical storage would exceed the Free cluster budget.")
                    results[name] = reconcile_collection(db[name], factory, index, args.mode == "apply")
                    print(f"{name}: verified {results[name]['actual']:,} MongoDB documents", file=sys.stderr, flush=True)
                result.update({"database": DB, "collections": results, "logicalStorageBytes": storage_usage(client)})
    print(json.dumps(result, indent=2))


def measure(factory):
    count = 0
    size = 0
    for row in factory():
        count += 1
        size += len(BSON.encode(row))
    return count, size


if __name__ == "__main__":
    try:
        main()
    except (PyMongoError, ValueError, OSError, KeyError) as error:
        # Only local validation errors are safe to display. Driver errors can include a URI.
        message = str(error) if type(error) is ValueError else type(error).__name__
        print(f"Import stopped: {message}", file=sys.stderr)
        sys.exit(1)
